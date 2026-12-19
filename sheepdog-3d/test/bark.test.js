import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createGame, installDocument, removeDocument } from './game-harness.js';
import { createBarkAudio } from '../src/entities/bark-audio.js';
import { createInput } from '../src/input/input.js';
import { createGamepadInput } from '../src/input/gamepad.js';
import { createTestDog } from '../test-fixtures/dog.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';
import { createPartyRound } from '../src/game/party.js';

test.before(installDocument);
test.after(removeDocument);

function keyboard(t, sheep = []) {
  const game = createGame(sheep, { dogStart: [0, 0] });
  const listeners = {};
  const listen = (key, fn) => { listeners[key] = fn; };
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const target = { addEventListener: listen, removeEventListener() {} };
  Object.assign(globalThis, target);
  Object.assign(document, target);
  game.renderer.domElement = target;
  game.input = createInput(game);
  t.after(() => {
    game.input.destroy();
    delete globalThis.addEventListener;
    delete globalThis.removeEventListener;
  });
  const heard = [];
  game.events.on('dog:bark', e => heard.push(e.stage));
  function key(type, timeStamp, repeat = false, delivered = timeStamp) {
    now = delivered;
    listeners[type]({ code: 'KeyE', repeat, timeStamp });
  }
  function frame(ms) {
    now = ms;
    game.dog.update(.05);
    game.input.endFrame();
  }
  return { game, heard, frame, key };
}

test('keyboard cooldown uses physical press times across frames and still reports blocked presses', t => {
  const { key, frame, heard, game } = keyboard(t);
  const presses = [];
  game.events.on('dog:bark-press', ({ dogId }) => presses.push(dogId));
  for (let i = 0; i < 6; i++) {
    key('keydown', 100 * i);
    key('keydown', 100 * i + 20, true);
    key('keyup', 100 * i + 40);
    if (i % 2) frame(100 * i + 60);
  }
  frame(700);
  assert.deepEqual(heard, [0, 0]);
  assert.deepEqual(presses, [0, 0, 0, 0, 0, 0]);
  assert.ok(Math.abs(game.dog.barkCooldown - .04) < 1e-8);
  frame(750);
  assert.equal(game.dog.barkCooldown, 0);
  key('keydown', 800);
  frame(1150);
  assert.ok(game.dog.barkCharge > .25);
  key('keyup', 1200);
  key('keydown', 1210);
  frame(1230);
  assert.deepEqual(heard, [0, 0, 1]);
  assert.ok(game.dog.barkCharge < .03);
  frame(2410);
  key('keyup', 2420);
  key('keydown', 2430);
  key('keyup', 2480);
  frame(2500);
  assert.deepEqual(heard, [0, 0, 1, 3]);
  assert.ok(Math.abs(game.dog.barkCooldown - .21) < 1e-8);
  frame(2770);
  assert.deepEqual(heard, [0, 0, 1, 3], 'blocked taps are never replayed');
  key('keydown', 2780);
  key('keyup', 2800);
  frame(2800);
  assert.deepEqual(heard, [0, 0, 1, 3, 0]);
});

test('a tap cooldown blocks premature releases and cancels their breath, while a hold starts immediately', t => {
  const { key, frame, heard, game } = keyboard(t);
  const breaths = [];
  const cancelled = [];
  game.events.on('dog:inhale', ({ dogId }) => breaths.push(dogId));
  game.events.on('dog:cancel-inhale', ({ dogId }) => cancelled.push(dogId));
  key('keydown', 0);
  key('keyup', 30);
  frame(30);
  assert.ok(Math.abs(game.dog.barkCooldown - .3) < 1e-8);
  key('keydown', 40);
  frame(200);
  assert.ok(game.dog.barkCharge > 0);
  assert.deepEqual(breaths, [0]);
  key('keyup', 240);
  frame(245);
  assert.deepEqual(heard, [0]);
  assert.deepEqual(cancelled, [0]);
  assert.equal(game.dog.barkCharge, 0);
  key('keydown', 250);
  frame(270);
  assert.ok(game.dog.barkCharge > 0 && game.dog.barkCooldown > 0);
  frame(1450);
  frame(1600);
  assert.deepEqual(heard, [0, 3]);
  key('keyup', 1620);
  frame(1700);
  assert.deepEqual(heard, [0, 3]);
});

test('one stalled frame accepts separated taps but no intervening fast taps', t => {
  const { key, frame, heard, game } = keyboard(t);
  for (const start of [0, 80, 320, 400, 640]) {
    key('keydown', start, false, 1000);
    key('keyup', start + 20, false, 1000);
  }
  frame(1000);
  assert.deepEqual(heard, [0, 0, 0]);
  assert.equal(game.dog.barkCooldown, 0);
});

test('a tap pressed during recovery does not fire when released after the ring fills', t => {
  const { key, frame, heard } = keyboard(t);
  key('keydown', 0);
  key('keyup', 40);
  frame(40);
  key('keydown', 325);
  key('keyup', 355);
  frame(360);
  assert.deepEqual(heard, [0]);
  key('keydown', 365);
  key('keyup', 410);
  frame(415);
  assert.deepEqual(heard, [0, 0]);
});

test('blocked releases do not retrigger dog movement, sheep response or team bark counts', t => {
  const { key, frame, heard, game } = keyboard(t, [{ pos: [3, 0] }]);
  game.party = createPartyRound(game, {});
  const pose = t.mock.method(game.dog, 'barkPose');
  const sheepHeard = [];
  game.events.on('sheep:heard-bark', e => sheepHeard.push(e));
  key('keydown', 0);
  key('keyup', 20);
  frame(20);
  const startle = game.sheep.list[0].behavior.startle;
  for (const start of [50, 100, 150, 200]) {
    key('keydown', start);
    key('keyup', start + 20);
    frame(start + 20);
  }
  assert.deepEqual(heard, [0]);
  assert.equal(pose.mock.callCount(), 1);
  assert.equal(sheepHeard.length, 1);
  assert.equal(game.sheep.list[0].behavior.startle, startle);
  assert.equal(game.party.results('victory', 10).players[0].barks, 1);
});

test('keyboard and gamepad dogs cool down and report presses independently', t => {
  const { key, frame, game } = keyboard(t);
  const held = { pressed: false };
  const pad = { connected: true, index: 0, mapping: 'standard', axes: [0, 0], buttons: [{}, held] };
  const gamepad = createGamepadInput(() => [pad]);
  const partner = createTestDog(game);
  partner.id = 1;
  partner.position.x = 10;
  game.dogs.push(partner);
  const heard = [];
  const presses = [];
  game.events.on('dog:bark', ({ dogId }) => heard.push(dogId));
  game.events.on('dog:bark-press', ({ dogId }) => presses.push(dogId));
  function padStep(pressed, dt = .05) {
    held.pressed = pressed;
    gamepad.update();
    partner.update(dt, gamepad.intent({ yaw: 0, pitch: 0 }));
  }
  padStep(false);
  key('keydown', 0);
  key('keyup', 20);
  frame(20);
  padStep(true);
  padStep(false);
  assert.deepEqual(heard, [0, 1]);
  key('keydown', 100);
  key('keyup', 120);
  frame(120);
  padStep(true);
  padStep(false);
  assert.deepEqual(heard, [0, 1]);
  assert.deepEqual(presses, [0, 1, 0, 1]);
  assert.ok(game.dog.barkCooldown > 0 && partner.barkCooldown > 0);
  padStep(false, .3);
  padStep(true);
  padStep(false);
  assert.deepEqual(heard, [0, 1, 1]);
  assert.ok(game.dog.barkCooldown > 0);
});

test('a controller press just before recovery stays blocked when the release frame is longer', () => {
  const game = createGame([], { dogStart: [0, 0] });
  let calls = 0;
  game.events.on('dog:bark', () => calls++);
  const step = (bark, dt) => game.dog.update(dt, {
    bark, moveX: 0, moveY: 0, camYaw: 0, camPitch: 0, sprint: false, jump: false
  });
  step(true, .05);
  step(false, .05);
  for (let i = 0; i < 5; i++) step(false, .05);
  step(true, .03);
  step(false, .05);
  assert.equal(calls, 1);
  step(true, .05);
  step(false, .02);
  assert.equal(calls, 2);
});

test('a delayed key-up keeps the real tap duration', t => {
  const { key, frame, heard } = keyboard(t);
  key('keydown', 0);
  frame(50);
  key('keyup', 80, false, 1300);
  frame(1310);
  assert.deepEqual(heard, [0]);
});

test('hold time counts from key-down while the breath pose waits for 150 ms', t => {
  const { game, key, frame, heard } = keyboard(t);
  frame(0);
  const head = game.dog.group.getObjectByName('Head');
  const rest = head.position.z;
  const breaths = [];
  game.events.on('dog:inhale', e => breaths.push(e.elapsed));
  key('keydown', 0);
  frame(149);
  assert.deepEqual(breaths, []);
  frame(150);
  assert.equal(game.dog.barkCharge, .15 / 1.2);
  assert.deepEqual(breaths, [.15]);
  assert.equal(head.position.z, rest);
  frame(170);
  assert.deepEqual(breaths, [.15]);
  assert.ok(head.position.z < rest);
  frame(179);
  key('keyup', 185);
  frame(190);
  assert.deepEqual(breaths, [.15]);
  assert.deepEqual(heard, [1]);
});

test('repeated taps move the muzzle smoothly with a small forward pulse', () => {
  const game = createGame([], { dogStart: [0, 0] });
  const head = game.dog.group.getObjectByName('Head');
  let previous = head.rotation.x;
  let lowest = previous;
  for (let frame = 0; frame < 60; frame++) {
    if (frame < 24 && frame % 6 === 0) game.dog.barkPose(0);
    game.dog.update(1 / 60);
    assert.ok(Math.abs(head.rotation.x - previous) < .025);
    assert.ok(head.rotation.x > -.06);
    previous = head.rotation.x;
    lowest = Math.min(lowest, previous);
  }
  assert.ok(lowest < -.025);
  assert.ok(Math.abs(head.rotation.x) < .001);
});

test('disconnecting a controller cancels both breaths until fresh presses', t => {
  const { key, game, heard } = keyboard(t);
  const pad = { connected: true, index: 0, mapping: 'standard', axes: [0, 0], buttons: [{}, { pressed: false }] };
  const spare = { ...pad, index: 1, buttons: [{}, { pressed: false }] };
  game.gamepad = createGamepadInput(() => [pad, spare]);
  game.dogCamera = { yaw: 0, pitch: 0 };
  const partner = createTestDog(game);
  partner.id = 1;
  partner.position.x = 5;
  game.dogs.push(partner);
  game.gamepad.update();
  pad.buttons[1].pressed = true;
  key('keydown', 0);
  key('keydown', 100, true);
  game.step(.05);
  assert.ok(game.dogs.every(dog => dog.barkCharge > 0));
  pad.connected = false;
  assert.equal(game.step(.05), false);
  // A second already-connected controller starts with a neutral B button.
  key('keydown', 1500, true);
  game.step(.05);
  assert.ok(game.dogs.every(dog => dog.barkCharge === 0));
  spare.buttons[1].pressed = true;
  key('keyup', 1550);
  game.step(.05);
  assert.deepEqual(heard, []);
  spare.buttons[1].pressed = false;
  game.step(.05);
  assert.deepEqual(heard, [0]);
});

test('blur, settings and reset cancel the breath instead of releasing it', t => {
  const { key, frame, heard, game } = keyboard(t);
  captureWorldSpawn(game);
  key('keydown', 0);
  frame(700);
  key('blur', 701);
  key('keyup', 720);
  frame(800);
  key('keydown', 850);
  frame(1200);
  game.input.setEnabled(false);
  game.input.setEnabled(true);
  frame(1500);
  assert.equal(game.dog.barkCharge, 0);
  assert.deepEqual(heard, []);
  key('keydown', 1600);
  frame(2810);
  assert.equal(game.dog.barkNeedsRelease, true);
  game.input.setEnabled(false);
  resetWorld(game);
  frame(2900);
  assert.equal(game.dog.barkNeedsRelease, false);
  assert.deepEqual(heard, [3]);
});

test('a world reset discards queued key releases and starts with no cooldown', t => {
  const { key, frame, heard, game } = keyboard(t);
  captureWorldSpawn(game);
  key('keydown', 0);
  key('keyup', 20);
  frame(20);
  assert.ok(game.dog.barkCooldown > 0);
  key('keydown', 40);
  key('keyup', 80);
  resetWorld(game);
  frame(100);
  assert.deepEqual(heard, [0]);
  assert.equal(game.dog.barkCooldown, 0);
  key('keydown', 120);
  key('keyup', 140);
  frame(140);
  assert.deepEqual(heard, [0, 0]);
});

for (const fps of [20, 60]) {
  test(`at ${fps} fps a hold inhales, fires once at 1.2 seconds, and waits for release`, () => {
    const game = createGame([3, 10, 16, 18].map(x => ({ pos: [x, 0] })), { dogStart: [0, 0] });
    const heard = [], breaths = [];
    game.events.on('dog:bark', e => heard.push(e.stage));
    game.events.on('dog:inhale', e => breaths.push(e.dogId));
    const step = held => {
      game.input.down = key => key === 'bark' && held;
      game.dog.update(1 / fps);
    };
    for (let i = 1; i < 1.2 * fps; i++) step(true);
    assert.deepEqual(heard, []);
    assert.deepEqual(breaths, [0]);
    assert.ok(game.dog.barkCharge > .95);
    assert.ok(game.sheep.list.every(s => s.state !== 'flee'));
    step(true);
    assert.deepEqual(heard, [3]);
    assert.equal(game.dog.barkCharge, 0);
    assert.equal(game.dog.barkNeedsRelease, true);
    assert.deepEqual(game.sheep.list.map(s => s.state === 'flee'), [true, true, true, false]);
    for (let i = 0; i < 3 * fps; i++) step(true);
    step(false);
    assert.equal(game.dog.barkNeedsRelease, false);
    assert.deepEqual(breaths, [0]);
    assert.deepEqual(heard, [3]);
    for (const seconds of [.05, .2, .65, 1.15]) {
      for (let i = 0; i < Math.ceil(.3 * fps); i++) step(false);
      for (let i = 0; i < Math.round(seconds * fps); i++) step(true);
      step(false);
    }
    assert.deepEqual(heard, [3, 0, 1, 2, 2]);
  });
}

test('early release only reaches the sheep within its current radius', () => {
  for (const [held, count] of [[.05, 1], [.2, 2], [.8, 3]]) {
    const game = createGame([3, 7, 10, 12].map(x => ({ pos: [x, 0] })), { dogStart: [0, 0] });
    game.input.down = key => key === 'bark';
    for (let i = 0; i < held * 20; i++) game.dog.update(.05);
    assert.ok(game.sheep.list.every(s => s.state !== 'flee'));
    game.input.down = () => false;
    game.dog.update(.05);
    const reached = game.sheep.list.filter(s => s.behavior.bark !== null);
    assert.equal(reached.length, count);
    for (const sheep of reached) {
      if (held < .65) {
        assert.ok(sheep.behavior.barkPush > 0);
        assert.ok(!sheep.barkJump);
      } else {
        assert.equal(sheep.state, 'flee');
        assert.equal(sheep.fleeTimer, .85);
      }
    }
  }
});

test('party barks accumulate at close range, extend to new sheep and preserve a pending jump', () => {
  const game = createGame([{ pos: [3, 0], personality: 'timid' }, { pos: [12, 0] }]);
  game.party = {};
  const [near, far] = game.sheep.list;
  const bark = stage => game.events.emit('dog:bark', { pos: new Vector3(), dogId: 0, stage });
  bark(1);
  assert.equal(near.behavior.startle, 0.5);
  assert.equal(far.behavior.startle, 0);
  bark(1);
  assert.equal(near.state, 'alert');
  const source = near.behavior.bark;
  bark(3);
  assert.equal(near.behavior.bark, source);
  assert.ok(far.behavior.startle > 0);
  assert.ok(far.behavior.barkPush > 0);
});

test('whole short recordings alternate, bunched packets do not echo, and cancel interrupts only the breath', async t => {
  const played = [];
  let audio;
  globalThis.window = new EventTarget();
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 1;
    constructor() { audio = this; }
    decodeAudioData(data) { return { id: new Uint8Array(data)[0], duration: 1 }; }
    createBufferSource() {
      return {
        playbackRate: {},
        connect(node) { this.gain = node.gain; return node; },
        start(at) { this.startAt = at; played.push(this); },
        stop(at = 0) { this.stopAt = at; }
      };
    }
    createGain() {
      return { connect() {}, gain: {
        setValueAtTime() {},
        linearRampToValueAtTime(value, at) { this.fade = [value, at]; },
        setTargetAtTime(value, at, smoothing) { this.target = { value, at, smoothing }; },
        cancelScheduledValues(at) { this.cancelAt = at; }
      } };
    }
  };
  t.after(() => { delete globalThis.AudioContext; delete globalThis.window; });
  const game = createGame([], { dogStart: [0, 0] });
  const url = n => 'data:audio/mpeg;base64,' + Buffer.from([n]).toString('base64');
  const barkAudio = await createBarkAudio(game, url(0), url(1), [url(2), url(3), url(4)]);
  const call = stage => game.events.emit('dog:bark', { dogId: 0, stage });
  for (let i = 0; i < 4; i++) {
    call(0);
    assert.equal(played[i].startAt, audio.currentTime);
    assert.equal(played[i].stopAt, undefined);
    assert.equal(played[i].playbackRate.value, 1);
    audio.currentTime += .31;
  }
  assert.deepEqual(played.map(source => source.buffer.id), [2, 3, 4, 2]);
  for (let i = 0; i < 12; i++) call(0);
  assert.equal(played.length, 5);
  assert.equal(played.at(-1).startAt, audio.currentTime);
  const bunchedTap = played.at(-1);
  call(3);
  call(0);
  assert.equal(bunchedTap.stopAt, audio.currentTime);
  assert.equal(played.length, 6);
  assert.equal(played.at(-1).buffer.id, 0);
  assert.equal(played.at(-1).stopAt, undefined);
  barkAudio.stop();
  assert.ok(played.every(source => source.stopAt === 0));

  const breathe = () => game.events.emit('dog:inhale', { dogId: 0, elapsed: .15 });
  breathe();
  const cancelled = played.at(-1);
  game.events.emit('dog:cancel-inhale', { dogId: 1 });
  assert.equal(cancelled.stopAt, undefined);
  game.events.emit('dog:cancel-inhale', { dogId: 0 });
  assert.equal(cancelled.buffer.id, 1);
  assert.equal(cancelled.gain.target.value, 0);
  assert.equal(cancelled.stopAt, audio.currentTime + .02);
  assert.equal(played.at(-1), cancelled);

  const firstStage = played.length;
  breathe();
  for (const stage of [1, 2, 3]) {
    call(stage);
    audio.currentTime += .4;
  }
  const [breath, ...stages] = played.slice(firstStage);
  assert.equal(breath.gain.target.value, 0);
  assert.equal(breath.stopAt, stages[0].startAt + .02);
  const voices = [played[0], ...stages];
  assert.deepEqual(stages.map(source => source.buffer.id), [2, 3, 0]);
  for (let i = 1; i < voices.length; i++) {
    assert.ok(voices[i].gain.value > voices[i - 1].gain.value && voices[i].gain.value <= 1);
    assert.ok(voices[i].playbackRate.value < voices[i - 1].playbackRate.value);
    assert.equal(voices[i].stopAt, undefined);
  }
  game.events.emit('dog:bark', { dogId: 1, pos: new Vector3(15, 0, 0), stage: 3 });
  assert.ok(played.at(-1).gain.value < stages[2].gain.value && played.at(-1).gain.value > 0);
  const beforeMute = played.length;
  game.params.barkSound = false;
  call(0);
  game.events.emit('dog:inhale', { dogId: 0, elapsed: .15 });
  assert.equal(played.length, beforeMute);
  game.params.barkSound = true;
  game.settings = { panel: { open: true } };
  call(0);
  assert.equal(played.length, beforeMute);
  game.events.emit('game:reset');
  assert.ok(played.every(source => source.stopAt === 0));
});
