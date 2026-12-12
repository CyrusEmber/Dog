import { createInterpolation, MAX_INTERPOLATION_MS, worldHash } from './interpolation.js';
import { PROTOCOL, MAX_MESSAGE_BYTES, DOG_PACKET, encodeDog, encodeWorld, decodePacket } from './protocol.js';
import { HIP_HEIGHT } from '../entities/dog.js';
import { dogObstacleSupport, isAboveSheepBack, sheepBackHeight } from '../entities/animal-contact.js';
import { triggerBarkJump } from '../entities/sheep-animation.js';
import { BARK_COOLDOWN, BARK_INTERVAL, BARK_MAX_STAGE } from '../entities/bark.js';

const tokenKey = 'sheepdog.online.token';
const RECONNECT_MS = 30_000;
const BARK_JITTER_MS = 150;
const BARK_RIDE_HEIGHT_TOLERANCE = 0.15;
const STREAM_PHASES = ['countdown', 'playing', 'victory', 'defeat'];
const zero = { moveX: 0, moveY: 0, sprint: false, jump: false, bark: false };

function barkFromBack(sheep, pos) {
  if (!sheep || Math.abs(pos.y - HIP_HEIGHT - sheepBackHeight(sheep)) > BARK_RIDE_HEIGHT_TOLERANCE) return false;
  if (isAboveSheepBack(sheep, pos.x, pos.z)) return true;
  // The guest sees a delayed flock. Test the nearest point along the sheep's recent movement.
  const { x, z } = sheep.velocity;
  const speedSq = x * x + z * z;
  if (!speedSq) return false;
  const lag = ((sheep.position.x - pos.x) * x + (sheep.position.z - pos.z) * z) / speedSq;
  const dt = Math.min(MAX_INTERPOLATION_MS / 1000, lag);
  return dt > 0 && isAboveSheepBack(sheep, pos.x + x * dt, pos.z + z * dt);
}

function frameDog(dog, camera = {}) {
  const { x, y, z } = dog.position;
  const { x: vx, y: vy, z: vz } = dog.velocity;
  return { id: dog.id, x, y, z, yaw: dog.yaw, vx, vy, vz,
    flags: (dog.onGround ? 1 : 0) | (dog.sprinting ? 2 : 0), ride: dog.ridingSheep?.id,
    camYaw: camera.yaw ?? dog.aimYaw ?? 0, camPitch: camera.pitch ?? dog.aimPitch ?? 0, cooldown: dog.barkCooldownRemaining };
}

export function createMirrorFlow(sheepCount) {
  let snapshot = { state: 'waiting', timeLeft: 180, sheepInPen: 0, totalSheep: sheepCount };
  return {
    get state() { return snapshot.state; },
    get timeLeft() { return snapshot.timeLeft; },
    get sheepInPen() { return snapshot.sheepInPen; },
    setState(state) { snapshot.state = state; },
    apply(timeLeft, sheepInPen) { snapshot = { ...snapshot, timeLeft, sheepInPen }; },
    getState() { return { ...snapshot }; },
    reset() { snapshot = { ...snapshot, state: 'waiting', timeLeft: 180, sheepInPen: 0 }; }
  };
}

export function connectSession({ url, name, onLoad, onStatus }) {
  let socket;
  let context;
  let id;
  let phase = 'lobby';
  let epoch = 0;
  let roster = [];
  let status = '正在连接…';
  let match;
  let restoringDog = false;
  let pendingResult;
  let goAt = 0;
  let closeAt = 0;
  let ended = false;
  let clockOffset = 0;
  let bestRtt = Infinity;
  let rtt = 0;
  let nextPacket = 0;
  let keyframe = 0;
  let lastSnapshot = 0;
  let lastSequence = null;
  let requestedSnapshot = false;
  let sequence = 0;
  let received = 0;
  let bytes = 0;
  let dropped = 0;
  let lastWireDog = '';
  let hash;
  let peers = new Map();
  let sheepBaseline = new Map();
  const barkHistory = new Map();
  const dogViews = createInterpolation();
  const sheepViews = createInterpolation();
  const clock = () => Date.now() + clockOffset;
  const open = () => socket?.readyState === WebSocket.OPEN;
  const publish = () => onStatus?.({ id, phase, roster, status, rtt,
    countdown: phase === 'countdown' ? Math.max(1, Math.ceil((goAt - clock()) / 1000)) : 0 });

  function send(type, payload = {}) {
    if (!open()) return;
    const message = JSON.stringify({ protocol: PROTOCOL, type, epoch, ...payload });
    if (type === 'load' && new TextEncoder().encode(message).byteLength > MAX_MESSAGE_BYTES) {
      throw new Error('关卡数据超过联机消息上限，请减少关卡数据后再开始。');
    }
    socket.send(message);
  }
  function sendBytes(data) {
    if (!open() || socket.bufferedAmount > 65536) return false;
    socket.send(data);
    return true;
  }
  function setPhase(value) {
    phase = value;
    context?.flow.setState?.(phase);
    publish();
  }
  function ready() {
    if (!context) return;
    hash = worldHash(context);
    send('ready', { hash, visibility: document.visibilityState });
  }
  function startWhenReady() {
    if (id !== 0 || !['loading', 'waiting'].includes(phase) || !roster.length || roster.some(p => !p.ready)) return;
    if (roster.some(p => p.hash !== hash)) {
      status = '关卡校验不一致，请移除该玩家后继续。';
      return;
    }
    send('start', { goAt: Date.now() + 3000 });
  }
  function restart() {
    if (id === 0) send('restart');
  }
  function showResult(result) {
    context.flow.apply(result.timeLeft, result.penned);
    context.events.emit('game:end', result);
  }
  function removePeer(id) {
    const dog = context?.dogs.find(candidate => candidate.id === id && candidate.remote);
    if (dog) {
      dog.group.removeFromParent();
      context.dogs.splice(context.dogs.indexOf(dog), 1);
    }
    peers.delete(id);
    barkHistory.delete(id);
  }

  function resetSnapshotState() {
    dogViews.clear();
    sheepViews.clear();
    lastSnapshot = 0;
    lastSequence = null;
    requestedSnapshot = false;
  }
  function reconcileDogs(players) {
    for (const dog of [...context.dogs]) {
      if (dog.remote && !players.includes(dog.id)) removePeer(dog.id);
    }
  }
  function handleBark(msg) {
    if (!context || phase !== 'playing') return;
    const { pos: coords, playerId } = msg;
    let { stage, ridingSheepId } = msg;
    if (!Array.isArray(coords) || coords.length !== 3 || !coords.every(Number.isFinite) ||
        !Number.isInteger(stage) || stage < 0 || stage > BARK_MAX_STAGE) return;
    const dog = context.dogs.find(candidate => candidate.id === playerId);
    if (!dog?.remote) return;
    const { THREE, events } = context;
    const pos = new THREE.Vector3(...coords);
    if (id === 0) {
      if (pos.distanceTo(dog.position) > 5) return;
      const now = Date.now();
      const previous = barkHistory.get(playerId);
      const continuing = previous && stage > 0;
      if (previous) {
        const earliest = continuing ? previous.nextAt : previous.at + BARK_COOLDOWN * 1000;
        if (now + BARK_JITTER_MS < earliest) return;
      }
      // Limit progression using accepted barks so a held key can recover after a delayed or rejected packet.
      stage = Math.min(stage, continuing ? previous.stage + 1 : 0);
      const nextAt = Math.max(now, continuing ? previous.nextAt : now) + BARK_INTERVAL * 1000;
      barkHistory.set(playerId, { stage, at: now, nextAt });
      // A bark is sent before this frame's dog pose. Check the claimed ride at the bark position.
      const sheep = Number.isInteger(ridingSheepId) ? context.sheep.list[ridingSheepId] : undefined;
      ridingSheepId = barkFromBack(sheep, pos) ? sheep.id : undefined;
      send('bark', { playerId, pos: coords, stage, ridingSheepId });
    }
    dog.barkPose(stage);
    events.emit('dog:bark', { pos, dogId: playerId, remote: true, stage, ridingSheepId });
  }

  function receiveBinary(buffer) {
    if (!context) return;
    const packet = decodePacket(buffer, context.terrain.bounds);
    if (!packet || packet.epoch !== epoch) return;
    if (packet.type === DOG_PACKET && id === 0) {
      const dog = context.dogs.find(candidate => candidate.id === packet.dog.id);
      if (dog?.remote) {
        const { x, y, z, yaw, flags } = packet.dog;
        const floor = context.terrain.getHeightAt(x, z);
        // Wire quantization can put a standing dog's feet slightly below the roof.
        const { height } = dogObstacleSupport(context, x, z, yaw, y - HIP_HEIGHT + 0.05, floor);
        const airSupport = Math.max(height, peers.get(dog.id)?.airSupport ?? floor);
        if (y < floor - 1 || y > airSupport + 8) {
          const spawn = context.dogSpawns.get(dog.id);
          send('dogCorrect', { id: dog.id, pos: spawn.pos.toArray(), yaw: spawn.yaw });
        } else peers.set(dog.id, { frame: packet.dog, at: Date.now(), airSupport: flags & 1 ? height : airSupport });
      }
    } else if (id !== 0 && packet.type !== DOG_PACKET) {
      const now = clock();
      if (packet.at <= lastSnapshot || now - packet.at > 1000) { dropped++; return; }
      if (!packet.full && (requestedSnapshot || lastSequence === null || packet.seq !== ((lastSequence + 1) & 65535))) {
        if (!requestedSnapshot) send('resync');
        requestedSnapshot = true;
        dropped++;
        return;
      }
      lastSnapshot = packet.at;
      lastSequence = packet.seq;
      requestedSnapshot = false;
      received++;
      bytes += buffer.byteLength;
      dogViews.push(packet.dogs, packet.at, now);
      sheepViews.push(packet.sheep, packet.at, now);
      if (!['victory', 'defeat'].includes(phase)) context.flow.apply(packet.timeLeft, packet.penned);
    }
  }
  function receive(event) {
    if (event.data instanceof ArrayBuffer) return receiveBinary(event.data);
    const message = JSON.parse(event.data);
    if (message.protocol !== PROTOCOL) return;
    switch (message.type) {
      case 'welcome':
        id = message.id;
        sessionStorage.setItem(tokenKey, message.token);
        epoch = message.epoch;
        restoringDog = id > 0 && STREAM_PHASES.includes(message.state);
        if (!context) phase = message.state;
        status = message.state === 'lobby' ? '等待玩家加入' : '已连接';
        closeAt = 0;
        send('ping', { sent: Date.now() });
        break;
      case 'roster':
        roster = message.players;
        if (id === 0) {
          for (const player of roster) if (player.online === false) barkHistory.delete(player.id);
        }
        startWhenReady();
        break;
      case 'load': {
        const booting = match && !context;
        match = message;
        epoch = message.epoch;
        if (context) {
          reconcileDogs(message.players);
          resetSnapshotState();
          ready();
        } else if (!booting) {
          setPhase(message.resumed ? 'waiting' : 'loading');
          status = '正在加载关卡…';
          onLoad(message, api).catch(error => {
            status = `加载失败：${error.message}`;
            send('loadFailed', { reason: error.message });
            publish();
          });
        }
        break;
      }
      case 'start':
        if (message.epoch !== epoch) break;
        goAt = message.goAt;
        setPhase('countdown');
        break;
      case 'state':
        if (message.epoch === epoch) setPhase(message.state);
        break;
      case 'game:end':
        if (message.epoch !== epoch || id === 0) break;
        setPhase(message.result);
        if (context) showResult(message);
        else pendingResult = message;
        break;
      case 'restart':
        epoch = message.epoch;
        restoringDog = false;
        pendingResult = undefined;
        resetSnapshotState();
        sheepBaseline.clear();
        barkHistory.clear();
        peers.clear();
        keyframe = nextPacket = 0;
        sequence = 0;
        setPhase('waiting');
        if (context) {
          context.resetWorld();
          context.flow.setState('waiting');
          ready();
        }
        break;
      case 'peerLeave':
        removePeer(message.id);
        break;
      case 'resync':
        if (id === 0 && message.epoch === epoch) keyframe = 0;
        break;
      case 'keyframe':
        keyframe = 0;
        if (id === 0) {
          const data = peers.get(message.id);
          const spawn = context.dogSpawns.get(message.id);
          const pos = data ? [data.frame.x, data.frame.y, data.frame.z] : spawn.pos.toArray();
          send('dogCorrect', { id: message.id, pos, yaw: data?.frame.yaw ?? spawn.yaw });
        }
        break;
      case 'dogCorrect':
        if (context && message.epoch === epoch) {
          context.dog.reset(new context.THREE.Vector3(...message.pos), message.yaw);
          restoringDog = false;
          keyframe = nextPacket = 0;
        }
        break;
      case 'bark':
        if (message.epoch === epoch) handleBark(message);
        break;
      case 'sheep:wrong-pen':
        if (message.epoch === epoch) context?.events.emit('sheep:wrong-pen', { id: message.id });
        break;
      case 'sheep:startled': {
        const sheep = context?.sheep.list[message.id];
        if (message.epoch === epoch && sheep?.state !== 'penned' && sheep) triggerBarkJump(sheep);
        break;
      }
      case 'hostHidden':
        status = message.hidden ? '房主在后台，等待继续' : '';
        break;
      case 'pong': {
        const now = Date.now();
        rtt = now - message.sent;
        if (rtt <= bestRtt + 5) {
          bestRtt = Math.min(bestRtt, rtt);
          clockOffset = message.at - (now + message.sent) / 2;
        }
        break;
      }
      case 'error':
        ended = true;
        sessionStorage.removeItem(tokenKey);
        status = ({ started: '房间已开局', full: '房间已满', version: '版本不一致，请刷新',
          closed: '房主已离开', host: '房主尚未创建房间' })[message.reason] ?? '连接失败';
        break;
    }
    publish();
  }

  function connect() {
    socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => send('hello', { build: __BUILD_ID__, token: sessionStorage.getItem(tokenKey), name });
    socket.onmessage = receive;
    socket.onclose = () => {
      if (!ended && id > 0 && (phase !== 'lobby')) {
        restoringDog = true;
        closeAt ||= Date.now();
        if (Date.now() - closeAt < RECONNECT_MS) {
          status = '正在重新连接…';
          setTimeout(connect, 450);
        } else { ended = true; status = '重连超时'; }
      } else if (!ended) { ended = true; status = '联机连接已关闭'; }
      publish();
    };
  }

  function applyRemote(dt) {
    if (!context || !STREAM_PHASES.includes(phase)) return;
    const now = clock();
    const { dogs, dog, sheep, terrain } = context;
    if (id === 0) {
      for (const other of dogs) {
        if (!other.remote) continue;
        const peer = peers.get(other.id);
        if (peer) other.present(dt, peer.frame);
        other.inactive = peer && Date.now() - peer.at > 10_000 && roster.find(p => p.id === other.id)?.online;
      }
    } else {
      for (const other of dogs) {
        if (other === dog) continue;
        const sample = dogViews.sample(other.id, now);
        if (sample) other.present(dt, sample);
      }
      for (const animal of sheep.list) {
        const sample = sheepViews.sample(animal.id, now);
        if (!sample) continue;
        animal.prevPosition.copy(animal.position);
        animal.position.set(sample.x, terrain.getHeightAt(sample.x, sample.z), sample.z);
        animal.velocity.set(sample.speed * Math.sin(sample.yaw), 0, sample.speed * Math.cos(sample.yaw));
        animal.model.rotation.y = sample.yaw;
        animal.state = sample.state;
      }
      sheep.presentRemote(dt);
    }
  }

  function publishFrame() {
    const now = clock();
    if (phase === 'countdown') {
      publish();
      if (id === 0 && now >= goAt && !document.hidden) send('state', { state: 'playing' });
    }
    if (!context || !STREAM_PHASES.includes(phase)) return;
    const { dogs, dog, sheep, dogCamera, flow, terrain } = context;
    if (id !== 0) dog.syncRide();
    if (now < nextPacket || !open()) return;
    nextPacket = now + (id === 0 ? 50 : 1000 / 30);
    if (id !== 0) {
      if (restoringDog) return;
      const pose = frameDog(dog, dogCamera);
      const signature = JSON.stringify(pose);
      if (signature !== lastWireDog || now >= keyframe) {
        if (sendBytes(encodeDog(pose, epoch, terrain.bounds))) {
          lastWireDog = signature;
          keyframe = now + 1000;
        }
      }
      return;
    }
    const full = now >= keyframe;
    const changed = [];
    const signatures = new Map();
    for (const animal of sheep.list) {
      const { x, z } = animal.position;
      const pose = { id: animal.id, x, z, yaw: animal.model.rotation.y,
        speed: Math.hypot(animal.velocity.x, animal.velocity.z), state: animal.state };
      const signature = [Math.round(x * 100), Math.round(z * 100), Math.round(pose.yaw * 40),
        Math.round(pose.speed * 20), pose.state].join(',');
      signatures.set(animal.id, signature);
      if (full || signature !== sheepBaseline.get(animal.id)) changed.push(pose);
    }
    const snapshot = { epoch, full, at: now, seq: sequence, timeLeft: flow.timeLeft, penned: flow.sheepInPen,
      dogs: dogs.map(other => frameDog(other, other === dog ? dogCamera : undefined)), sheep: changed };
    if (sendBytes(encodeWorld(snapshot, terrain.bounds))) {
      sequence = (sequence + 1) & 65535;
      sheepBaseline = signatures;
      if (full) keyframe = now + 5000;
    }
  }

  const api = {
    get id() { return id; },
    get host() { return id === 0; },
    get players() { return roster.length ? roster.map(player => player.id) : match?.players ?? []; },
    get phase() { return phase; },
    get playing() { return phase === 'playing' && open() && !ended && !restoringDog; },
    name(id) { return roster.find(player => player.id === id)?.name ?? `玩家 ${id + 1}`; },
    attach(game) {
      context = game;
      game.flow.setState(phase);
      reconcileDogs(api.players);
      if (pendingResult) {
        showResult(pendingResult);
        pendingResult = undefined;
      }
      game.events.on('dog:bark', event => {
        if (!api.playing || event.remote) return;
        send('bark', {
          playerId: id, pos: event.pos.toArray(), stage: event.stage, ridingSheepId: event.ridingSheepId
        });
      });
      if (id === 0) {
        game.events.on('sheep:startled', ({ id }) => send('sheep:startled', { id }));
        game.events.on('sheep:wrong-pen', ({ id }) => send('sheep:wrong-pen', { id }));
        game.events.on('game:end', result => {
          phase = result.result;
          send('game:end', { ...result, timeLeft: game.flow.timeLeft, penned: game.flow.sheepInPen,
            scores: game.party.results(result.result, result.time) });
          publish();
        });
      }
    },
    load(level, seed, settings) { send('load', { level, seed, settings }); },
    progress(step) { send('loadProgress', { step }); },
    rename(name) { send('rename', { name }); },
    metrics() { return { rtt, received, bytes, dropped, delay: sheepViews.delay }; },
    kick(id) { send('kick', { id }); },
    applyRemote, publishFrame, ready, restart,
    neutral(camera) { return { ...zero, camYaw: camera.yaw, camPitch: camera.pitch }; },
    close() { ended = true; socket.close(); }
  };
  window.addEventListener('pagehide', () => api.close(), { once: true });
  document.addEventListener('visibilitychange', () => {
    if (id !== 0) return;
    send('hostHidden', { hidden: document.hidden });
    if (!document.hidden && phase === 'countdown' && clock() >= goAt) send('start', { goAt: Date.now() + 3000 });
  });
  setInterval(() => { if (!ended) send('ping', { sent: Date.now() }); }, 5000);
  connect();
  return api;
}
