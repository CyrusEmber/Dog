import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import { WebSocketServer, WebSocket } from 'ws';
import { DOG_PACKET, WORLD_PACKET, PROTOCOL, MAX_MESSAGE_BYTES } from '../src/net/protocol.js';

const dist = new URL('../dist/', import.meta.url);
const isLoopback = address => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address);
const control = value => JSON.stringify({ protocol: PROTOCOL, ...value });
const MAX_QUEUE = 128 * 1024;

function acceptsOrigin({ origin, req }) {
  if (!origin) return true;
  try {
    const source = new URL(origin);
    const target = new URL(`http://${req.headers.host}`);
    return source.host === target.host ||
      (isLoopback(req.socket.remoteAddress) && source.hostname === target.hostname && source.port === '5173');
  } catch {
    return false;
  }
}

export function createRelay({ lag = 0, jitter = 0, loss = 0 } = {}) {
  const http = createServer((req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/health' && req.method === 'GET') {
      res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }).end();
      return;
    }
    const page = path === '/editor.html' ? 'editor.html' : path === '/' || path === '/index.html' ? 'index.html' : null;
    if (!page || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end();
      return;
    }
    const stream = createReadStream(new URL(page, dist));
    stream.once('error', () => res.writeHead(503).end('Run npm run build first.'));
    stream.once('open', () => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      if (req.method === 'HEAD') {
        stream.destroy();
        res.end();
      } else stream.pipe(res);
    });
  });
  const sockets = new WebSocketServer({ server: http, path: '/session', maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: false, verifyClient: acceptsOrigin });
  const players = new Map();
  const delayed = new WeakMap();
  let build;
  let load;
  let state = 'lobby';
  let epoch = 0;
  let latestState;
  let readyTimeout;

  function queuedBytes(socket) {
    return socket.bufferedAmount + (delayed.get(socket)?.bytes ?? 0);
  }

  function drain(socket, queue) {
    if (socket.readyState !== WebSocket.OPEN) {
      delayed.delete(socket);
      return;
    }
    const now = Date.now();
    while (queue.packets[0]?.at <= now) {
      const { value } = queue.packets.shift();
      queue.bytes -= value.length;
      socket.send(value, { binary: true });
    }
    if (queue.packets.length) {
      queue.timer = setTimeout(() => drain(socket, queue), queue.packets[0].at - now).unref();
    } else delayed.delete(socket);
  }

  function send(peer, value, binary = false) {
    const socket = peer?.socket;
    if (socket?.readyState !== WebSocket.OPEN) return false;
    if (binary && (queuedBytes(socket) > MAX_QUEUE || (loss && Math.random() < loss))) return false;
    if (binary && (lag || jitter)) {
      const now = Date.now();
      const at = now + Math.max(0, lag + jitter * (Math.random() * 2 - 1));
      const queue = delayed.get(socket) ?? { packets: [], bytes: 0 };
      queue.packets.push({ value, at });
      queue.bytes += value.length;
      if (!delayed.has(socket)) {
        delayed.set(socket, queue);
        drain(socket, queue);
      }
    } else socket.send(binary ? value : control(value), { binary });
    return true;
  }

  function broadcast(value, exclude) {
    for (const peer of players.values()) if (peer.id !== exclude) send(peer, value);
  }

  function forwardWorld(packet) {
    const full = packet[2] === 1;
    let requestFull = false;
    for (const guest of players.values()) {
      if (!guest.id || !guest.ready || guest.socket?.readyState !== WebSocket.OPEN) continue;
      if (guest.needsFullSnapshot && !full) {
        if (queuedBytes(guest.socket) <= MAX_QUEUE) requestFull = true;
        continue;
      }
      guest.needsFullSnapshot = !send(guest, packet, true);
    }
    if (requestFull) send(players.get(0), { type: 'resync', epoch });
  }

  function roster() {
    broadcast({ type: 'roster', state, players: [...players.values()].map(({ id, name, ready, socket, error, hash, loading }) =>
      ({ id, name, ready, online: !!socket, error, hash, loading })) });
  }

  function remove(peer) {
    clearTimeout(peer.expiry);
    players.delete(peer.id);
    peer.socket?.close();
    broadcast({ type: 'peerLeave', id: peer.id });
    roster();
  }

  function watchReady() {
    clearTimeout(readyTimeout);
    readyTimeout = setTimeout(() => {
      if (!['loading', 'waiting'].includes(state)) return;
      for (const player of players.values()) if (!player.ready) player.error ??= '等待就绪超过 60 秒';
      roster();
    }, 60_000);
    readyTimeout.unref();
  }

  sockets.on('connection', (socket, req) => {
    let peer;
    let messages = 0;
    let interval = Date.now();
    const reject = reason => socket.send(control({ type: 'error', reason }), () => socket.close());
    socket.on('error', () => socket.close());
    socket.on('message', (raw, binary) => {
      if (Date.now() - interval >= 1000) { messages = 0; interval = Date.now(); }
      if (++messages > 100) return socket.close(1008);
      if (binary) {
        if (!peer || peer.socket !== socket || raw[1] !== epoch || !['countdown', 'playing', 'victory', 'defeat'].includes(state)) return;
        if (peer.id === 0 && raw[0] === WORLD_PACKET) forwardWorld(raw);
        else if (peer.id && raw[0] === DOG_PACKET && raw.length === 19) {
          raw[2] = peer.id;
          send(players.get(0), raw, true);
        }
        return;
      }
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return socket.close(1003); }
      if (msg?.protocol !== PROTOCOL) return reject('version');
      if (!peer) {
        if (msg.type !== 'hello') return reject('version');
        const existing = msg.token && [...players.values()].find(candidate => candidate.id && candidate.token === msg.token);
        if (players.size && build !== msg.build) return reject('version');
        if (existing) {
          peer = existing;
          const oldSocket = peer.socket;
          peer.socket = socket;
          peer.needsFullSnapshot = true;
          oldSocket?.close();
        } else {
          if (state !== 'lobby') return reject('started');
          if (players.size >= 4) return reject('full');
          if (!players.size && !isLoopback(req.socket.remoteAddress)) return reject('host');
          const id = [0, 1, 2, 3].find(id => !players.has(id));
          peer = { id, socket, name: String(msg.name ?? '').trim().slice(0, 20) || `玩家 ${id + 1}`,
            token: randomUUID(), ready: false };
          players.set(id, peer);
          if (id === 0) build = msg.build;
        }
        send(peer, { type: 'welcome', id: peer.id, token: peer.token, state, epoch });
        if (load && existing) {
          send(peer, { ...load, epoch, resumed: true, players: [...players.keys()] });
          if (latestState) send(peer, latestState);
        }
        roster();
        return;
      }
      if (peer.socket !== socket) return;
      if (msg.type === 'ping') return send(peer, { type: 'pong', sent: msg.sent, at: Date.now() });
      if (msg.type === 'resync' && peer.id && peer.ready && msg.epoch === epoch &&
          ['countdown', 'playing', 'victory', 'defeat'].includes(state)) {
        peer.needsFullSnapshot = true;
        return send(players.get(0), { type: 'resync', epoch });
      }
      if (msg.type === 'rename' && state === 'lobby') {
        peer.name = String(msg.name ?? '').trim().slice(0, 20) || `玩家 ${peer.id + 1}`;
        roster();
      }
      if (msg.type === 'bark' && state === 'playing' && msg.epoch === epoch) {
        if (peer.id) send(players.get(0), { ...msg, playerId: peer.id });
        else broadcast(msg, 0);
      }
      if (msg.type === 'ready' && msg.epoch === epoch) {
        clearTimeout(peer.expiry);
        peer.ready = true;
        peer.hash = msg.hash;
        peer.error = undefined;
        roster();
        if (peer.id && ['countdown', 'playing', 'victory', 'defeat'].includes(state)) {
          peer.needsFullSnapshot = true;
          send(players.get(0), { type: 'keyframe', id: peer.id });
        }
      }
      if (msg.type === 'loadFailed' && msg.epoch === epoch) {
        peer.error = String(msg.reason ?? '加载失败').slice(0, 120);
        roster();
      }
      if (msg.type === 'loadProgress' && msg.epoch === epoch) {
        peer.loading = String(msg.step ?? '').slice(0, 40);
        roster();
      }
      if (peer.id !== 0) return;
      if (msg.type === 'load' && state === 'lobby' && players.size >= 2) {
        state = 'loading';
        epoch = 0;
        load = { ...msg, epoch, players: [...players.keys()] };
        watchReady();
        broadcast(load);
        roster();
      } else if (msg.type === 'start' && ['loading', 'waiting', 'countdown'].includes(state) && msg.epoch === epoch &&
        [...players.values()].every(player => player.ready && player.hash === peer.hash)) {
        state = 'countdown';
        clearTimeout(readyTimeout);
        latestState = { ...msg, state };
        broadcast(latestState);
      } else if (msg.type === 'state' && state === 'countdown' && msg.state === 'playing' && msg.epoch === epoch) {
        state = 'playing';
        latestState = msg;
        broadcast(msg);
      } else if (msg.type === 'game:end' && state === 'playing' && msg.epoch === epoch && ['victory', 'defeat'].includes(msg.result)) {
        state = msg.result;
        latestState = msg;
        broadcast(msg, 0);
      } else if (msg.type === 'restart' && ['victory', 'defeat'].includes(state)) {
        epoch = (epoch + 1) & 255;
        state = 'waiting';
        latestState = null;
        watchReady();
        for (const player of [...players.values()]) {
          if (!player.socket) remove(player);
          else { player.ready = false; player.error = undefined; }
        }
        broadcast({ type: 'restart', epoch });
        roster();
      } else if (msg.type === 'kick' && msg.id !== 0 && players.has(msg.id)) {
        remove(players.get(msg.id));
      } else if (['dogCorrect', 'hostHidden', 'sheep:startled', 'sheep:wrong-pen'].includes(msg.type) && msg.epoch === epoch) {
        if (msg.type === 'dogCorrect') send(players.get(msg.id), msg);
        else broadcast(msg, 0);
      }
    });

    socket.on('close', () => {
      clearTimeout(delayed.get(socket)?.timer);
      delayed.delete(socket);
      if (!peer || peer.socket !== socket) return;
      peer.socket = null;
      if (peer.id === 0) {
        clearTimeout(readyTimeout);
        for (const guest of [...players.values()]) {
          if (guest.id) send(guest, { type: 'error', reason: 'closed' });
          clearTimeout(guest.expiry);
        }
        const guests = [...players.values()];
        players.clear();
        load = null;
        latestState = null;
        state = 'lobby';
        for (const guest of guests) guest.socket?.close();
      } else if (['countdown', 'playing', 'victory', 'defeat'].includes(state)) {
        peer.expiry = setTimeout(() => remove(peer), 30_000);
        peer.expiry.unref();
        roster();
      } else remove(peer);
    });
  });
  return { http, sockets };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = name => Number(process.argv[process.argv.indexOf('--' + name) + 1]) || 0;
  const { http } = createRelay({ lag: option('lag'), jitter: option('jitter'), loss: option('loss') });
  http.listen(option('port') || 8080, () => {
    const url = 'http://localhost:' + http.address().port + '/?online=1';
    console.log('Sheepdog relay: ' + url);
    if (process.platform === 'win32' && process.argv.includes('--open')) {
      spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url],
        { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
    }
  });
}
