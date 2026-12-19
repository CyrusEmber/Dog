import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { after, before, test } from 'node:test';
import { Group, Vector3 } from 'three';
import WebSocket from 'ws';
import { createRelay } from '../server/index.js';
import { createEventBus } from '../src/core/events.js';
import { overlapsSheepBody, sheepBackHeight } from '../src/entities/animal-contact.js';
import { HIP_HEIGHT } from '../src/entities/dog.js';
import { initSheepBarkListener } from '../src/entities/sheep-ai.js';
import { CAMPAIGN, campaignNames } from '../src/game/campaign.js';
import { getLevel } from '../src/game/level-loader.js';
import { createPartyRound, partyPhase } from '../src/game/party.js';
import { createInterpolation } from '../src/net/interpolation.js';
import { decodePacket, encodeDog, encodeWorld, MAX_MESSAGE_BYTES, PROTOCOL } from '../src/net/protocol.js';
import { connectSession, createMirrorFlow } from '../src/net/session.js';
import { contact } from '../src/world/barrier-contact.js';
import { FIELD_BOUNDS } from '../src/world/field.js';
import { createPens } from '../src/world/pen.js';
import { getPropCollider } from '../src/world/prop-layout.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

test('world packets preserve epoch, team totals and the complete sheep state set', () => {
  const payload = encodeWorld({
    epoch: 9, at: 31232, full: true, timeLeft: 88.2, penned: 1, dogs: [],
    sheep: [{ id: 2, x: 7, z: -6, speed: 2, yaw: 1, state: 'alert' }]
  }, FIELD_BOUNDS);
  const result = decodePacket(payload, FIELD_BOUNDS);
  assert.equal(result.epoch, 9);
  assert.equal(result.penned, 1);
  assert.equal(result.timeLeft, 88.2);
  assert.equal(result.sheep[0].state, 'alert');
  assert(Math.abs(result.sheep[0].x - 7) < 0.002);
  assert.equal(decodePacket(payload.slice(0, -1), FIELD_BOUNDS), null);

  const frames = createInterpolation();
  frames.push([{ id: 2, x: 0, z: 0, yaw: 6.2 }], 1000, 1000);
  frames.push([{ id: 2, x: 2, z: 0, yaw: .1 }], 1100, 1100);
  assert(frames.sample(2, 1150).x > 0 && frames.sample(2, 1150).x < 2);
  assert(frames.sample(2, 2000).x <= 5);

  frames.push([{ id: 3, x: 0, z: 0, yaw: 0, speed: 6 }], 2100, 2100);
  frames.push([{ id: 3, x: .3, z: 0, yaw: 0, speed: 0 }], 2150, 2150);
  frames.push([], 2200, 2200);
  assert.equal(frames.sample(3, 2800).x, .3);
});

test('relay locks the roster, preserves snapshot order under jitter, and recovers after backpressure', async t => {
  const relay = createRelay({ jitter: 100 });
  await new Promise(resolve => relay.http.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    for (const ws of relay.sockets.clients) ws.terminate();
    relay.sockets.close();
    relay.http.close();
  });
  const url = `ws://127.0.0.1:${relay.http.address().port}/session`;
  async function connect(token) {
    const ws = new WebSocket(url);
    const messages = [];
    ws.on('message', (data, binary) => {
      messages.push(binary ? { type: 'world', packet: decodePacket(Uint8Array.from(data).buffer, FIELD_BOUNDS) } : JSON.parse(data));
    });
    await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
    function send(type, fields) { ws.send(JSON.stringify({ protocol: PROTOCOL, type, ...fields })); }
    send('hello', { build: 'test', token });
    return { ws, send, async take(type) {
      for (let i = 0; i < 200; i++) {
        const index = messages.findIndex(message => message.type === type);
        if (index >= 0) return messages.splice(index, 1)[0];
        await wait(5);
      }
      assert.fail('missing message ' + type);
    }, messages };
  }
  const host = await connect();
  assert.equal((await host.take('welcome')).id, 0);
  const guest = await connect();
  const token = (await guest.take('welcome')).token;
  const third = await connect();
  const fourth = await connect();
  assert.equal((await third.take('welcome')).id, 2);
  assert.equal((await fourth.take('welcome')).id, 3);
  const extra = await connect();
  assert.equal((await extra.take('error')).reason, 'full');
  fourth.ws.close();
  await host.take('peerLeave');
  host.send('load', { level: getLevel('default'), seed: 5 });
  assert.deepEqual((await guest.take('load')).players, [0, 1, 2]);
  const late = await connect();
  assert.equal((await late.take('error')).reason, 'started');
  guest.send('start', { epoch: 0, goAt: 0 });
  await wait(30);
  assert(!host.messages.some(message => message.type === 'start'));
  host.send('ready', { epoch: 0, hash: 'same' });
  guest.send('ready', { epoch: 0, hash: 'same' });
  third.send('ready', { epoch: 0, hash: 'same' });
  for (let roster; !roster?.players.every(player => player.ready);) roster = await host.take('roster');
  host.send('start', { epoch: 0, goAt: 1 });
  assert.equal((await guest.take('start')).goAt, 1);
  guest.ws.close();
  await new Promise(resolve => guest.ws.once('close', resolve));
  const countdownGuest = await connect(token);
  assert.equal((await countdownGuest.take('welcome')).state, 'countdown');
  assert.equal((await countdownGuest.take('load')).resumed, true);
  assert.equal((await countdownGuest.take('start')).goAt, 1);
  countdownGuest.send('ready', { epoch: 0, hash: 'same' });
  assert.equal((await host.take('keyframe')).id, 1);

  host.send('state', { epoch: 0, state: 'playing' });
  await countdownGuest.take('state');
  countdownGuest.send('bark', { epoch: 0, playerId: 3, pos: [1, 2, 3], stage: 3 });
  const bark = await host.take('bark');
  assert.equal(bark.playerId, 1);
  assert.equal(bark.stage, 3);
  host.send('bark', bark);
  assert.equal((await third.take('bark')).stage, 3);
  const world = (seq, full, sheep) => host.ws.send(encodeWorld({
    epoch: 0, seq, at: 1000 + seq * 50, full, timeLeft: 80, penned: seq > 0 ? 1 : 0, dogs: [], sheep
  }, FIELD_BOUNDS));
  const sheep = { id: 0, x: 1, z: 2, yaw: 0, speed: 0, state: 'graze' };
  world(0, true, [sheep]);
  await countdownGuest.take('world');
  await third.take('world');
  const relayedGuest = [...relay.sockets.clients].find(ws => ws._socket.remotePort === countdownGuest.ws._socket.localPort);
  Object.defineProperty(relayedGuest, 'bufferedAmount', { configurable: true, value: 256 * 1024 });
  sheep.state = 'penned';
  world(1, false, [sheep]);
  assert.equal((await third.take('world')).packet.sheep[0].state, 'penned');
  delete relayedGuest.bufferedAmount;
  world(2, false, []);
  await host.take('resync');
  world(3, true, [sheep]);
  const { packet } = await countdownGuest.take('world');
  assert.equal(packet.seq, 3);
  assert.equal(packet.full, true);
  assert.equal(packet.penned, 1);
  assert.equal(packet.sheep[0].state, 'penned');

  const jitter = [0.99, 0.99, 0, 0];
  t.mock.method(Math, 'random', () => jitter.shift() ?? 0.5);
  world(4, true, [sheep]);
  world(5, false, []);
  assert.equal((await countdownGuest.take('world')).packet.seq, 4);
  assert.equal((await countdownGuest.take('world')).packet.seq, 5);

  countdownGuest.send('resync', { epoch: 0 });
  await host.take('resync');
  world(6, false, [sheep]);
  world(7, true, [sheep]);
  assert.equal((await countdownGuest.take('world')).packet.seq, 7);

  countdownGuest.ws.close();
  await new Promise(resolve => countdownGuest.ws.once('close', resolve));
  host.send('kick', { id: 2 });
  assert.equal((await host.take('peerLeave')).id, 2);
  const resumed = await connect(token);
  assert.equal((await resumed.take('welcome')).id, 1);
  assert.deepEqual((await resumed.take('load')).players, [0, 1]);
  assert.equal((await resumed.take('state')).state, 'playing');
  host.send('game:end', { epoch: 0, result: 'victory', penned: 12 });
  assert.equal((await resumed.take('game:end')).penned, 12);
  host.send('restart', { epoch: 0 });
  assert.equal((await resumed.take('restart')).epoch, 1);
});

function setupSession(t, id) {
  let socket;
  const sent = [];
  const globals = {
    WebSocket: class {
      static OPEN = 1;
      readyState = 1;
      constructor() { socket = this; }
      send(data) { sent.push(data); }
    },
    sessionStorage: { setItem() {} },
    window: new EventTarget(),
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' })
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  t.mock.method(globalThis, 'setInterval', () => {});
  const network = connectSession({ url: 'ws://localhost/session' });
  const receive = (type, payload) => socket.onmessage({ data: JSON.stringify({ protocol: PROTOCOL, type, epoch: 0, ...payload }) });
  receive('welcome', { id, state: 'playing' });
  receive('roster', { players: [0, 1, 2].map(id => ({ id })) });
  const scene = new Group();
  const dogs = [0, 1, 2].map(dogId => {
    const group = new Group();
    scene.add(group);
    return { id: dogId, group, remote: dogId !== id, position: group.position, velocity: new Vector3(),
      barkPose() {}, reset(pos) { group.position.copy(pos); },
      present(dt, frame) {
        group.position.set(frame.x, frame.y, frame.z);
        this.ridingSheep = game.sheep.list[frame.ride];
      } };
  });
  const game = {
    THREE: { Vector3 }, resetWorld() {},
    dogs, dog: dogs[id], sheep: { list: [] }, events: createEventBus(), flow: createMirrorFlow(0),
    dogSpawns: new Map([[1, { pos: new Vector3(5, .7, 5), yaw: 0 }]]),
    terrain: { bounds: FIELD_BOUNDS, getHeightAt: () => 0 },
    pen: { layout: { position: [0, 0, 0] } }, props: { colliders: [] }
  };
  network.attach(game);
  return { game, scene, receive, network, sent, receiveDog(pose) {
    socket.onmessage({ data: encodeDog({ id: 1, x: 0, z: 0, yaw: 0, ...pose }, 0, FIELD_BOUNDS) });
  }, receiveWorld(packet) {
    socket.onmessage({ data: encodeWorld({ epoch: 0, timeLeft: 100, dogs: [], sheep: [], ...packet }, FIELD_BOUNDS) });
  } };
}

test('a guest holds deltas after a sequence gap and resumes with a full snapshot', t => {
  const { game, receiveWorld, network, sent } = setupSession(t, 1);
  const at = Date.now() - 500;
  receiveWorld({ seq: 65535, at, full: true, penned: 1 });
  receiveWorld({ seq: 1, at: at + 100, penned: 3 });
  receiveWorld({ seq: 0, at: at + 50, penned: 2 });
  assert.equal(game.flow.sheepInPen, 1);
  assert.equal(sent.map(JSON.parse).filter(message => message.type === 'resync').length, 1);
  receiveWorld({ seq: 0, at: at + 50, full: true, penned: 2 });
  assert.equal(game.flow.sheepInPen, 2);
  receiveWorld({ seq: 1, at: at + 100, penned: 3 });
  assert.equal(game.flow.sheepInPen, 3);
  assert.equal(network.metrics().dropped, 2);
});

test('an oversized level is rejected locally before it can close the room socket', t => {
  const { network, sent } = setupSession(t, 0);
  const previous = sent.length;
  assert.throws(() => network.load({ title: '羊'.repeat(MAX_MESSAGE_BYTES / 3 + 1) }, 123, {}), /上限/);
  assert.equal(sent.length, previous);
});

test('in-place reconnect removes departed dogs before the following roster message', t => {
  const { game, scene, receive } = setupSession(t, 1);
  const departed = game.dogs[2];
  receive('load', { resumed: true, players: [0, 1] });
  assert.deepEqual(game.dogs.map(dog => dog.id), [0, 1]);
  assert.equal(departed.group.parent, null);
  assert.equal(scene.children.length, 2);
});

test('host relays batched light barks and limits repeated full barks with jitter tolerance', t => {
  const { game, receive, sent } = setupSession(t, 0);
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const dog = game.dogs[1];
  const pose = t.mock.method(dog, 'barkPose');
  const heard = [];
  game.events.on('dog:bark', event => heard.push(event));
  const bark = (stage, overrides) => receive('bark', { playerId: 1, pos: [1, 2, 3], stage, ...overrides });
  const forwarded = () => sent.map(JSON.parse).filter(message => message.type === 'bark');
  bark(0, { epoch: 1 });
  bark(0, { pos: [6, 0, 0] });
  bark(0, { pos: [0, null, 0] });
  bark(0, { playerId: 0 });
  bark(-1);
  bark(4);
  bark(1.5);
  assert.equal(heard.length, 0);
  bark(3, { ridingSheepId: 99 });
  assert.deepEqual(heard[0], { dogId: 1, remote: true, pos: new Vector3(1, 2, 3), stage: 3, ridingSheepId: undefined });
  assert.deepEqual(forwarded()[0], { protocol: PROTOCOL, type: 'bark', epoch: 0, playerId: 1,
    pos: [1, 2, 3], stage: 3 });

  now = 10_050;
  bark(0);
  bark(1);
  bark(0);
  bark(2);
  bark(3);
  now = 11_100;
  bark(2);
  bark(3);
  bark(3);
  assert.deepEqual(heard.map(event => event.stage), [3, 0, 1, 0, 2, 2, 3]);
  assert.deepEqual(pose.mock.calls.map(call => call.arguments[0]), heard.map(event => event.stage));
  assert.deepEqual(forwarded().map(message => message.stage), heard.map(event => event.stage));
});

test('host validates full bark timing independently for each guest', t => {
  const { game, receive } = setupSession(t, 0);
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const heard = [];
  game.events.on('dog:bark', ({ dogId, stage }) => heard.push([dogId, stage]));
  const bark = (playerId, stage) => receive('bark', { playerId, pos: [0, 0, 0], stage });
  bark(1, 3);
  now += 100;
  bark(1, 3);
  bark(2, 3);
  now += 1100;
  bark(1, 3);
  assert.deepEqual(heard, [[1, 3], [2, 3], [1, 3]]);
});

test('host uses ride geometry at the time of a bark before the updated guest pose arrives', t => {
  const world = createGame([{ pos: [0, 0] }, { pos: [4, 0] }]);
  world.flow.setState('playing');
  const { game, network, receive, receiveDog, sent } = setupSession(t, 0);
  game.sheep = world.sheep;
  game.party = createPartyRound(game, {});
  initSheepBarkListener(game);
  const [sheep, distantSheep] = game.sheep.list;
  const guest = game.dogs[1];
  const backY = sheepBackHeight(sheep) + HIP_HEIGHT;
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const bark = (y, ridingSheepId) => receive('bark', { playerId: 1, pos: [0, y, 0], stage: 1, ridingSheepId });
  const lastBark = () => sent.map(JSON.parse).findLast(message => message.type === 'bark');

  receiveDog({ y: HIP_HEIGHT });
  network.applyRemote(0);
  assert.equal(guest.ridingSheep, undefined);
  bark(backY, sheep.id);
  assert.equal(sheep.behavior.bark.fromBack, true);
  assert.equal(lastBark().ridingSheepId, sheep.id);

  receiveDog({ y: backY, ride: sheep.id });
  network.applyRemote(0);
  assert.equal(guest.ridingSheep, sheep);
  now += 2000;
  bark(backY + 0.05);
  assert.equal(sheep.behavior.bark.fromBack, false);
  assert.equal(lastBark().ridingSheepId, undefined);

  receiveDog({ y: backY + 0.05 });
  network.applyRemote(0);
  assert.equal(guest.ridingSheep, undefined);
  now += 2000;
  bark(sheepBackHeight(distantSheep) + HIP_HEIGHT, distantSheep.id);
  assert.equal(distantSheep.behavior.bark.fromBack, false);
  assert.equal(lastBark().ridingSheepId, undefined);

  now += 2000;
  bark(HIP_HEIGHT, sheep.id);
  assert.equal(lastBark().ridingSheepId, undefined);
});

test('a guest riding a moving sheep can bark from the interpolated back but not far behind it', t => {
  const world = createGame([{ pos: [0, 0.4] }]);
  const { game, receive, receiveDog, network, sent } = setupSession(t, 0);
  game.sheep = world.sheep;
  const [sheep] = world.sheep.list;
  sheep.model.rotation.y = 0;
  sheep.velocity.z = 4;
  const y = sheepBackHeight(sheep) + HIP_HEIGHT;
  receiveDog({ y, z: -0.5, ride: sheep.id });
  network.applyRemote(0);
  let now = 10000;
  t.mock.method(Date, 'now', () => now);
  const barkAt = z => {
    receive('bark', { playerId: 1, pos: [0, y, z], stage: 0, ridingSheepId: sheep.id });
    return sent.map(JSON.parse).findLast(message => message.type === 'bark').ridingSheepId;
  };
  // At 100 ms of interpolation delay the sheep's centre is at z=0 on the guest.
  assert.equal(barkAt(-0.5), sheep.id);
  now += 2000;
  assert.equal(barkAt(-3), undefined);
});

test('host resets guest full bark timing after reconnect and restart', t => {
  const { game, receive } = setupSession(t, 0);
  let now = 10_000;
  t.mock.method(Date, 'now', () => now);
  const heard = [];
  game.events.on('dog:bark', ({ stage }) => heard.push(stage));
  const bark = (stage, epoch = 0) => receive('bark', { playerId: 1, pos: [0, 0, 0], stage, epoch });
  bark(3);
  now += 100;
  bark(3);
  receive('roster', { players: [{ id: 0, online: true }, { id: 1, online: false }] });
  receive('roster', { players: [{ id: 0, online: true }, { id: 1, online: true }] });
  bark(3);
  receive('restart', { epoch: 1 });
  bark(3, 1);
  receive('state', { epoch: 1, state: 'playing' });
  bark(3);
  bark(3, 1);
  assert.deepEqual(heard, [3, 3, 3]);
});

test('guest sends its local bark stage and plays other dogs without echoing its own bark', t => {
  const { game, receive, sent } = setupSession(t, 1);
  receive('dogCorrect', { pos: [0, 0, 0], yaw: 0 });
  const heard = [];
  game.events.on('dog:bark', event => heard.push(event));
  const poses = game.dogs.map(dog => t.mock.method(dog, 'barkPose'));
  game.events.emit('dog:bark', { pos: new Vector3(1, 2, 3), dogId: 1, stage: 2 });
  receive('bark', { playerId: 1, pos: [1, 2, 3], stage: 2 });
  receive('bark', { playerId: 0, pos: [4, 5, 6], stage: 1 });
  receive('bark', { playerId: 2, pos: [9, 8, 7], stage: 3, ridingSheepId: 4 });
  assert.deepEqual(sent.map(JSON.parse).filter(message => message.type === 'bark'), [
    { protocol: PROTOCOL, type: 'bark', epoch: 0, playerId: 1, pos: [1, 2, 3], stage: 2 }
  ]);
  assert.deepEqual(heard, [
    { dogId: 1, pos: new Vector3(1, 2, 3), stage: 2 },
    { dogId: 0, pos: new Vector3(4, 5, 6), stage: 1, remote: true, ridingSheepId: undefined },
    { dogId: 2, pos: new Vector3(9, 8, 7), stage: 3, remote: true, ridingSheepId: 4 }
  ]);
  assert.deepEqual(poses.map(pose => pose.mock.calls.map(call => call.arguments[0])), [[1], [], [3]]);
});

test('host accepts a guest standing on and jumping off a high prop, then corrects a true out-of-bounds pose', t => {
  const { game, network, receiveDog, sent } = setupSession(t, 0);
  const corrections = () => sent.filter(data => typeof data === 'string').map(JSON.parse)
    .filter(message => message.type === 'dogCorrect');
  const platform = getPropCollider({ type: 'hay', pos: [0, 0], size: 2, elevation: 9 });
  game.props.colliders.push(platform);
  const standingY = platform.top + HIP_HEIGHT;
  receiveDog({ y: standingY, flags: 1 });
  assert.equal(corrections().length, 0);
  network.applyRemote(0);
  assert(Math.abs(game.dogs[1].position.y - standingY) < .01);
  receiveDog({ y: standingY + 1.5 });
  receiveDog({ x: 4, y: standingY + 1 });
  receiveDog({ x: 5, y: standingY });
  assert.equal(corrections().length, 0);
  receiveDog({ x: 5, y: HIP_HEIGHT, flags: 1 });
  receiveDog({ x: 5, y: standingY });
  assert.equal(corrections().length, 1);
  assert.deepEqual(corrections()[0].pos, [5, .7, 5]);
});

test('party barks build, decay, trigger flee from the actual speaker, and cannot extend it during immunity', async () => {
  const game = await createGame([{ pos: [0, 0] }]);
  game.party = createPartyRound(game, {});
  const [sheep] = game.sheep.list;
  const hits = [];
  game.events.on('sheep:startled', ({ dogId }) => hits.push(dogId));
  const bark = dogId => game.events.emit('dog:bark', { dogId, pos: sheep.position.clone().add(new Vector3(-3, 0, 0)) });
  bark(0);
  tick(game);
  assert.equal(sheep.state, 'yield');
  for (let i = 1; i < 120; i++) tick(game);
  bark(0);
  for (let i = 0; i < 120; i++) tick(game);
  bark(1);
  assert.equal(sheep.state, 'flee');
  tick(game);
  const left = sheep.fleeTimer;
  bark(0);
  assert.equal(sheep.fleeTimer, left);
  assert.deepEqual(hits, [1]);
  assert.deepEqual([180, 150, 80, 40].map(partyPhase), [0, 1, 2, 3]);
});

test('a distant party bark wears off and credits the dog if the sheep reaches the pen', async () => {
  const game = await createGame([{ pos: [0, 0] }], { pen: { pos: [0, 0, -9], width: 4.6, rotation: 0 } });
  game.party = createPartyRound(game, {});
  const [sheep] = game.sheep.list;
  const bark = () => game.events.emit('dog:bark', { dogId: 1, pos: game.dog.position.clone() });
  game.dog.position.set(-9, 0, 0);
  bark();
  tick(game);
  assert.equal(sheep.state, 'yield');
  for (let i = 0; i < 29; i++) tick(game);
  assert.equal(sheep.state, 'recover');

  game.events.emit('game:reset');
  const [gateX, gateZ] = game.pen.layout.toWorld(0, -0.29);
  sheep.position.set(gateX, 0, gateZ);
  sheep.velocity.set(0, 0, 0);
  const [x, z] = game.pen.layout.toWorld(0, -9.29);
  game.dog.position.set(x, 0, z);
  bark();
  for (let i = 0; i < 35; i++) tick(game);
  assert.equal(game.flow.sheepInPen, 1);
  assert.equal(game.party.results('victory', 1).players[0].penned, 1);
  assert.equal(game.party.results('victory', 1).players[0].rescue, true);
});

test('five formal levels load and a wrong color crossing never counts', async () => {
  assert.equal(campaignNames.length, 5);
  assert.deepEqual(campaignNames.map(name => getLevel(name).sheep.length), [15, 15, 20, 20, 25]);
  const level = CAMPAIGN['party-colors'];
  const game = await createGame([level.sheep[0]]);
  game.sheep.list[0].team = 'red';
  game.pen = createPens(game, level);
  const sheep = game.sheep.list[0];
  function cross(team) {
    const pen = game.pen.forSheep({ team });
    const [x, z] = pen.layout.toWorld(0, -0.1);
    sheep.position.set(x, 0, z);
    game.sheep.moveContact(sheep, ...pen.layout.toWorld(0, 0.15));
  }
  cross('blue');
  assert.equal(game.flow.sheepInPen, 0);
  cross('red');
  assert.equal(game.flow.sheepInPen, 1);
  assert.equal(game.flow.state, 'victory');
});

const bluePen = { pos: [0, 0, 0], width: 4.6, rotation: 0, team: 'blue' };

function setupDogShove(pen) {
  const game = createGame([{ pos: [0, -0.005], team: 'red' }], { dogStart: [0, -2], pen });
  const [sheep] = game.sheep.list;
  sheep.model.rotation.y = 0;
  game.dog.position.z = sheep.position.z - sheep.model.userData.contactBody.back - 0.62 - 0.001;
  game.input.move.y = -1;
  game.input.sprint = true;
  return game;
}

for (const dt of [DT, 0.05]) {
  test(`a dog pushing a red sheep into the blue gate preserves body clearance at dt=${dt}`, () => {
    const game = setupDogShove(bluePen);
    const [sheep] = game.sheep.list;
    const wrong = [];
    game.events.on('sheep:wrong-pen', ({ id }) => wrong.push(id));

    tick(game, dt);

    assert.deepEqual(wrong, [sheep.id]);
    assert.equal(game.flow.sheepInPen, 0);
    assert(sheep.position.z < 0, 'the sheep stayed inside the wrong gate');
    assert(!overlapsSheepBody(sheep, game.dog.position, game.dog.yaw), 'the dog entered the sheep torso');
  });

  test(`a dog pushing a red sheep into the red gate counts once at dt=${dt}`, () => {
    const game = setupDogShove({ ...bluePen, team: 'red' });
    const [sheep] = game.sheep.list;
    const penned = [];
    game.events.on('sheep:penned', ({ id }) => penned.push(id));
    game.events.on('sheep:wrong-pen', () => assert.fail('the sheep was rejected at its own gate'));

    tick(game, dt);
    tick(game, dt);

    assert.deepEqual(penned, [sheep.id]);
    assert.equal(game.flow.sheepInPen, 1);
    assert.equal(game.flow.state, 'victory');
  });

  test(`a flock push into the wrong gate preserves body clearance at dt=${dt}`, () => {
    const game = createGame([{ pos: [0, -0.001], team: 'red' }, { pos: [0, -2], team: 'red' }], { pen: bluePen });
    const [front, rear] = game.sheep.list;
    const wrong = [];
    game.events.on('sheep:wrong-pen', ({ id }) => wrong.push(id));
    const frontBody = front.model.userData.contactBody;
    const rearBody = rear.model.userData.contactBody;
    front.model.rotation.y = rear.model.rotation.y = 0;
    rear.position.z = front.position.z - frontBody.back - rearBody.front - 0.0001;
    rear.state = 'recover';
    rear.velocity.z = 7;

    tick(game, dt);

    assert.deepEqual(wrong, [front.id]);
    assert.equal(game.flow.sheepInPen, 0);
    assert(front.position.z < 0, 'the sheep stayed inside the wrong gate');
    const { gap } = contact(rearBody, rear.model.rotation.y, frontBody, front.model.rotation.y,
      front.position.x - rear.position.x, front.position.z - rear.position.z);
    assert(gap >= -0.00001, `the sheep torsos overlapped by ${-gap} m`);
  });

  test(`a sheep blocked before the wrong gate earns no penalty at dt=${dt}`, () => {
    const game = createGame([{ pos: [0, -0.07], team: 'red' }, { pos: [0, 2], team: 'blue' }],
      { dogStart: [0, -4], pen: bluePen });
    game.party = createPartyRound(game, {});
    const [red, blue] = game.sheep.list;
    red.model.rotation.y = blue.model.rotation.y = 0;
    red.state = 'yield';
    red.velocity.z = 5;
    blue.state = 'penned';
    blue.position.z = red.position.z + red.model.userData.contactBody.front + blue.model.userData.contactBody.back + 0.001;
    const wrong = [];
    game.events.on('sheep:wrong-pen', ({ id }) => wrong.push(id));

    tick(game, dt);

    assert(red.position.z < -0.06, 'the penned sheep did not stop the red sheep before the gate');
    assert.deepEqual(wrong, []);
    assert.equal(game.party.results('defeat', 180).players[0].wrong, 0);
  });
}

test('a sheep carrying a dog retains its place at a narrow gate', () => {
  const pen = createPens({}, CAMPAIGN['party-narrow']);
  const atGate = z => {
    const [x, worldZ] = pen.layout.toWorld(0, z);
    return new Vector3(x, 0, worldZ);
  };
  const front = { position: atGate(-1), state: 'yield' };
  const rear = { position: atGate(-2.5), state: 'yield' };
  const groundDog = { position: atGate(-5) };
  const rider = { position: atGate(-1.7), ridingSheep: front };
  const flock = [front, rear];
  const pressure = pen.gatePressure(flock, [groundDog, rider]);
  assert(pressure.pressed.has(front));
  assert.deepEqual([...pressure.waiting], [rear]);
  assert.equal(pen.gatePressure([front], [rider]).pressed.size, 0);
});

test('an award is skipped when the overall winner already has a title', () => {
  const events = createEventBus();
  const round = createPartyRound({ events }, {});
  for (let i = 0; i < 4; i++) {
    events.emit('dog:bark', { dogId: 0 });
    events.emit('sheep:startled', { dogId: 0 });
  }
  events.emit('sheep:startled', { dogId: 1 });
  const { awards } = round.results('victory', 90);
  assert.deepEqual(awards, [{ title: '最佳捣蛋狗', name: '1P' }]);
});

test('duplicate online names still identify the right award winners', () => {
  const events = createEventBus();
  const round = createPartyRound({ events, network: { name: () => '小黑' } }, {});
  events.emit('dog:bark', { dogId: 2 });
  events.emit('sheep:startled', { dogId: 0 });
  const { players, awards } = round.results('victory', 90);
  assert.deepEqual(players.map(player => player.name), ['3P · 小黑', '1P · 小黑']);
  assert.deepEqual(awards, [{ title: '最佳捣蛋狗', name: '3P · 小黑' }, { title: '羊群灾难制造者', name: '1P · 小黑' }]);
});

test('the rescue award requires a sustained separation followed by penning', () => {
  const events = createEventBus();
  const sheep = [0, 1].map(id => ({ id, state: 'yield', position: new Vector3(id * 2, 0, 0) }));
  const flow = { timeLeft: 39 };
  const round = createPartyRound({ events, flow, sheep: { list: sheep }, dogs: [] }, {});
  function pen() {
    for (const animal of sheep) {
      animal.state = 'penned';
      events.emit('sheep:penned', { id: animal.id });
    }
  }
  round.update(1);
  round.update(3);
  pen();
  assert(!round.results('victory', 141).team.includes('救援专家'));

  events.emit('game:reset');
  flow.timeLeft = 100;
  for (const animal of sheep) animal.state = 'yield';
  sheep[1].position.x = 12;
  round.update(1);
  round.update(2);
  sheep[1].position.x = 2;
  round.update(1);
  pen();
  assert(round.results('victory', 80).team.includes('救援专家'));

  events.emit('game:reset');
  assert(!round.results('victory', 80).team.includes('救援专家'));
});
