import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createGame, installDocument, removeDocument } from './game-harness.js';
import { createBarkAudio } from '../src/entities/bark-audio.js';
import { createInput } from '../src/input/input.js';
import { createGamepadInput } from '../src/input/gamepad.js';
import { createTestDog } from '../test-fixtures/dog.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';

test.before(installDocument);
test.after(removeDocument);

function keyboard(t) {
  const game = createGame([], { dogStart: [0, 0] });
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

test('every keyboard tap counts, including several between frames, with no auto-repeat', t => {
  const { key, frame, heard, game } = keyboard(t);
  for (let i = 0; i < 6; i++) {
    key('keydown', 100 * i);
    key('keydown', 100 * i + 20, true);
    key('keyup', 100 * i + 40);
    if (i % 2) frame(100 * i + 60);
  }
  frame(700);
  assert.deepEqual(heard, [0, 0, 0, 0, 0, 0]);
  key('keydown', 800);
  frame(1150);
  assert.ok(game.dog.barkCharge > .25);
  key('keyup', 1200);
  key('keydown', 1210);
  frame(1230);
  assert.deepEqual(heard.slice(6), [1]);
  assert.ok(game.dog.barkCharge < .03);
  frame(2410);
  key('keyup', 2420);
  key('keydown', 2430);
  key('keyup', 2480);
  frame(2500);
  assert.deepEqual(heard.slice(7), [3, 0]);
});

test('a delayed key-up keeps the real tap duration', t => {
  const { key, frame, heard } = keyboard(t);
  key('keydown', 0);
  frame(50);
  key('keyup', 80, false, 1300);
  frame(1310);
  assert.deepEqual(heard, [0]);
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
    assert.equal(game.sheep.list.filter(s => s.state === 'flee').length, count);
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

test('short taps have distinct attacks and fades, release interrupts inhaling and full barks ring out', async t => {
  const played = [];
  globalThis.window = new EventTarget();
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 1;
    decodeAudioData() { return { duration: 1 }; }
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
        setTargetAtTime(value) { this.target = value; }
      } };
    }
  };
  t.after(() => { delete globalThis.AudioContext; delete globalThis.window; });
  const game = createGame([], { dogStart: [0, 0] });
  const url = 'data:audio/mpeg;base64,AA==';
  await createBarkAudio(game, url, url);
  const call = stage => game.events.emit('dog:bark', { dogId: 0, stage });
  call(0);
  call(0);
  assert.equal(played.length, 2);
  assert.ok(played[1].startAt > played[0].startAt);
  assert.deepEqual(played[0].gain.fade, [0, 1.08]);
  assert.equal(played[0].stopAt, 1.08);
  game.events.emit('dog:inhale', { dogId: 0, elapsed: .12 });
  call(1);
  assert.equal(played[2].gain.target, 0);
  assert.ok(played[2].stopAt < played[3].stopAt);
  call(2);
  call(3);
  const voices = [played[0], ...played.slice(3)];
  for (let i = 1; i < voices.length; i++) {
    assert.ok(voices[i].gain.value > voices[i - 1].gain.value && voices[i].gain.value <= 1);
    assert.ok(voices[i].playbackRate.value < voices[i - 1].playbackRate.value);
  }
  assert.equal(played[5].stopAt, undefined);
  game.events.emit('dog:bark', { dogId: 1, pos: new Vector3(15, 0, 0), stage: 3 });
  assert.ok(played[6].gain.value < played[5].gain.value && played[6].gain.value > 0);
  game.params.barkSound = false;
  call(0);
  game.events.emit('dog:inhale', { dogId: 0, elapsed: .12 });
  assert.equal(played.length, 7);
  game.params.barkSound = true;
  for (let i = 0; i < 5; i++) call(0);
  const taps = played.slice(-5);
  for (let i = 1; i < taps.length; i++) assert.ok(taps[i].startAt > taps[i - 1].startAt);
  game.events.emit('game:reset');
  assert.ok(played.every(source => source.stopAt === 0));
});
