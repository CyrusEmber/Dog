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

test('short taps have distinct attacks and fades, release interrupts inhaling and full barks ring out', async t => {
  const played = [];
  let audio;
  globalThis.window = new EventTarget();
  globalThis.AudioContext = class {
    state = 'running';
    currentTime = 1;
    constructor() { audio = this; }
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
        setTargetAtTime(value, at, smoothing) { this.target = { value, at, smoothing }; },
        cancelScheduledValues(at) { this.cancelAt = at; }
      } };
    }
  };
  t.after(() => { delete globalThis.AudioContext; delete globalThis.window; });
  const game = createGame([], { dogStart: [0, 0] });
  const url = 'data:audio/mpeg;base64,AA==';
  const barkAudio = await createBarkAudio(game, url, url);
  const call = stage => game.events.emit('dog:bark', { dogId: 0, stage });
  for (let i = 0; i < 5; i++) {
    call(0);
    assert.equal(played[i].startAt, audio.currentTime);
    assert.equal(played[i].gain.target.value, 0);
    assert.ok(played[i].gain.target.at < played[i].stopAt);
    audio.currentTime += .13;
  }
  const naturalTaps = [...played];
  assert.equal(new Set(naturalTaps.map(source => source.playbackRate.value)).size, 5);
  assert.equal(new Set(naturalTaps.map(source => source.gain.value)).size, 5);
  assert.equal(new Set(naturalTaps.map(source => (source.stopAt - source.startAt).toFixed(3))).size, 5);

  audio.currentTime = 2;
  let cues = 0;
  game.events.on('dog:bark', () => cues++);
  for (let i = 0; i < 12; i++) call(0);
  const denseTaps = played.slice(5);
  assert.equal(cues, 12);
  assert.equal(denseTaps.length, 4);
  assert.equal(denseTaps[0].startAt, audio.currentTime);
  assert.equal(denseTaps[0].playbackRate.value, naturalTaps[0].playbackRate.value);
  assert.ok(denseTaps.at(-1).startAt <= audio.currentTime + .21);
  for (let i = 1; i < denseTaps.length; i++) {
    const previous = denseTaps[i - 1];
    assert.ok(denseTaps[i].startAt - previous.startAt >= .065 - 1e-8);
    assert.ok(previous.stopAt <= denseTaps[i].startAt + .006);
    assert.ok(previous.gain.cancelAt < denseTaps[i].startAt);
  }
  barkAudio.stop();
  assert.ok(played.every(source => source.stopAt === 0));

  const firstStage = played.length;
  game.events.emit('dog:inhale', { dogId: 0, elapsed: .15 });
  call(1);
  call(2);
  call(3);
  const [breath, ...stages] = played.slice(firstStage);
  assert.equal(stages[0].startAt, audio.currentTime);
  assert.equal(breath.gain.target.value, 0);
  assert.ok(breath.stopAt < stages[0].stopAt);
  const voices = [naturalTaps[0], ...stages];
  for (let i = 1; i < voices.length; i++) {
    assert.ok(voices[i].gain.value > voices[i - 1].gain.value && voices[i].gain.value <= 1);
    assert.ok(voices[i].playbackRate.value < voices[i - 1].playbackRate.value);
  }
  assert.equal(stages[2].stopAt, undefined);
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
