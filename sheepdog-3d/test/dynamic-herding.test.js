import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { BARK_COOLDOWN, barkProfile } from '../src/entities/bark.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

test.before(installDocument);
test.after(removeDocument);

function solitary(gap = 3, sizeClass) {
  return createGame([{ pos: [0, 0], sizeClass }], { dogStart: [0, gap] });
}

test('a light cue guides a straggler and a full bark still allows steering from either flank', () => {
  for (const full of [false, true]) {
    for (const side of [-1, 1]) {
      const game = solitary();
      const sheep = game.sheep.list[0];
      const heard = [];
      game.events.on('dog:bark', e => heard.push(e.stage));
      if (full) game.events.emit('dog:bark', { dogId: 0, stage: 3, pos: game.dog.position });
      for (let frame = 1; frame <= 86; frame++) {
        game.input.down = key => !full && key === 'bark' && frame <= 4;
        game.input.move.x = frame < 60 ? side * Math.SQRT1_2 : 0;
        game.input.move.y = frame < 60 ? Math.SQRT1_2 : 1;
        tick(game);
        if (frame === 7) assert.ok(Math.abs(sheep.position.x) < .06 && sheep.position.z < 0);
      }
      assert.deepEqual(heard, [full ? 3 : 0]);
      assert.equal(sheep.state, full ? 'flee' : 'yield');
      assert.ok(side * sheep.position.x < -2, 'the sheep should respond to the new dog position');
      assert.ok(sheep.velocity.length() <= (full ? 7 : 5) + 1e-6);
    }
  }
});

test('nearby taps spaced by recovery still build up to one short flight without restarting it', () => {
  const game = solitary();
  const sheep = game.sheep.list[0];
  game.input.move.y = 1;
  let jumps = 0;
  game.events.on('sheep:startled', () => jumps++);
  const calls = [];
  game.events.on('dog:bark', ({ stage, pos }) => {
    calls.push({ distance: sheep.position.distanceTo(pos), range: barkProfile(stage).range });
  });
  function tap() {
    if (calls.length) for (let i = 0; i < Math.ceil(BARK_COOLDOWN / DT); i++) tick(game);
    game.input.down = key => key === 'bark';
    for (let i = 0; i < 4; i++) tick(game);
    game.input.down = () => false;
    tick(game);
    tick(game);
  }
  tap();
  const first = sheep.behavior.startle;
  assert.ok(first > 0 && sheep.behavior.barkPush > 0);
  tap();
  assert.ok(sheep.behavior.startle > first && jumps === 0);
  const second = sheep.behavior.startle;
  tap();
  assert.ok(sheep.behavior.startle > second && jumps === 0);
  tap();
  assert.equal(sheep.state, 'flee');
  const remaining = sheep.fleeTimer;
  assert.ok(remaining > .8 && remaining <= .9);
  tap();
  assert.ok(sheep.fleeTimer < remaining);
  assert.equal(calls.length, 5);
  assert.ok(calls.every(({ distance, range }) => distance <= range));
  assert.equal(jumps, 1);
});

test('isolated sheep adjust pace, arc under pursuit and resume grazing once the dog stops', () => {
  const close = solitary(), far = solitary(7.4), stopped = solitary();
  close.input.move.y = far.input.move.y = 1;
  for (let i = 0; i < 60; i++) {
    tick(close);
    tick(far);
  }
  const sheep = close.sheep.list[0];
  const speed = sheep.velocity.length();
  assert.ok(speed <= 5.00001 && speed > far.sheep.list[0].velocity.length() + .5);
  for (let i = 60; i < 150; i++) tick(close);
  assert.ok(Math.abs(sheep.position.x) > .3 && Math.abs(sheep.position.x) < 4);
  assert.ok(sheep.position.z < -10);
  for (let i = 0; i < 180; i++) tick(stopped);
  const resting = stopped.sheep.list[0];
  assert.equal(resting.state, 'recover');
  assert.ok(Math.abs(resting.behavior.glance) > .2);
  for (let i = 180; i < 600; i++) tick(stopped);
  assert.equal(resting.state, 'graze');
});

test('a dog crossing directly behind a recovering sheep does not flip its glance', () => {
  const game = solitary();
  const sheep = game.sheep.list[0];
  sheep.state = 'recover';
  sheep.behavior.lookBack = .24;
  sheep.model.rotation.y = 0;
  game.dog.position.set(.1, 0, -9);
  game.sheep.update(DT);
  const glance = sheep.behavior.glance;
  game.dog.position.x = -.1;
  game.sheep.update(DT);
  assert.ok(glance * sheep.behavior.glance > 0);
});

test('an opposing dog cannot reverse a party tap during the brief push', () => {
  const game = createGame([{ pos: [0, 0] }]);
  game.party = { pressure() {} };
  game.dog.position.set(0, 0, -3.5);
  game.dogs.push({ id: 1, position: new Vector3(0, 0, 2) });
  game.events.emit('dog:bark', { stage: 0, dogId: 0, pos: game.dog.position });
  const sheep = game.sheep.list[0];
  for (let i = 0; i < 20; i++) {
    game.sheep.update(DT);
    assert.ok(sheep.behavior.barkPush > 0 && sheep.velocity.z > 0);
  }
});

test('lambs pick an adult over a closer lamb and smaller bodies accelerate quicker', () => {
  const game = createGame([
    { sizeClass: 'lamb', pos: [0, 0] },
    { sizeClass: 'lamb', pos: [-6, 0] },
    { sizeClass: 'large', pos: [11, 0] }
  ]);
  const lamb = game.sheep.list[0];
  lamb.behavior.timeLeft = 0;
  game.sheep.update(DT);
  assert.ok(lamb.behavior.target.x > 0);
  const speeds = ['large', 'medium', 'small', 'lamb'].map(sizeClass => {
    const chase = solitary(3, sizeClass);
    tick(chase);
    return chase.sheep.list[0].velocity.length();
  });
  assert.ok(speeds.every((speed, i) => !i || speed > speeds[i - 1]));
});
