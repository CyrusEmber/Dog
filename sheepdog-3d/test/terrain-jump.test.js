import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createChallengeLayout } from '../src/game/challenge-layout.js';
import { getLevel } from '../src/game/level-loader.js';
import { getFieldBounds } from '../src/world/field.js';
import { createLevelRandom } from '../src/world/level-random.js';
import { createProps } from '../src/world/props.js';
import { createTerrainHeights } from '../src/world/terrain-heights.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

function trialGame(level, spawnList = [], dogStart = level.dogStart) {
  const fieldBounds = getFieldBounds(level);
  const { terrain } = createLevelRandom(level.seed, level.sheep.length);
  const { getHeightAt } = createTerrainHeights(terrain, fieldBounds);
  const game = createGame(spawnList, { level, fieldBounds, dogStart, getHeightAt, seed: level.seed });
  game.props = createProps(game, level);
  return game;
}

function crossingRoute(level, game, group, side) {
  const members = level.props.filter(prop => prop.group === group);
  assert(members.length >= 3, 'the central rock needs flanking companions');
  const [center, left, right] = members;
  const [cx, cz] = center.pos;
  const dx = right.pos[0] - left.pos[0];
  const dz = right.pos[1] - left.pos[1];
  const length = Math.hypot(dx, dz);
  const nx = -side * dz / length;
  const nz = side * dx / length;
  const along = (x, z) => (x - cx) * nx + (z - cz) * nz;
  const lateral = (x, z) => (x - cx) * nz - (z - cz) * nx;
  const at = distance => [cx + nx * distance, cz + nz * distance];
  const colliders = members.map(prop => game.props.colliders[level.props.indexOf(prop)]);
  const extents = colliders.flatMap(collider => collider.footprint.map(point => along(...point)));
  return { nx, nz, along, lateral, at, near: Math.min(...extents), far: Math.max(...extents),
    centralRock: colliders[0] };
}

function driveDog(game, route, { sprint, jumpAt = -1, runUp = 2.5 }) {
  const { dog, input, terrain } = game;
  const [x, z] = route.at(route.near - runUp);
  const position = dog.position.clone().set(x, terrain.getHeightAt(x, z) + 0.7, z);
  dog.reset(position, Math.atan2(route.nx, route.nz));
  input.move.x = route.nx;
  input.move.y = -route.nz;
  input.sprint = sprint;
  let crossing = null;
  let centralRockFrames = 0;
  for (let frame = 0; frame < 100; frame++) {
    input.pressed = action => action === 'jump' && frame === jumpAt;
    dog.update(DT);
    const { x, z } = dog.position;
    const surface = route.centralRock.surfaceAt(x, z);
    if (surface != null) {
      centralRockFrames++;
      assert(dog.feetY >= surface - 0.015,
        `the dog penetrated the rock surface at frame ${frame}: ${dog.feetY} < ${surface} (position ${x}, ${z}, run-up ${runUp}, jump frame ${jumpAt})`);
    }
    if (!crossing && route.along(x, z) > route.far + 0.2) {
      crossing = { frame, lateral: Math.abs(route.lateral(x, z)) };
    }
  }
  return { crossing, centralRockFrames, progress: route.along(dog.position.x, dog.position.z), landed: dog.onGround };
}

const meadow = () => createChallengeLayout('party-meadow', getLevel('party-meadow'), 8, 'b');

test('the generated shortcut ridge stops a dog on foot but a sprint jump clears its central stone', () => {
  const level = meadow();
  const game = trialGame(level);
  for (const side of [-1, 1]) {
    const route = crossingRoute(level, game, 'shortcut', side);
    for (const sprint of [false, true]) {
      const walking = driveDog(game, route, { sprint });
      assert.equal(walking.crossing, null, 'ground movement must stay on the near side');
      assert.equal(walking.centralRockFrames, 0);
    }
    for (const jumpAt of [8, 12, 16]) {
      const jumping = driveDog(game, route, { sprint: true, jumpAt });
      assert(jumping.crossing && jumping.crossing.frame < 60 && jumping.crossing.lateral < 0.3,
        'a timed run-up and jump should cross the actual ridge directly');
      assert(jumping.centralRockFrames > 0, 'the jump must travel over the central stone');
      assert(jumping.progress > route.far + 3 && jumping.landed);
    }
  }
});

test('a single jump cannot shortcut the centre of the generated tall ridge', () => {
  const level = meadow();
  const game = trialGame(level);
  for (const side of [-1, 1]) {
    const route = crossingRoute(level, game, 'split', side);
    for (const runUp of [2, 2.5, 3]) {
      for (const jumpAt of [8, 12, 16]) {
        const jumping = driveDog(game, route, { sprint: true, jumpAt, runUp });
        assert(!jumping.crossing || (jumping.crossing.lateral > 1 && jumping.centralRockFrames === 0),
          `the tall rock must block a direct jump or force movement around it (side=${side}, run-up=${runUp}, jump frame=${jumpAt})`);
        if (!jumping.crossing) {
          game.input.move.x = -route.nx;
          game.input.move.y = route.nz;
          game.input.pressed = () => false;
          for (let frame = 0; frame < 60; frame++) game.dog.update(DT);
          const { x, z } = game.dog.position;
          assert(route.along(x, z) < jumping.progress - 2, 'the blocked dog could not retreat from the tall rock');
        }
      }
    }
  }
});

test('a sheep under dog pressure must go around the generated shortcut ridge', () => {
  const level = meadow();
  const reference = trialGame(level);
  for (const side of [-1, 1]) {
    const route = crossingRoute(level, reference, 'shortcut', side);
    const pos = route.at(route.near - 1.5);
    const dogStart = route.at(route.near - 4.5);
    const game = trialGame(level, [{ ...level.sheep[0], pos }], dogStart);
    const [sheep] = game.sheep.list;
    sheep.model.rotation.y = Math.atan2(route.nx, route.nz);
    let crossing = null;
    for (let frame = 0; frame < 420; frame++) {
      tick(game);
      const { x, z } = sheep.position;
      assert(game.props.colliders.every(collider => collider.surfaceAt(x, z) == null),
        'the sheep entered a stone footprint');
      if (!crossing && route.along(x, z) > route.far + 0.2) crossing = Math.abs(route.lateral(x, z));
    }
    assert(crossing !== null && crossing > 2, 'the sheep must detour around the rocks before crossing');
  }
});
