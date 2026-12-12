import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createGame, installDocument, removeDocument } from './game-harness.js';
import { createBarkAudio } from '../src/entities/bark-audio.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';

test.before(installDocument);
test.after(removeDocument);

test('a tap between frames barks once and a new call respects the last beat cooldown', () => {
  const game = createGame([], { dogStart: [0, 0] });
  const heard = [];
  game.events.on('dog:bark', e => heard.push(e.stage));
  game.input.pressed = key => key === 'bark';
  game.dog.update(0.05);
  assert.deepEqual(heard, [0]);
  game.input.pressed = () => false;
  game.dog.update(0.05);
  assert.equal(game.dog.barkStage, -1);
  game.input.down = key => key === 'bark';
  for (let i = 0; i < 38; i++) game.dog.update(0.05);
  assert.deepEqual(heard, [0]);
  game.dog.update(0.05);
  assert.deepEqual(heard, [0, 0]);
});

test('pressing again between frames cannot continue a call or shorten its cooldown', () => {
  const game = createGame([], { dogStart: [0, 0] });
  const heard = [];
  game.events.on('dog:bark', e => heard.push(e.stage));
  game.input.down = key => key === 'bark';
  for (let i = 0; i < 14; i++) game.dog.update(0.04);
  assert.deepEqual(heard, [0, 1]);
  assert.equal(game.dog.barkCooldownRemaining, 2);
  for (let i = 0; i < 11; i++) game.dog.update(0.04);
  game.input.pressed = key => key === 'bark';
  game.dog.update(0.04);
  game.input.pressed = () => false;
  assert.equal(game.dog.barkStage, -1);
  assert.deepEqual(heard, [0, 1]);
  for (let i = 0; i < 38; i++) game.dog.update(0.04);
  assert.deepEqual(heard, [0, 1, 0]);
});

for (const fps of [20, 60]) {
  test(`at ${fps} fps a hold expands every half second and only newly reached sheep startle`, () => {
    // Advance the dog only, keeping each sheep at its original distance between beats.
    const sheep = [7, 10, 13, 16, 18, -4].map(x => ({ pos: [x, 0] }));
    const game = createGame(sheep, { dogStart: [0, 0] });
    captureWorldSpawn(game);
    game.sheep.list.at(-1).state = 'penned';
    game.input.down = key => key === 'bark';
    const beats = [];
    const startled = [];
    let frame = 0;
    game.events.on('sheep:startled', e => startled.push(e.id));
    game.events.on('dog:bark', e => beats.push([frame / fps, e.stage, startled.length]));
    for (; frame <= 2 * fps; frame++) game.dog.update(1 / fps);
    assert.deepEqual(beats, [[0, 0, 1], [0.5, 1, 2], [1, 2, 3], [1.5, 3, 4], [2, 3, 4]]);
    assert.deepEqual(startled, [0, 1, 2, 3]);
    game.input.down = () => false;
    for (let i = 0; i < fps; i++) game.dog.update(1 / fps);
    assert.equal(game.dog.barkStage, -1);
    assert.equal(beats.length, 5);
    assert.ok(Math.abs(game.dog.barkCooldownRemaining - 1) < 1e-6);
    resetWorld(game);
    assert.equal(game.dog.barkCooldownRemaining, 0);
    game.input.down = key => key === 'bark';
    game.dog.update(1 / fps);
    assert.equal(game.dog.barkStage, 0);
  });
}

test('party barks accumulate at close range, extend to new sheep and preserve a pending jump', () => {
  const game = createGame([{ pos: [3, 0], personality: 'timid' }, { pos: [12, 0] }]);
  game.party = {};
  const [near, far] = game.sheep.list;
  const bark = stage => game.events.emit('dog:bark', { pos: new Vector3(), dogId: 0, stage });
  bark(0);
  assert.equal(near.behavior.startle, 0.5);
  assert.equal(far.behavior.startle, 0);
  bark(1);
  assert.equal(near.state, 'alert');
  const source = near.behavior.bark;
  bark(2);
  assert.equal(near.behavior.bark, source);
  assert.ok(far.behavior.startle > 0);
  assert.ok(far.behavior.barkPush > 0);
});

test('each dog has a voice, with increasing volume, lower pitch, distance falloff and local mute', t => {
  const played = [];
  let pauses = 0;
  globalThis.Audio = class {
    play() {
      played.push({ voice: this, volume: this.volume, pitch: this.playbackRate });
      return Promise.resolve();
    }
    pause() { pauses++; }
  };
  t.after(() => { delete globalThis.Audio; });
  const game = createGame([], { dogStart: [0, 0] });
  game.dogs.push({ id: 1 });
  createBarkAudio(game, 'bark.mp3');
  for (let stage = 0; stage < 4; stage++) game.events.emit('dog:bark', { dogId: 0, stage });
  assert.equal(played.length, 4);
  for (let i = 1; i < 4; i++) {
    assert.equal(played[i].voice, played[0].voice);
    assert.ok(played[i].volume > played[i - 1].volume && played[i].volume <= 1);
    assert.ok(played[i].pitch < played[i - 1].pitch);
  }
  game.events.emit('dog:bark', { dogId: 1, pos: new Vector3(15, 0, 0), stage: 3 });
  assert.notEqual(played[4].voice, played[3].voice);
  assert.ok(played[4].volume < played[3].volume && played[4].volume > 0);
  game.params.barkSound = false;
  game.events.emit('dog:bark', { dogId: 0, stage: 1 });
  assert.equal(played.length, 5);
  game.events.emit('game:reset');
  assert.equal(pauses, 2);
});
