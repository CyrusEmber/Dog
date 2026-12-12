import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Vector3 } from 'three';
import { clearObstacleSpawns } from '../src/entities/animal-contact.js';
import { BARK_MAX_STAGE } from '../src/entities/bark.js';
import { getLevel } from '../src/game/level-loader.js';
import { getFieldBounds } from '../src/world/field.js';
import { createProps } from '../src/world/props.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

function hasContact(sheep) {
  return sheep.contactStep.lengthSq() + sheep.contactVelocity.lengthSq() > 1e-8;
}

function observeLine(reverse) {
  const sheepSpawns = [0, -3, -6, -9].map(z => ({ pos: [0, z], sizeClass: 'medium' }));
  const game = createGame([...sheepSpawns, { pos: [20, -12] }], { dogStart: [0, 6.8] });
  const [tail, neighbor, , , distant] = game.sheep.list;
  const start = neighbor.position.clone();
  const distantStart = distant.position.clone();
  for (const sheep of game.sheep.list) sheep.behavior.timeLeft = 100;
  if (reverse) game.sheep.list.reverse();

  // Keep the dog still so it cannot make the neighbor vigilant by approaching.
  let firstWatch, firstStep;
  let closestDog = Infinity;
  for (let frame = 0; frame < 75 && firstStep === undefined; frame++) {
    tick(game, DT, () => {
      closestDog = Math.min(closestDog, neighbor.position.distanceTo(game.dog.position));
    });
    assert.ok(!game.sheep.list.some(hasContact), 'sheep touched before the neighbor stepped');
    assert.equal(neighbor.behavior.bark, null);
    if (firstWatch === undefined && neighbor.behavior.vigilance > .1) firstWatch = frame;
    if (start.z - neighbor.position.z > .025) firstStep = frame;
  }
  assert.equal(tail.state, 'yield');
  assert.ok(closestDog > 8, 'the neighbor entered direct dog pressure');
  assert.ok(firstWatch !== undefined && firstStep > firstWatch, 'the neighbor did not look up and then step forward');

  game.dog.position.set(0, game.dog.position.y, 30);
  let restingFrames = 0, longestRest = 0, flockCalmed = false;
  for (let frame = 0; frame < 160; frame++) {
    tick(game);
    restingFrames = neighbor.velocity.length() < .08 && neighbor.behavior.vigilance < .1 ? restingFrames + 1 : 0;
    longestRest = Math.max(longestRest, restingFrames);
    const vigilant = game.sheep.list.some(sheep => sheep.behavior.vigilance >= .1);
    if (frame >= 30 && !vigilant) flockCalmed = true;
    assert.ok(!flockCalmed || !vigilant, 'alarm returned after the flock calmed down');
    assert.ok((distant.behavior.vigilance ?? 0) < .1, 'the distant sheep became vigilant');
  }
  assert.ok(longestRest >= 12, 'the neighbor kept yielding after the dog withdrew');
  assert.ok(distant.position.distanceTo(distantStart) < .01, 'the distant sheep walked');
  assert.ok(flockCalmed, 'the flock kept relaying alarm');
  const positions = game.sheep.list.slice().sort((a, b) => a.id - b.id)
    .map(sheep => sheep.position.toArray());
  return { firstWatch, firstStep, longestRest, positions };
}

test('dog pressure makes a nearby sheep look up and step before contact, then fades', () => {
  assert.deepEqual(observeLine(true), observeLine(false));
});

function startPastureC() {
  const level = getLevel('pasture-c');
  const game = createGame(level.sheep, {
    seed: 123, useTerrain: true, fieldBounds: getFieldBounds(level), level, dogStart: level.dogStart
  });
  game.props = createProps(game, level);
  clearObstacleSpawns(game);
  return game;
}

test('the opening full bark in pasture C prompts active movement outside direct bark range', () => {
  const bark = startPastureC();
  const quiet = startPastureC();
  const front = bark.sheep.list.slice(3, 5);
  const startled = [];
  const contacts = new Set();
  let fullBarks = 0;
  const reacted = new Set();
  bark.events.on('dog:bark', ({ stage }) => { if (stage === BARK_MAX_STAGE) fullBarks++; });
  bark.events.on('sheep:startled', ({ id }) => startled.push(id));
  bark.input.down = action => action === 'bark';

  for (let frame = 0; frame < 150; frame++) {
    tick(bark);
    tick(quiet);
    for (const sheep of front) {
      if (hasContact(sheep)) contacts.add(sheep.id);
      const baseline = quiet.sheep.list[sheep.id];
      if (fullBarks === 1 && !contacts.has(sheep.id) && sheep.behavior.vigilance > .1 &&
          sheep.velocity.lengthSq() > .01 && sheep.position.distanceTo(baseline.position) > .035) reacted.add(sheep.id);
    }
  }

  assert.equal(fullBarks, 1);
  assert.deepEqual(startled, [0, 1, 2]);
  assert.equal(reacted.size, 2, 'both sheep outside bark range should respond before contact');
});

test('the front group springs away in stages, closes ranks, then spreads to graze', () => {
  const game = startPastureC();
  const flock = game.sheep.list.slice(0, 5);
  const radius = () => {
    const center = new Vector3();
    for (const s of flock) center.add(s.position);
    center.divideScalar(flock.length);
    return flock.reduce((sum, s) => sum + s.position.distanceTo(center), 0) / flock.length;
  };
  const initial = radius();
  const jumps = new Map();
  game.input.down = key => key === 'bark';
  for (let i = 0; i < 180; i++) {
    tick(game);
    for (const s of flock) if (s.barkJump > 0 && !jumps.has(s.id)) jumps.set(s.id, i);
  }
  assert.equal(jumps.size, 3);
  assert.ok(new Set(jumps.values()).size > 1, 'the flock hopped in lockstep');
  const packed = radius();
  assert.ok(packed < initial * .75);
  game.input.down = () => false;
  for (let i = 180; i < 480; i++) tick(game);
  assert.ok(radius() > packed * 1.25);
  assert.ok(flock.every(s => s.behavior.stress === 0 && !s.behavior.response));
  assert.ok(flock.some(s => s.state === 'graze'));
});

test('an alarm does not pull sheep through a rail or recruit a different team', () => {
  for (const obstacle of ['other team', 'rail', 'rail after noticing']) {
    const team = obstacle === 'other team' ? 'blue' : 'red';
    const game = createGame([{ pos: [-2, 0], team: 'red' }, { pos: [2, 0], team }],
      { dogStart: [-2, 7.1] });
    const [tail, far] = game.sheep.list;
    far.behavior.timeLeft = 5;
    if (obstacle === 'rail after noticing') {
      for (let i = 0; i < 30 && !far.behavior.response; i++) tick(game);
      assert.ok(far.behavior.response?.delay > 0, 'expected a pending step before the path closed');
    }
    if (team === 'red') game.props = { colliders: [{ x1: 0, z1: -10, x2: 0, z2: 10, thickness: .2, height: 1.24 }] };
    for (let i = 0; i < 36; i++) {
      tick(game);
      assert.equal(far.behavior.response, null);
      if (obstacle !== 'rail after noticing') assert.equal(far.behavior.vigilance, 0);
      assert.equal(far.velocity.length(), 0);
    }
    assert.equal(far.behavior.vigilance, 0);
    assert.ok(tail.position.z < -.3);
  }
});

test('a sheep remembers a recent scare, then settles when the dog stops', () => {
  for (const startled of [false, true]) {
    const game = createGame([{ pos: [0, 0] }]);
    const [s] = game.sheep.list;
    s.behavior.timeLeft = 20;
    if (startled) game.events.emit('dog:bark', { stage: 3, dogId: 0, pos: new Vector3(0, 0, 3) });
    for (let i = 0; i < 145; i++) tick(game);
    assert.equal(s.behavior.vigilance, 0);
    game.dog.position.copy(s.position);
    game.dog.position.z += 10.6;
    game.dog.velocity = new Vector3(0, 0, -2);
    tick(game);
    assert.equal(s.behavior.vigilance > .1, startled);
    game.dog.velocity.set(0, 0, 0);
    for (let i = 0; i < 270; i++) tick(game);
    assert.equal(s.behavior.vigilance, 0);
    assert.equal(s.behavior.stress, 0);
  }
});

test('a sheep facing a dog three metres away turns its shoulders before running', () => {
  const forward = createGame([{ pos: [0, 0] }], { dogStart: [0, 3] });
  const facing = createGame([{ pos: [0, 0] }], { dogStart: [0, 3] });
  const away = forward.sheep.list[0], turn = facing.sheep.list[0];
  away.model.rotation.y = Math.PI;
  turn.model.rotation.y = 0;
  for (let i = 0; i < 12; i++) {
    tick(forward);
    tick(facing);
  }
  assert.ok(Math.abs(turn.model.rotation.y) > Math.PI / 2);
  assert.ok(turn.position.length() < away.position.length() * .5);
  for (let i = 0; i < 30; i++) tick(facing);
  assert.ok(turn.position.z < -1);
});
