import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Vector3 } from 'three';
import { getLevel } from '../src/game/level-loader.js';
import { getFieldBounds } from '../src/world/field.js';
import { contact } from '../src/world/barrier-contact.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

const at = (x, z) => ({ pos: [x, z] });
const dogAt = (x, z) => ({ position: new Vector3(x, 0, z) });

test('opposing dogs leave pressure in place and small changes do not flip the sheep', async () => {
  const game = await createGame([at(0, 0)]);
  const [sheep] = game.sheep.list;
  const a = dogAt(-4, 0);
  const b = dogAt(4, 0);
  game.dogs = [a, b];
  for (let frame = 0; frame < 60; frame++) {
    b.position.x = 4 + 0.02 * Math.sin(frame);
    tick(game);
    assert.equal(sheep.state, 'yield');
    assert(sheep.behavior.stress > 0.2);
    assert(sheep.position.length() < 0.02);
  }

  b.position.x = 30;
  for (let frame = 0; frame < 12; frame++) tick(game);
  assert(sheep.velocity.x > 1);
  b.position.x = 4;
  a.position.x = -30;
  const previousHeading = Math.atan2(sheep.velocity.x, sheep.velocity.z);
  tick(game);
  const turn = Math.atan2(sheep.velocity.x, sheep.velocity.z) - previousHeading;
  assert(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= 12 * DT + 1e-6);
});

test('a bark from the farther dog makes the sheep flee away from the bark', async () => {
  const game = await createGame([at(0, 0)]);
  const [sheep] = game.sheep.list;
  const farther = dogAt(0, 9);
  game.dogs = [dogAt(0, -4), farther];
  game.events.emit('dog:bark', { pos: farther.position });
  farther.position.z = -9;
  for (let frame = 0; frame < 15; frame++) tick(game);
  assert.equal(sheep.state, 'flee');
  assert(sheep.position.z < -0.7);
});

test('a close dog makes a stationary sheep turn before it walks away', () => {
  const game = createGame([at(0, 0)], { dogStart: [0, 1.5] });
  const [sheep] = game.sheep.list;
  sheep.model.rotation.y = 0;

  tick(game);
  assert.equal(sheep.state, 'yield');
  assert(sheep.position.length() < 0.001, 'the sheep slid backwards before turning');
  assert(Math.abs(sheep.model.rotation.y) > 0 && Math.abs(sheep.model.rotation.y) < 0.1);

  for (let frame = 1; frame < 72; frame++) {
    const yaw = sheep.model.rotation.y;
    tick(game);
    assert(Math.abs(sheep.model.rotation.y - yaw) < 0.13, 'the body snapped to the new heading');
  }
  assert(sheep.position.z < -0.8, 'the sheep did not walk away after turning');
});

test('a moving sheep slows into a gradual turn when a close dog comes alongside', () => {
  const game = createGame([at(0, 0)]);
  const [sheep] = game.sheep.list;
  sheep.model.rotation.y = 0;
  sheep.velocity.z = 2;
  game.dog.position.set(-1.5, 0, 0);

  tick(game);
  const firstTurn = Math.atan2(sheep.velocity.x, sheep.velocity.z);
  assert(firstTurn > 0 && firstTurn < 0.1, 'the sheep changed course too sharply');
  assert(sheep.velocity.length() < 2, 'the sheep did not slow down to turn');

  for (let frame = 1; frame < 60; frame++) tick(game);
  assert(sheep.position.x > 0.8, 'the sheep did not move away after turning');
});

test('sheep accelerate and decelerate gradually under pressure near the gate', async () => {
  const game = await createGame([at(0, -6)], { pen: { pos: [0, 0, 0], width: 4.6, rotation: 0 } });
  const [sheep] = game.sheep.list;
  game.dog.position.set(0, 0, -9);
  tick(game);
  assert.equal(sheep.state, 'yield');
  assert(sheep.velocity.z > 0 && sheep.velocity.z <= 24 * DT + 1e-6);

  sheep.velocity.set(0, 0, 1);
  const z = sheep.position.z;
  game.dogs = [dogAt(0, z - 3), dogAt(0, z + 3)];
  tick(game);
  assert(sheep.velocity.z > 0 && sheep.velocity.z < 1);
});

test('opposing pressure keeps sheep torsos apart in the field and on the gate approach', async () => {
  for (const z of [0, -12]) {
    const pen = z ? { pos: [0, 0, 0], width: 5, rotation: 0 } : undefined;
    const game = await createGame([at(-1.4, z), at(1.4, z)], { pen });
    const [left, right] = game.sheep.list;
    left.model.rotation.y = Math.PI / 2;
    right.model.rotation.y = -Math.PI / 2;
    game.dogs = [dogAt(-6, z - 2), dogAt(6, z - 2)];
    let minDistance = Infinity;
    for (let i = 0; i < 120; i++) {
      tick(game);
      minDistance = Math.min(minDistance, left.position.distanceTo(right.position));
      const { gap } = contact(
        left.model.userData.contactBody, left.model.rotation.y,
        right.model.userData.contactBody, right.model.rotation.y,
        right.position.x - left.position.x, right.position.z - left.position.z
      );
      assert(gap > -1e-4);
    }
    assert(minDistance < 2.5, 'the test did not compress the sheep');
  }
});

function radius(list) {
  const center = new Vector3();
  for (const sheep of list) center.add(sheep.position);
  center.divideScalar(list.length);
  return Math.max(...list.map(sheep => sheep.position.distanceTo(center)));
}

test('a dog circling a spread-out flock reduces its radius', async () => {
  const game = await createGame([at(-3, -2), at(-3, 2), at(0, 3), at(2, -2), at(3, 2)]);
  const initial = radius(game.sheep.list);
  for (let frame = 0; frame < 600; frame++) {
    game.dog.position.set(8 * Math.cos(frame * DT), 0, 8 * Math.sin(frame * DT));
    tick(game);
  }
  assert(radius(game.sheep.list) < initial * 0.75);
});

test('an isolated sheep takes a reachable step toward the flock on its next grazing walk', async () => {
  const game = await createGame([at(-8, 0), at(0, -1), at(0, 1)]);
  const [sheep, ...flock] = game.sheep.list;
  sheep.behavior.timeLeft = 0;
  for (const neighbor of flock) neighbor.behavior.timeLeft = 10;
  for (let frame = 0; frame < 180; frame++) tick(game);
  assert(sheep.position.x > -7);
});

test('nearby calm sheep follow after a delay and a bark interrupts a pending follower', async () => {
  const game = await createGame([at(0, 0), at(0, 3), at(0, -3), at(0, 9)]);
  const [leader, follower, interrupted, distant] = game.sheep.list;
  leader.state = 'roam';
  leader.behavior.target = new Vector3(4, 0, 0);
  leader.behavior.walkSpeed = 1;
  leader.behavior.timeLeft = 0;
  for (const sheep of [follower, interrupted, distant]) sheep.behavior.timeLeft = 10;

  let started;
  let followed;
  for (let frame = 0; frame < 36; frame++) {
    tick(game);
    if (leader.startedWalking) started = frame;
    if (interrupted.behavior.follow) game.events.emit('dog:bark', { pos: new Vector3(0, 0, -13) });
    if (follower.state === 'roam') {
      followed = frame;
      break;
    }
  }
  const delay = (followed - started - 1) * DT;
  assert(delay >= 0.22 && delay <= 0.44 + DT);
  assert.equal(interrupted.state, 'flee');
  assert.equal(interrupted.behavior.follow, null);
  assert.equal(distant.state, 'graze');
});

test('a calm follower cannot cross an open rotated gate', async () => {
  const rotation = 37;
  const forward = new Vector3(Math.cos((90 - rotation) * Math.PI / 180), 0,
    Math.sin((90 - rotation) * Math.PI / 180));
  const game = await createGame(
    [at(forward.x * 2, forward.z * 2), at(-forward.x, -forward.z)],
    { pen: { pos: [0, 0, 0], width: 2, rotation } }
  );
  const [leader, follower] = game.sheep.list;
  leader.state = 'roam';
  leader.behavior.target = forward.clone().multiplyScalar(5);
  leader.behavior.walkSpeed = 1;
  leader.behavior.timeLeft = 0;
  follower.behavior.timeLeft = 10;
  let queued = false;
  for (let frame = 0; frame < 90; frame++) {
    tick(game);
    queued ||= follower.behavior.follow !== null;
  }
  assert(queued);
  assert(follower.position.dot(forward) < 0);
  assert.equal(game.flow.sheepInPen, 0);
});

test('the split fifty-sheep preset can be driven from its outer side', async () => {
  const level = getLevel('pasture-test-2');
  const game = await createGame(level.sheep, { pen: level.pen, useTerrain: true, fieldBounds: getFieldBounds(level) });
  const edge = game.sheep.list.reduce((a, b) => a.position.x < b.position.x ? a : b);
  const initialX = edge.position.x;
  for (let frame = 0; frame < 120; frame++) {
    const x = edge.position.x - 5;
    const z = edge.position.z;
    game.dog.position.set(x, game.terrain.getHeightAt(x, z), z);
    tick(game);
  }
  assert(edge.position.x > initialX + 2);
  assert.equal(game.sheep.list.length, 50);
  assert(game.sheep.neighbors.every(neighbors => neighbors.length === 7));
});
