import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { clearObstacleSpawns } from '../src/entities/animal-contact.js';
import { createChallengeLayout } from '../src/game/challenge-layout.js';
import { getLevel } from '../src/game/level-loader.js';
import { createPartyRound } from '../src/game/party.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';
import { barrierAllows, bodyReach, groundBarrierFilter } from '../src/world/barrier-contact.js';
import { createProps } from '../src/world/props.js';
import { createGame, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

function startMeadow(level) {
  const game = createGame(level.sheep, { level, dogStart: level.dogStart, seed: level.seed, useTerrain: true });
  game.props = createProps(game, level);
  game.party = createPartyRound(game, level);
  clearObstacleSpawns(game);
  captureWorldSpawn(game);
  return game;
}

function startLastSheep(id, side) {
  const game = startMeadow(getLevel('party-meadow'));
  const dogHeight = game.dog.position.y - game.terrain.getHeightAt(game.dog.position.x, game.dog.position.z);
  function place(animal, x, z, offset = 0) {
    animal.position.set(x, game.terrain.getHeightAt(x, z) + offset, z);
    animal.prevPosition?.copy(animal.position);
  }
  let slot = 0;
  for (const sheep of game.sheep.list) {
    if (sheep.id === id) {
      place(sheep, ...game.pen.layout.toWorld(-side * 4.95, -3.4));
      sheep.model.rotation.y = game.pen.layout.yaw;
    } else {
      place(sheep, ...game.pen.layout.parking(slot++));
      sheep.state = 'penned';
      game.events.emit('sheep:penned', { id: sheep.id });
    }
  }
  place(game.dog, ...game.pen.layout.toWorld(-side * 5, -7), dogHeight);
  return game;
}

// Check the swept center independently of AI or collision implementation.
function crossesRail(from, to, rail) {
  const dx = rail.x2 - rail.x1;
  const dz = rail.z2 - rail.z1;
  const side = (x, z) => dx * (z - rail.z1) - dz * (x - rail.x1);
  const a = side(from.x, from.z);
  const b = side(to.x, to.z);
  if (a * b >= 0) return false;
  const t = a / (a - b);
  const x = from.x + t * (to.x - from.x);
  const z = from.z + t * (to.z - from.z);
  const projection = ((x - rail.x1) * dx + (z - rail.z1) * dz) / (dx * dx + dz * dz);
  return projection > 0 && projection < 1;
}

for (const { name, id, side, dt, bark } of [
  { name: 'large sheep at right wing', id: 1, side: 1, dt: 1 / 60 },
  { name: 'large sheep at left wing', id: 1, side: -1, dt: 1 / 60 },
  { name: 'medium sheep at right wing', id: 0, side: 1, dt: 1 / 30 },
  { name: 'lamb at left wing with a bark', id: 3, side: -1, dt: 1 / 30, bark: true }
]) {
  test(`last ${name} escapes and enters through the meadow gate`, () => {
    const game = startLastSheep(id, side);
    const sheep = game.sheep.list[id];
    const initial = sheep.position.clone();
    let gateCrossed = false;
    let elapsed = 0;
    game.input.down = action => action === 'bark' && bark && elapsed >= 1 && elapsed < 1.25;
    while (elapsed < 12 && game.flow.state === 'playing') {
      const previous = sheep.position.clone();
      tick(game, dt);
      assert.ok(game.pen.layout.segments.every(rail => !crossesRail(previous, sheep.position, rail)),
        `sheep crossed a rail at ${elapsed.toFixed(2)} seconds`);
      const { x, z } = sheep.position;
      assert.ok(barrierAllows(game.pen.barriers, x, z, x, z,
        sheep.model.userData.contactBody, sheep.model.rotation.y),
        `sheep body overlapped a rail at ${elapsed.toFixed(2)} seconds`);
      gateCrossed ||= game.pen.hasCrossed(sheep.position, previous);
      elapsed += dt;
    }
    assert.ok(sheep.position.distanceTo(initial) > 1.5, `sheep stuck at ${sheep.position.toArray()}`);
    assert.ok(gateCrossed, `sheep never entered through the gate (ended at ${sheep.position.toArray()})`);
    assert.equal(game.flow.sheepInPen, 15);
    assert.equal(game.flow.state, 'victory');
  });
}

test('a sheep driven straight into the field wall steps sideways under steady pressure', () => {
  const game = createGame([{ pos: [44, 10], sizeClass: 'large' }], {
    pen: { pos: [0, 0, -10], width: 4.6, rotation: 180 }, dogStart: [41, 10]
  });
  const sheep = game.sheep.list[0];
  const wall = game.pen.barriers.find(rail => rail.kind === 'stone' && rail.x1 === rail.x2 && rail.x1 > 0);
  const footprint = sheep.model.userData.contactBody;
  const wallFace = wall.x1 - wall.thickness / 2;
  const startX = wallFace - footprint.front - .025;
  sheep.position.set(startX, 0, 10);
  sheep.prevPosition.copy(sheep.position);
  sheep.model.rotation.y = Math.PI / 2;
  game.dog.position.x = startX - 3;
  for (let frame = 0; frame < 120; frame++) {
    tick(game);
    const reach = bodyReach(footprint, Math.PI / 2 - sheep.model.rotation.y);
    assert.ok(sheep.position.x + reach <= wallFace + .002,
      `the sheep body went through the wall: frame ${frame}, overlap ${sheep.position.x + reach - wallFace}`);
    if (frame === 59) assert.ok(Math.abs(sheep.position.z - 10) > .5,
      `sheep did not sidestep within the first second: ${sheep.position.toArray()}`);
  }
  assert.ok(Math.abs(sheep.position.z - 10) > 1.5,
    `sheep failed to sidestep the wall: ${sheep.position.toArray()}`);
});

test('a sheep turns clear of the sloping side of a rock when its first pivot stalls', () => {
  const level = getLevel('party-meadow');
  // At this face the tangent is clear but rotating the torso hits the rock.
  const angle = 255 * Math.PI / 180;
  const fromRock = d => [16 + Math.sin(angle) * d, 5 + Math.cos(angle) * d];
  level.props = [{ type: 'rock-large', pos: [16, 5], size: .85, yaw: -.6 }];
  level.sheep = [{ ...level.sheep[0], pos: fromRock(2.505) }];
  level.dogStart = fromRock(5.505);
  const game = startMeadow(level);
  const sheep = game.sheep.list[0];
  sheep.model.rotation.y = angle + 1.5 * Math.PI;
  const { contactBody, footprint } = sheep.model.userData;
  const vertical = groundBarrierFilter(game.terrain, footprint.height);
  // Allow 2 mm of rounding where consecutive height slices meet.
  const body = { side: contactBody.side - .002, front: contactBody.front - .002, back: contactBody.back - .002 };
  for (let i = 0; i < 180; i++) {
    tick(game);
    const { x, z } = sheep.position;
    const yaw = sheep.model.rotation.y;
    assert.ok(barrierAllows(game.props.colliders, x, z, x, z, body, yaw, yaw, vertical));
  }
  assert.ok(sheep.position.x > 17, 'sheep did not get around the rock');
});

function driveMeadow(game, route, step = () => tick(game, 1 / 30)) {
  const { input, dog, flow } = game;
  for (const [x, z, sprint = false] of route) {
    for (let i = 0; i < 150 && flow.state === 'playing'; i++) {
      const dx = x - dog.position.x, dz = z - dog.position.z;
      const distance = Math.hypot(dx, dz);
      if (distance < .35) break;
      input.move.x = dx / distance;
      input.move.y = -dz / distance;
      input.sprint = sprint && distance > 1.8;
      step();
    }
  }
  input.move.x = input.move.y = 0;
  input.sprint = false;
  for (let i = 0; i < 240 && flow.state === 'playing'; i++) step();
}

test('the old open-field flank is obstructed by the strategy layout with identical dog input', () => {
  const level = createChallengeLayout('party-meadow', getLevel('party-meadow'), 8);
  const open = startMeadow({ ...level, props: [] });
  const rocky = startMeadow(level);
  let deviation = 0;
  driveMeadow(open, [[18, 7, true], [3, 7], [1, -3]], () => {
    Object.assign(rocky.input.move, open.input.move);
    rocky.input.sprint = open.input.sprint;
    tick(open, 1 / 30);
    tick(rocky, 1 / 30);
    const a = open.dog.position, b = rocky.dog.position;
    deviation = Math.max(deviation, Math.hypot(a.x - b.x, a.z - b.z));
  });
  assert.equal(open.flow.state, 'victory');
  assert.ok(deviation > 4, 'the dog should have to change its route by several metres');
  assert.ok(rocky.flow.sheepInPen < 15, 'the old inputs should leave sheep to collect');
});

test('a playable meadow with rock clusters can be completed and retried on the same layout', () => {
  const level = createChallengeLayout('party-meadow', getLevel('party-meadow'), 8);
  const game = startMeadow(level);
  const { flow } = game;
  const positions = () => game.sheep.list.map(({ position }) => [position.x, position.z]);
  const rocks = () => game.props.colliders.map(({ x, z }) => [x, z]);
  assert.deepEqual(positions(), level.sheep.map(entry => entry.pos));
  const originalRocks = rocks();
  assert.ok(originalRocks.length);
  // Go around the rear of the crag, settle the main flock, then sweep
  // back from the far side to collect the sheep that took the outside line.
  driveMeadow(game, [[19, 14, true], [17, 3, true], [10, 5], [5, 4], [1, -3]]);
  driveMeadow(game, [[6, 4, true], [21, 4, true], [21, -8, true], [16, -8], [10, -7], [5, -5], [0, -3]]);
  // The angled mouth sends the left flank wide. Circle behind that group
  // before pressing from the west and collecting the last straggler.
  driveMeadow(game, [[-15, -5, true], [-17, 7, true], [-16, 15, true], [-12, 18], [-5, 16], [-3, 12],
    [-3, 7], [-1, 2], [0, -3]]);
  driveMeadow(game, [[0, 14, true], [-16, 14, true], [-15, 6, true], [-12, 5], [-9, 5], [-6, 4], [-3, 1], [0, -3]]);
  driveMeadow(game, [[7, 3, true], [7, 15, true], [-3, 15, true], [-3, 11], [-3, 7], [-2, 3], [0, -3]]);
  assert.equal(flow.state, 'victory');
  assert.equal(flow.sheepInPen, 15);
  resetWorld(game);
  assert.equal(flow.sheepInPen, 0);
  assert.equal(flow.timeLeft, 180);
  assert.deepEqual(positions(), level.sheep.map(entry => entry.pos));
  assert.deepEqual(rocks(), originalRocks);
});
