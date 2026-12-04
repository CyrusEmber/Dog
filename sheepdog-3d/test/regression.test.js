import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Box3, Color, Raycaster, Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createRandom } from '../src/core/random.js';
import { createTestDog, getDogLimbs } from '../test-fixtures/dog.js';
import { clearObstacleSpawns, overlapsSheepBody } from '../src/entities/animal-contact.js';
import { initSheepBarkListener } from '../src/entities/sheep-ai.js';
import { createSheepModel, HOOF_HEIGHT } from '../src/entities/sheep-model.js';
import { createSheepManager } from '../src/entities/sheep.js';
import { createGameFlow } from '../src/game/flow.js';
import { getLevel, parseLevel } from '../src/game/level-loader.js';
import { runTests } from '../src/test/deterministic.js';
import { barrierAllows, bodyReach, contact } from '../src/world/barrier-contact.js';
import { FIELD_BOUNDS } from '../src/world/field.js';
import { createGrazingMap } from '../src/world/meadow.js';
import { createMeadowCover } from '../src/world/meadow-cover.js';
import { createPen } from '../src/world/pen.js';
import { createProps } from '../src/world/props.js';
import { createPropPreset } from '../src/world/prop-layout.js';
import { createTerrain } from '../src/world/terrain.js';
import { createPenLayout, createStoneWallLayout, keepSpawnInsideStoneWall } from '../src/world/enclosure-layout.js';

const DT = 1 / 60;
const speed = sheep => Math.hypot(sheep.velocity.x, sheep.velocity.z);

// World-space targets from the neutral standing design, before adding the visible wool shells.
const SHEEP_SIZE = [1.498263, 1.410500, 2.335000];
const HEAD_SIZE = [1.053809, 0.679304, 0.708462];
const HOOF_SIZE = [0.130200, 0.068200, 0.142600];

before(() => {
  // The wool material uses a Canvas 2D texture. No GPU is needed for the real game modules below.
  globalThis.document = {
    createElement(tagName) {
      assert.equal(tagName, 'canvas');
      return {
        getContext(type) {
          assert.equal(type, '2d');
          return {
            createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
            putImageData() {}
          };
        }
      };
    }
  };
});

after(() => {
  delete globalThis.document;
});

function createGame(spawnList, { pen, dogStart, seed = 12345, getHeightAt = () => 0, useTerrain = false } = {}) {
  const context = {
    scene: new Scene(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    params: {},
    rng: createRandom(seed),
    events: createEventBus(),
    dog: { position: new Vector3(-30, 0, -30) },
    terrain: {
      bounds: FIELD_BOUNDS,
      getHeightAt,
      cover: createMeadowCover(FIELD_BOUNDS),
      grazing: createGrazingMap(FIELD_BOUNDS)
    }
  };
  if (useTerrain) context.terrain = createTerrain(context);
  if (dogStart) {
    context.input = { move: { x: 0, y: 0 }, sprint: false, down: () => false, pressed: () => false };
    context.dog = createTestDog(context);
    const [x, z] = dogStart;
    context.dog.position.set(x, context.terrain.getHeightAt(x, z) + context.dog.position.y, z);
  }
  context.sheep = createSheepManager(context, spawnList);
  initSheepBarkListener(context);
  if (pen) context.pen = createPen(context, pen);
  context.flow = createGameFlow(context);
  return context;
}

function tick(game, dt = DT, afterDog) {
  game.dog.update?.(dt);
  afterDog?.();
  game.sheep.update(dt);
  game.flow.update(dt);
}

test('sprinting dogs move sheep by contact at 60 fps and at the frame limit', async () => {
  for (const dt of [DT, 0.05]) {
    const game = await createGame([{ pos: [0, 0] }], { dogStart: [0, -6] });
    const [sheep] = game.sheep.list;
    game.input.move.y = -1;
    game.input.sprint = true;

    let fastestApproach = 0;
    let shove = 0;
    let closestGap = Infinity;
    for (let frame = 0; frame < 2 / dt; frame++) {
      const before = sheep.position.z;
      tick(game, dt, () => {
        const pushed = sheep.position.z - before;
        assert(pushed <= 2 * dt + 0.00001, 'a shove exceeded the frame’s push limit');
        shove += pushed;
      });
      if (shove === 0) fastestApproach = Math.max(fastestApproach, game.dog.speed);
      closestGap = Math.min(closestGap, sheep.position.z - game.dog.position.z);
    }
    assert(fastestApproach > 7, 'the dog did not reach sprint speed before the encounter');
    assert(shove > 0.25, 'the dog update did not push the sheep before its AI could move');
    assert(closestGap > 0.9, 'the dog crossed into the center of the sheep');

    game.input.move.y = 0;
    for (let frame = 0; frame < 0.5 / dt; frame++) tick(game, dt);
    const before = sheep.position.toArray();
    tick(game, dt, () => {
      assert.deepEqual(sheep.position.toArray(), before, 'the released dog continued pushing');
    });
    assertClose(game.dog.speed, 0, 'speed after releasing movement');
  }
});

test('a penned sheep blocks a direct sprint and stays still when the dog goes around', async () => {
  const game = await createGame([{ pos: [0, 0] }], { dogStart: [0, -4] });
  const [sheep] = game.sheep.list;
  sheep.state = 'penned';
  sheep.model.rotation.y = 0;
  const start = sheep.position.toArray();
  game.input.move.y = -1;
  game.input.sprint = true;

  for (let frame = 0; frame < 60; frame++) tick(game);
  assert(game.dog.position.z < -0.9, 'the dog slipped through a penned sheep');
  assert.deepEqual(sheep.position.toArray(), start, 'the penned sheep moved');

  game.input.move.x = Math.SQRT1_2;
  game.input.move.y = -Math.SQRT1_2;
  until(game, () => game.dog.position.z > 0.5, 60, 'the dog could not slide past the side of the blocker');
  assert(game.dog.position.x > 0.9, 'the dog crossed the blocked lane instead of going around');
  assert.deepEqual(sheep.position.toArray(), start, 'glancing contact moved the penned sheep');
});

test('an off-center approach slides around a rotated sheep without changing the input heading', async () => {
  const game = await createGame([{ pos: [0, 0] }], { dogStart: [0.6, -3.5] });
  const [sheep] = game.sheep.list;
  sheep.model.rotation.y = Math.PI / 4;
  sheep.state = 'penned';
  game.input.move.y = -1;
  until(game, () => game.dog.position.z > 0.5, 90, 'glancing against the torso stopped the dog');
  assert(game.dog.position.x > 0.8, 'the dog went through the oblique torso instead of sliding out');
  assert.deepEqual(sheep.position.toArray(), [0, 0, 0]);
});

test('a grounded dog can retreat diagonally from a stationary sheep while turning', () => {
  for (const dt of [DT, 0.05]) {
    const game = createGame([{ pos: [0, 0] }], { dogStart: [0, 0] });
    const { dog, input } = game;
    const [sheep] = game.sheep.list;
    sheep.model.rotation.y = 0;
    dog.position.x = -(sheep.model.userData.contactBody.side + 0.29 + 0.001);
    const startX = dog.position.x;
    input.move.x = -Math.SQRT1_2;
    input.move.y = Math.SQRT1_2;

    for (let frame = 0; frame < Math.round(0.5 / dt); frame++) {
      // Leave the sheep in place, as when the flock has no room to yield.
      dog.update(dt);
      assert(!overlapsSheepBody(sheep, dog.position, dog.yaw), `the dog clipped the sheep at dt=${dt}`);
      assert(dog.onGround, `the dog left the ground at dt=${dt}`);
    }

    assert(dog.position.x < startX - 0.3 && dog.position.z < -0.3, `diagonal retreat stalled at dt=${dt}`);
    assert(Math.abs(dog.yaw + 3 * Math.PI / 4) < 0.25, `the dog did not turn toward the exit at dt=${dt}`);
    assert.deepEqual(sheep.position.toArray(), [0, 0, 0]);
  }
});

test('a standalone fence allows retreat toward the open side and blocks an approach', () => {
  const angle = 2 * Math.PI / 3;
  const nx = Math.sin(angle);
  const nz = Math.cos(angle);
  const dogBody = { side: 0.29, front: 0.62, back: 0.62 };
  const thickness = 0.24;
  const centerDistance = bodyReach(dogBody, angle) + thickness / 2 + 0.01;
  const wall = {
    x1: nx * centerDistance + nz * 8,
    z1: nz * centerDistance - nx * 8,
    x2: nx * centerDistance - nz * 8,
    z2: nz * centerDistance + nx * 8,
    thickness,
  };

  for (const dt of [DT, 0.05]) {
    const retreat = createGame([], { dogStart: [0, 0] });
    retreat.pen = { barriers: [wall] };
    retreat.input.move.x = -nx;
    retreat.input.move.y = nz;
    for (let frame = 0; frame < Math.round(0.5 / dt); frame++) retreat.dog.update(dt);
    assert(retreat.dog.position.x * nx + retreat.dog.position.z * nz < -0.5, `retreat from the fence stalled at dt=${dt}`);

    const approach = createGame([], { dogStart: [-2 * nx, -2 * nz] });
    approach.pen = { barriers: [wall] };
    approach.input.move.x = nx;
    approach.input.move.y = -nz;
    for (let frame = 0; frame < Math.round(1 / dt); frame++) {
      approach.dog.update(dt);
      const towardWall = approach.dog.position.x * nx + approach.dog.position.z * nz;
      const clearance = centerDistance - thickness / 2 - towardWall - bodyReach(dogBody, angle - approach.dog.yaw);
      assert(clearance >= -0.00002, `the dog clipped the fence at dt=${dt}`);
    }
    assert(approach.dog.position.x * nx + approach.dog.position.z * nz > -0.5, `the dog stopped before reaching the fence at dt=${dt}`);
  }
});

function createTightSheepPair(dogZ, mirror) {
  const game = createGame([{ pos: [-0.9 * mirror, 0] }, { pos: [0.9 * mirror, 0] }], {
    dogStart: [0, dogZ]
  });
  const [first, second] = game.sheep.list;
  first.model.rotation.y = -0.5 * mirror;
  second.model.rotation.y = 0.5 * mirror;
  const gap = contact(first.model.userData.footprint, first.model.rotation.y,
    second.model.userData.footprint, second.model.rotation.y, second.position.x - first.position.x, 0).gap;
  assert(gap > 0, 'the sheep must begin with clear footprints');
  assertDogClearOfSheep(game);
  game.input.sprint = true;
  return game;
}

function assertDogClearOfSheep({ dog, sheep }) {
  assert(sheep.list.every(animal => !overlapsSheepBody(animal, dog.position, dog.yaw)),
    'the dog entered a sheep torso');
}

test('the dog backs out and turns after entering a tight gap between parked sheep', () => {
  for (const dt of [DT, 0.05]) {
    for (const mirror of [-1, 1]) {
      for (const side of [0, 0.2 * mirror, Math.SQRT1_2 * mirror]) {
        const game = createTightSheepPair(-3.5, mirror);
        for (const sheep of game.sheep.list) sheep.state = 'penned';
        game.input.move.y = -1;
        for (let frame = 0; frame < Math.round(2 / dt); frame++) {
          tick(game, dt, () => assertDogClearOfSheep(game));
        }
        const { dog } = game;
        assert(dog.position.z > -1 && dog.position.z < 0 && dog.speed < 0.1,
          'the forward approach must stop inside the narrow entrance');
        const start = dog.position.clone();
        game.input.move.x = side;
        game.input.move.y = Math.sqrt(1 - side * side);
        for (let frame = 0; frame < Math.round(1 / dt); frame++) {
          const previous = dog.position.clone();
          tick(game, dt, () => assertDogClearOfSheep(game));
          assert(dog.position.distanceTo(previous) <= 9 * dt + 1e-5, 'the dog exceeded its sprint step');
        }
        assert(start.z - dog.position.z > 1, 'the dog stopped despite having clear space behind it');
        if (side !== 0) assert((dog.position.x - start.x) * mirror > 0.3, 'the dog lost the sideways input');
        assert(Math.sin(dog.yaw) * side - Math.cos(dog.yaw) * game.input.move.y > 0.85,
          'the dog did not turn to face its exit');
      }
    }
  }
});

test('nearby live sheep do not cancel the start of a clear retreat', () => {
  const dogZ = -0.84;
  for (const dt of [DT, 0.05]) {
    for (const mirror of [-1, 1]) {
      // Recreate the moment the dog is already squeezed between two mobile sheep.
      const game = createTightSheepPair(dogZ, mirror);
      const open = createGame([], { dogStart: [0, dogZ] });
      open.input.sprint = true;
      open.input.move.y = game.input.move.y = 1;
      for (let frame = 0; frame < Math.round(0.1 / dt); frame++) {
        tick(game, dt, () => assertDogClearOfSheep(game));
        tick(open, dt);
      }
      const openRetreat = dogZ - open.dog.position.z;
      const retreat = dogZ - game.dog.position.z;
      assert(retreat > openRetreat / 2, 'turning toward clear space swallowed the initial retreat');
      assert(game.sheep.list.every(sheep => sheep.state === 'yield'), 'the sheep must respond to the dog');
      for (let frame = 0; frame < Math.round(0.6 / dt); frame++) {
        tick(game, dt, () => assertDogClearOfSheep(game));
      }
      assert(Math.cos(game.dog.yaw) < -0.85, 'the dog did not turn to face its retreat');
    }
  }
});

test('open routes still allow a dog to turn and pass beside parked sheep', () => {
  const wall = { x1: -5, x2: 5, z1: 0, z2: 0, thickness: 0.31 };
  const routes = [
    { start: [0.85, -0.88], yaw: 1.22, heading: 5.14, sheep: [[0, -1.79, 5.03]], barriers: [wall] },
    { start: [0, 0], yaw: 4.961, heading: 1.784, sheep: [[0.635, 1.152, 2.756], [0.277, -1.479, 1.037]] },
    { start: [0, 0], yaw: 5.260, heading: 2.924, sheep: [[1.250, 0.346, 5.107], [1.011, -1.444, 3.482]] },
    { start: [0, 0], yaw: 0.350, heading: 3.200, sheep: [[1.022, 0.551, 3.179]],
      pen: { width: 1.8, rotation: 0, pos: [-0.35, 0, -0.7] } },
  ];
  const footprint = { side: 0.29, front: 0.62, back: 0.62 };
  const dt = 0.05;
  for (const { start: [x, z], yaw, heading, sheep, barriers, pen } of routes) {
    const game = createGame(sheep.map(([sx, sz]) => ({ pos: [sx, sz] })), { dogStart: [20, -20] });
    const { dog, input } = game;
    game.sheep.list.forEach((animal, index) => {
      animal.state = 'penned';
      animal.model.rotation.y = sheep[index][2];
      animal.model.userData.contactBody = { side: 0.61, front: 0.816, back: 0.816 };
    });
    input.sprint = true;
    input.move.x = Math.sin(yaw);
    input.move.y = -Math.cos(yaw);
    for (let frame = 0; frame < 30; frame++) dog.update(dt);
    dog.position.set(x, dog.position.y, z);
    dog.velocity.set(0, 0, 0);
    game.pen = pen ? createPen(game, pen) : { barriers };
    assertDogClearOfSheep(game);

    input.move.x = Math.sin(heading);
    input.move.y = -Math.cos(heading);
    for (let frame = 0; frame < 15; frame++) {
      dog.update(dt);
      assertDogClearOfSheep(game);
      assert(barrierAllows(game.pen.barriers, dog.position.x, dog.position.z,
        dog.position.x, dog.position.z, footprint, dog.yaw), 'the dog entered the fence');
    }
    const progress = (dog.position.x - x) * input.move.x - (dog.position.z - z) * input.move.y;
    assert(progress > 4, `a turn from (${x}, ${z}) toward ${heading} cut off a route with room to pass: ${progress} m`);
  }
});

test('a large height difference keeps a dog and sheep out of contact', async () => {
  for (const dogOnUpperPath of [false, true]) {
    const game = await createGame([{ pos: [0, 0] }], {
      dogStart: [-0.5, -4],
      getHeightAt: x => (x < -0.3) === dogOnUpperPath ? 1.8 : 0
    });
    const [sheep] = game.sheep.list;
    sheep.state = 'penned';
    const start = sheep.position.toArray();
    game.input.move.y = -1;
    game.input.sprint = true;
    until(game, () => game.dog.position.z > 1, 60, 'the vertically separated sheep blocked the dog');
    assert.deepEqual(sheep.position.toArray(), start);
  }
});

test('a dog descending onto a sheep stays above it and can step off', async () => {
  const game = await createGame([{ pos: [0, 0] }], { dogStart: [0, 0] });
  const [sheep] = game.sheep.list;
  sheep.state = 'penned';
  const hipHeightOnGround = game.dog.position.y;
  const sheepTop = new Box3().setFromObject(sheep.model, true).max.y;
  game.dog.position.y += 1.8;
  game.input.pressed = action => action === 'jump';
  tick(game, 0.05);
  game.input.pressed = () => false;
  for (let frame = 0; frame < 30; frame++) tick(game, 0.05);
  assertClose(game.dog.position.y, sheepTop + hipHeightOnGround, 'dog hip height above sheep');
  assert.equal(game.dog.ridingSheep, sheep);

  game.input.move.x = 1;
  until(game, () => !game.dog.ridingSheep, 60, 'the dog did not reach the back’s edge');
  game.input.move.x = 0;
  game.dog.velocity.set(0, 0, 0);
  until(game, () => game.dog.onGround, 60, 'the dog did not land after leaving the sheep');
  assert(Math.abs(game.dog.position.x) > 0.7, 'the dog fell through the sheep instead of clearing it');
  assertClose(game.dog.position.y, hipHeightOnGround, 'dog hip height after landing');
});

async function jumpOntoSheep(dt, options) {
  const game = await createGame([{ pos: [0, 0] }], { dogStart: [0, -2.1], ...options });
  const [sheep] = game.sheep.list;
  sheep.state = 'penned';
  sheep.model.rotation.y = 0;
  game.input.move.y = -1;
  game.input.pressed = action => action === 'jump';
  tick(game, dt);
  game.input.pressed = () => false;
  for (let frame = 0; frame < 1 / dt && !game.dog.ridingSheep; frame++) tick(game, dt);
  assert.equal(game.dog.ridingSheep, sheep, 'the space jump did not reach the sheep’s back');
  game.input.move.y = 0;
  for (let frame = 0; frame < 0.25 / dt; frame++) tick(game, dt);
  assert.equal(game.dog.ridingSheep, sheep, 'the dog did not stay on the back after releasing movement');
  return { game, sheep };
}

test('a dog can jump onto a sheep from level ground and jump off at 60 fps and the frame limit', async () => {
  for (const dt of [DT, 0.05]) {
    const { game, sheep } = await jumpOntoSheep(dt);
    const support = sheep.position.y + sheep.model.userData.footprint.height;
    assertClose(game.dog.feetY, support, 'dog support height on the sheep');
    game.scene.updateMatrixWorld(true);
    const wool = sheep.model.userData.body.children.find(child => child.userData.isFur);
    const shell = wool.children.findLast(child => child.material.opacity > child.material.alphaTest);
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (const { paw } of getDogLimbs(game.dog)) {
      const center = paw.getWorldPosition(new Vector3());
      ray.ray.origin.set(center.x, support + 1, center.z);
      const fleece = ray.intersectObject(shell)[0];
      assert(fleece, 'no visible fleece under a planted paw');
      const sole = new Box3().setFromObject(paw, true).min.y;
      assert(Math.abs(sole - fleece.point.y) < 0.065, 'a planted paw floated above or sank into the wool');
    }
    game.input.move.x = 1;
    game.input.pressed = action => action === 'jump';
    tick(game, dt);
    game.input.pressed = () => false;
    assert.equal(game.dog.ridingSheep, null);
    assert(game.dog.feetY > support, 'pressing space on the back did not lift the dog');
    for (let frame = 0; frame < 1.5 / dt && !game.dog.onGround; frame++) tick(game, dt);
    assert(game.dog.onGround, 'the dog did not return to the meadow');
    assert(game.dog.position.x > 0.9, 'the dog did not clear the side of the sheep');
  }
});

test('a level or uphill approach reaches a near-maximum-sized sheep even at the frame limit', async () => {
  for (const dt of [DT, 0.05]) {
    for (const grade of [0, 0.12]) {
      const { game, sheep } = await jumpOntoSheep(dt, { seed: 12, getHeightAt: (_, z) => z * grade });
      assert(sheep.model.scale.y > 1.075);
      assertClose(game.dog.feetY, sheep.model.userData.footprint.height, 'tall sheep contact height');
    }
  }
});

test('walking jumps reach sheep at a wall and sprinting jumps reach yielding sheep in the open', () => {
  for (const dt of [DT, 0.05]) {
    for (const sprint of [false, true]) {
      for (const distance of [2.1, 2.7]) {
        // Walking matches a yielding sheep's speed until the wall slows the sheep.
        const startZ = sprint ? 0 : 27.2;
        const pen = sprint ? undefined : { pos: [0, 0, 0], width: 4.2, rotation: 0 };
        const game = createGame([{ pos: [0, startZ] }], { dogStart: [0, startZ - (sprint ? 9 : 4)], pen });
        const [sheep] = game.sheep.list;
        sheep.model.rotation.y = 0;
        game.input.move.y = -1;
        game.input.sprint = sprint;
        const approach = () => sheep.position.z - game.dog.position.z;
        for (let frame = 0; frame < 4 / dt && approach() >= distance; frame++) tick(game, dt);
        assert(approach() < distance, 'the dog never came within jumping distance');
        assert(sheep.position.z > startZ + 0.5, 'the sheep did not move under dog pressure');
        assert.equal(sheep.state, 'yield');
        assertClose(game.dog.speed, sprint ? 9 : 5, 'dog speed before jumping');
        game.input.pressed = action => action === 'jump';
        tick(game, dt);
        game.input.pressed = () => false;
        for (let frame = 0; frame < 1 / dt && !game.dog.ridingSheep; frame++) tick(game, dt);
        assert(game.dog.ridingSheep === sheep,
          `jump missed the sheep’s back at dt=${dt}, sprint=${sprint}, distance=${distance}`);
      }
    }
  }
});

test('an ordinary jump keeps its height when the dog is not moving toward the sheep', async () => {
  for (const [dt, oldPeak] of [[DT, 1.4344931088377166], [0.05, 1.3080388766178206]]) {
    for (const flock of [[], [{ pos: [0, -2.1] }], [{ pos: [2, 0] }]]) {
      const game = await createGame(flock, { dogStart: [0, 0] });
      for (const sheep of game.sheep.list) sheep.state = 'penned';
      game.input.move.y = -1;
      game.input.pressed = action => action === 'jump';
      tick(game, dt);
      game.input.pressed = () => false;
      let height = game.dog.feetY;
      for (let frame = 0; frame < 1 / dt; frame++) {
        tick(game, dt);
        height = Math.max(height, game.dog.feetY);
      }
      assertClose(height, oldPeak, 'ordinary jump peak');
      assert.equal(game.dog.ridingSheep, null);
    }
  }
});

test('a carried dog follows real sheep AI without making its own sheep turn in circles', async () => {
  const { game, sheep } = await jumpOntoSheep(DT);
  const localOffset = () => game.dog.position.clone().sub(sheep.position)
    .applyAxisAngle(new Vector3(0, 1, 0), -sheep.model.rotation.y);
  const settledOffset = localOffset();
  const startingYaw = sheep.model.rotation.y;
  const startingPosition = sheep.position.clone();
  sheep.state = 'yield';
  sheep.velocity.set(0, 0, 2);
  for (let frame = 0; frame < 180; frame++) tick(game);

  assert.equal(game.dog.ridingSheep, sheep);
  assert.notEqual(sheep.state, 'yield', 'the sheep still treats its own rider as continuous pressure');
  assert(sheep.position.distanceTo(startingPosition) > 0.3);
  assert(Math.abs(sheep.model.rotation.y - startingYaw) < 3 * Math.PI, 'the rider made the sheep spin');
  assert(localOffset().distanceTo(settledOffset) < 0.01, 'the dog drifted during a real sheep move and turn');

  const barkPosition = sheep.position.clone();
  game.input.down = action => action === 'bark';
  tick(game);
  game.input.down = () => false;
  assert.equal(sheep.state, 'flee', 'the sheep stopped responding to bark');
  for (let frame = 0; frame < 30; frame++) tick(game);
  assert(sheep.position.distanceTo(barkPosition) > 1);
  assert.equal(game.dog.ridingSheep, sheep);
});

test('descending near the sheep’s nose or tail does not attach the dog to the back', async () => {
  for (const z of [0.9, -0.85]) {
    const game = await createGame([{ pos: [0, 0] }], { dogStart: [0, z] });
    const [sheep] = game.sheep.list;
    sheep.state = 'penned';
    sheep.model.rotation.y = 0;
    game.dog.position.y += 1.2;
    game.input.pressed = action => action === 'jump';
    tick(game);
    game.input.pressed = () => false;
    for (let frame = 0; frame < 110; frame++) {
      tick(game);
      assert.equal(game.dog.ridingSheep, null, 'a nose or tail contact incorrectly held the dog');
    }
    assert(game.dog.onGround);
    assert(Math.hypot(game.dog.position.x, game.dog.position.z) > 1,
      'the falling dog was not deflected clear of the sheep body');
  }
});

test('landing between two penned sheep finds a space clear of both torsos', async () => {
  const game = await createGame([{ pos: [-0.7, 0] }, { pos: [0.7, 0] }], { dogStart: [0, -2.2] });
  for (const sheep of game.sheep.list) {
    sheep.state = 'penned';
    sheep.model.rotation.y = 0;
  }
  game.input.move.y = -1;
  for (let frame = 0; frame < 12; frame++) tick(game);
  game.input.pressed = action => action === 'jump';
  tick(game);
  game.input.pressed = () => false;
  let startedFalling = false;
  let landed = false;
  for (let frame = 0; frame < 100; frame++) {
    const previous = game.dog.position.clone();
    tick(game);
    const moved = Math.hypot(game.dog.position.x - previous.x, game.dog.position.z - previous.z);
    assert(moved < 0.2, 'the dog snapped sideways instead of sliding out of the gap');
    if (game.dog.velocity.y < 0) startedFalling = true;
    if (!startedFalling) continue;
    for (const sheep of game.sheep.list) {
      if (game.dog.feetY > sheep.model.userData.footprint.height - 0.03) continue;
      const dx = sheep.position.x - game.dog.position.x;
      const dz = sheep.position.z - game.dog.position.z;
      const { side, front } = sheep.model.userData.contactBody;
      const clear = Array.from({ length: 128 }, (_, i) => i * Math.PI / 64).some(angle => {
        const dogAngle = angle - game.dog.yaw;
        const dogReach = Math.hypot(Math.sin(dogAngle) * 0.29, Math.cos(dogAngle) * 0.62);
        const sheepReach = Math.hypot(Math.sin(angle) * side, Math.cos(angle) * front);
        return dx * Math.sin(angle) + dz * Math.cos(angle) >= dogReach + sheepReach - 0.02;
      });
      assert(clear, 'the dog descended into a torso in the two-sheep gap');
    }
    if (game.dog.onGround) landed = true;
  }
  assert(landed, 'the dog remained suspended between the sheep');
});

test('a body shove through the gate counts once in the forward direction only', async () => {
  for (const direction of [1, -1]) {
    const dt = 0.05;
    const flock = [{ pos: [0, 0] }, { pos: [15, 15] }];
    const dogStart = [0, -6 * direction];
    const startRun = async pen => {
      const game = await createGame(flock, { dogStart, pen });
      game.input.move.y = -direction;
      game.input.sprint = true;
      return game;
    };
    const practice = await startRun();
    const [practiceSheep] = practice.sheep.list;
    // Find where the first physical shove happens so the gate cuts that move, before the AI step.
    let gateZ;
    let frames = 0;
    while (gateZ === undefined && frames++ < 40) {
      const before = practiceSheep.position.z;
      tick(practice, dt, () => {
        const after = practiceSheep.position.z;
        if ((after - before) * direction > 0.001) gateZ = (before + after) / 2;
      });
    }
    assert.notEqual(gateZ, undefined, 'the dog never physically shoved the sheep');

    const game = await startRun({ pos: [0, 0, gateZ], width: 3, rotation: 0 });
    const [sheep] = game.sheep.list;
    const pennings = [];
    game.events.on('sheep:penned', event => pennings.push(event.id));
    for (let frame = 1; frame < frames; frame++) tick(game, dt);
    const expectedPennings = direction === 1 ? [sheep.id] : [];
    assert((gateZ - sheep.position.z) * direction > 0, 'the sheep started on the wrong side of the gate');
    tick(game, dt, () => {
      assert((sheep.position.z - gateZ) * direction > 0, 'the dog did not push the sheep across the gate');
    });
    assert.deepEqual(pennings, expectedPennings);
    for (let frame = 0; frame < 15; frame++) tick(game, dt);
    assert.deepEqual(pennings, expectedPennings, 'a crossing was recounted');
    assert.equal(game.flow.sheepInPen, expectedPennings.length);
    if (direction === 1) {
      assert.equal(sheep.state, 'penned');
      assert(sheep.position.z > gateZ + 0.5, 'the counted sheep did not step clear of the gate');
    }
  }
});

function until(game, predicate, frames, message) {
  for (let frame = 0; frame < frames; frame++) {
    tick(game);
    if (predicate()) return frame + 1;
  }
  assert.fail(message);
}

function grassWasEaten(game) {
  return game.terrain.grazing.texture.image.data.some(value => value < 255);
}

function meshSize(object) {
  return new Box3().setFromObject(object, true).getSize(new Vector3()).toArray();
}

function assertClose(actual, expected, message) {
  assert(Math.abs(actual - expected) < 0.00001, `${message}: expected ${expected}, got ${actual}`);
}

function assertSize(actual, expected, message) {
  actual.forEach((size, index) => assertClose(size, expected[index], `${message} ${'XYZ'[index]}`));
}

function assertMeshSize(object, expected, message) {
  assertSize(meshSize(object), expected, message);
}

function baseSheepBounds(model) {
  model.updateWorldMatrix(true, true);
  const bounds = new Box3();
  for (const part of model.userData.body.children) {
    const base = part.userData.isFur
      ? part.userData.shellLayers.find(layer => layer.t === 0).mesh
      : part;
    bounds.expandByObject(base, true);
  }
  return bounds;
}

test('the browser RNG and query-string suite also passes under Node', async () => {
  const { pass, fail, results } = runTests();
  assert.equal(fail, 0, results.filter(result => !result.ok).map(result => result.error).join('\n'));
  assert.equal(pass, results.length);
  assert(pass > 0);
});

test('the standing sheep matches the approved height, belly line, proportions and original hoof size', async () => {
  const woolColor = new Color();
  const neutral = createSheepModel({ scale: 1, woolColor });
  const neutralBase = baseSheepBounds(neutral);
  assertSize(neutralBase.getSize(new Vector3()).toArray(), SHEEP_SIZE, 'neutral sheep base');
  assertClose(neutralBase.min.y, 0, 'standing hoof clearance');
  const wool = neutral.userData.body.children.find(part => part.userData.isFur);
  const baseWool = wool.userData.shellLayers.find(layer => layer.t === 0).mesh;
  const visibleWool = wool.children.findLast(shell => shell.material.opacity > shell.material.alphaTest);
  assertClose(new Box3().setFromObject(baseWool, true).min.y, 0.395, 'base belly height');
  assertClose(new Box3().setFromObject(visibleWool, true).min.y, 0.370743, 'visible wool belly height');
  assertClose(neutral.userData.legs[0].hip.position.y, 0.5644, 'hip height');
  assertMeshSize(neutral, [1.734724, 1.498419, 2.480701], 'neutral sheep with wool');

  for (const [scale, bodyWidth] of [[0.92, 1.06], [1.08, 0.94]]) {
    const model = createSheepModel({ scale, woolColor, bodyWidth });
    const { head, legs } = model.userData;
    const dimensions = baseSheepBounds(model).getSize(new Vector3()).toArray();
    assertSize(dimensions, [SHEEP_SIZE[0] * bodyWidth, SHEEP_SIZE[1], SHEEP_SIZE[2]].map(size => size * scale), 'varied sheep base');
    assertMeshSize(head, HEAD_SIZE.map(size => size * scale), 'varied head');
    for (const { hoof } of legs) {
      assertMeshSize(hoof, HOOF_SIZE.map(size => size * scale), 'varied hoof');
    }
  }
});

test('a tall sheep reaches the grass from its first bite and plants its hooves on a slope', async () => {
  const getHeightAt = (x, z) => x * 0.08 - z * 0.10;
  const game = await createGame([{ pos: [10, 10] }], { seed: 12, getHeightAt });
  const [sheep] = game.sheep.list;
  const { mouth, legs } = sheep.model.userData;
  const world = new Vector3();
  const grazing = game.terrain.grazing;
  const bite = grazing.bite.bind(grazing);
  let bites = 0;
  let planted = 0;
  grazing.bite = (x, z) => {
    mouth.getWorldPosition(world);
    assertClose(world.x, x, 'mouth x at the active bite');
    assertClose(world.z, z, 'mouth z at the active bite');
    const height = world.y - getHeightAt(x, z);
    assert(height > 0.05 && height < 0.22, 'the sheep bit before its mouth reached the grass');
    bites++;
    bite(x, z);
  };
  for (let frame = 0; frame < 14 * 60; frame++) {
    tick(game);
    for (const { hoof, step } of legs) {
      if (step.mode !== 'stance') continue;
      hoof.getWorldPosition(world);
      const ground = getHeightAt(world.x, world.z);
      assertClose(world.y - HOOF_HEIGHT * sheep.model.scale.y, ground, 'supporting hoof height on a slope');
      planted++;
    }
  }
  assert(bites >= 4, 'the taller sheep did not take a real bite');
  assert(planted >= 20, 'the taller sheep did not plant any hooves while walking');
});

test('the seeded flock has centered torso variation independent of size and preserves legacy RNG streams', async () => {
  const spawnList = Array.from({ length: 96 }, () => ({ pos: [0, 0] }));
  const game = await createGame(spawnList);
  const replay = await createGame(spawnList);
  const [firstSheep] = game.sheep.list;
  // The first behavior draw uses the new wait range; subsequent draws still match 4f6207c.
  assertClose(firstSheep.behavior.timeLeft, 1.967472461052239, 'seeded initial graze interval');
  assertClose(firstSheep.behavior.rng(), 0.19862155220471323, 'legacy next behavior draw');
  assertClose(firstSheep.model.rotation.y, 4.992635789057727, 'legacy initial facing');
  assertClose(firstSheep.grazeTime, 0.2853177736885846, 'legacy initial grazing phase');

  const legacyRandom = createRandom(12345);
  const sample = sheep => {
    const { model } = sheep;
    model.rotation.y = 0;
    const { head, headRest, neck, neckRest } = model.userData;
    head.rotation.x = 0;
    head.position.copy(headRest);
    neck.position.copy(neckRest);
    neck.rotation.x = 0;
    return baseSheepBounds(model).getSize(new Vector3()).toArray();
  };
  const widths = game.sheep.list.map((sheep, index) => {
    const oldScale = legacyRandom.fork().range(0.92, 1.08);
    const size = sample(sheep);
    assert.deepEqual(size, sample(replay.sheep.list[index]));
    assertClose(size[1], SHEEP_SIZE[1] * oldScale, 'legacy whole sheep scale applied to the new height');
    assertClose(size[2], SHEEP_SIZE[2] * oldScale, 'varied sheep length');
    const width = size[0] / (SHEEP_SIZE[0] * oldScale);
    assert(width >= 0.94 - 0.00001 && width <= 1.06 + 0.00001, 'torso width outside the allowed range');
    return { width, oldScale };
  });
  assert.equal(game.rng(), legacyRandom(), 'the shared random stream changed after spawning');
  assert(widths.filter(({ width }) => Math.abs(width - 1) < 0.03).length > 60,
    'torso widths should favor the middle of the range');
  for (const smaller of [false, true]) {
    const group = widths.filter(({ oldScale }) => (oldScale < 1) === smaller);
    assert(group.some(({ width }) => width < 0.96) && group.some(({ width }) => width > 1.04),
      'both smaller and larger sheep should include lean and full torsos');
  }
});

test('the default flock grazes and walks on staggered schedules', async () => {
  const spawnList = getLevel('default').sheep;
  const game = await createGame(spawnList);
  const replay = await createGame(spawnList);
  const flock = game.sheep.list;
  const startingTimers = flock.map(sheep => sheep.behavior.timeLeft);
  assert(startingTimers.every(seconds => seconds >= 0 && seconds <= 2), 'initial grazing wait must be within 0–2 seconds');
  assert(!grassWasEaten(game));
  const firstWalk = new Map();
  const phases = new Set();
  let peakSpeed = 0;
  let settledBeforeGrazing = false;
  const firstSheep = flock[0];
  for (let frame = 0; frame < 30 * 60; frame++) {
    const previousPhase = firstSheep.state;
    tick(game);
    tick(replay);
    phases.add(firstSheep.state);
    if (previousPhase === 'settle' && firstSheep.state === 'graze') settledBeforeGrazing = true;
    for (const sheep of flock) {
      const currentSpeed = speed(sheep);
      if (sheep.state === 'settle') assert.equal(currentSpeed, 0);
      assert(currentSpeed <= 4.001, 'natural walking speed exceeded 4 m/s');
      peakSpeed = Math.max(peakSpeed, currentSpeed);
      if (currentSpeed > 0.1 && !firstWalk.has(sheep)) firstWalk.set(sheep, frame);
    }
  }

  assert.equal(firstWalk.size, flock.length, 'every sheep should take at least one walk');
  assert(new Set(firstWalk.values()).size > 1, 'all sheep started walking on the same frame');
  assert.deepEqual(phases, new Set(['graze', 'roam', 'settle']));
  assertClose(peakSpeed, 4, 'natural walking cruise speed');
  assert(settledBeforeGrazing, 'a sheep did not return to grazing after standing still');
  assert(grassWasEaten(game), 'the animated bites did not change the real grazing map');
  assert.deepEqual(flock.map(sheep => sheep.position.toArray()),
    replay.sheep.list.map(sheep => sheep.position.toArray()));
});

test('a sheep slows on arrival and stands for a full pause before its next bites', async () => {
  const game = await createGame([{ pos: [10, 10] }]);
  const [sheep] = game.sheep.list;
  const start = sheep.position.clone();
  let peakSpeed = 0;
  let lastWalkSpeed = 0;
  const lifted = new Set();
  const hoofBounds = new Box3();
  until(game, () => {
    if (sheep.state === 'settle') return true;
    lastWalkSpeed = speed(sheep);
    peakSpeed = Math.max(peakSpeed, lastWalkSpeed);
    if (lastWalkSpeed > 0.4) {
      let planted = 0;
      for (const { hoof } of sheep.model.userData.legs) {
        const bottom = hoofBounds.setFromObject(hoof, true).min.y;
        assert(bottom >= -0.00001, 'a walking hoof went beneath the ground');
        if (bottom < 0.00001) planted++;
        if (bottom > 0.02) lifted.add(hoof);
      }
      assert(planted >= 2, 'the walking sheep lost its supporting hooves');
    }
    return false;
  }, 18 * 60, 'the sheep did not finish its first walk');

  assert.equal(lifted.size, 4, 'the walking sheep did not lift all four hooves over a gait cycle');
  assert(sheep.position.distanceTo(start) > 1.4, 'the sheep did not walk to a new patch');
  assert(peakSpeed > 0.4 && lastWalkSpeed < 0.15, 'the sheep did not slow before reaching its destination');
  const { data: grassData, width, height } = game.terrain.grazing.texture.image;
  const grassAtArrival = grassData.slice();
  const pause = until(game, () => {
    assert.equal(speed(sheep), 0, 'the sheep moved during the standing pause');
    return sheep.state === 'graze';
  }, 60, 'the sheep did not resume grazing after the pause');
  assert(pause * DT >= 0.3 - DT && pause * DT <= 0.6 + DT, 'the standing pause was outside 0.3–0.6 seconds');
  assert.deepEqual(grassData, grassAtArrival, 'the sheep bit grass before the standing pause ended');
  const { minX, maxX, minZ, maxZ } = FIELD_BOUNDS;
  const mouth = new Vector3();
  const grassBeforeBite = grassData.slice();
  until(game, () => {
    sheep.model.userData.mouth.getWorldPosition(mouth);
    const column = Math.floor((mouth.x - minX) / (maxX - minX) * width);
    const row = Math.floor((mouth.z - minZ) / (maxZ - minZ) * height);
    const cell = row * width + column;
    if (grassData[cell] < grassBeforeBite[cell]) {
      assert(mouth.y < 0.2, 'the sheep bit before lowering its mouth toward the grass');
      return true;
    }
    grassBeforeBite.set(grassData);
    return false;
  }, 60, 'the grass under the sheep’s mouth did not change at the new grazing point');
});

for (const phase of ['graze', 'roam', 'settle']) {
  for (const action of ['approach', 'bark']) {
    test(`${action} interrupts ${phase} and the sheep recovers before selecting a new point`, () => {
      const game = createGame([{ pos: [10, 10] }], { dogStart: [-30, -30] });
      const [sheep] = game.sheep.list;
      until(game, () => sheep.state === phase && (phase !== 'roam' || speed(sheep) > 0.1),
        12 * 60, `the sheep never reached ${phase}`);
      const previousTarget = sheep.behavior.target;
      const start = sheep.position.clone();

      if (action === 'bark') {
        game.dog.position.set(start.x - 9, game.dog.position.y, start.z);
        game.events.emit('dog:bark', { pos: game.dog.position });
        assert(sheep.barkJump > 0, 'barking did not trigger the jump');
      } else {
        game.dog.position.set(start.x - 3, game.dog.position.y, start.z);
      }
      tick(game);
      assert.equal(sheep.state, action === 'bark' ? 'flee' : 'yield');
      const expectedSpeed = action === 'bark' ? 7 : 5;
      assertClose(speed(sheep), expectedSpeed, 'speed while moving away from the dog');
      assertClose(sheep.position.x - start.x, expectedSpeed * DT, 'distance moved away from the dog');

      game.dog.position.set(start.x - 30, game.dog.position.y, start.z);
      until(game, () => sheep.state === 'recover', 120, 'the sheep never began to recover');
      const recoverySpeed = speed(sheep);
      tick(game);
      assert(speed(sheep) > 0 && speed(sheep) < recoverySpeed, 'the sheep did not brake progressively');
      until(game, () => sheep.state === 'roam' && !sheep.behavior.target, 90, 'the sheep did not stop to recover');
      assert.equal(speed(sheep), 0);
      until(game, () => sheep.state === 'roam' && sheep.behavior.target, 180, 'the sheep never chose a new point');
      if (previousTarget) assert.notDeepEqual(sheep.behavior.target.toArray(), previousTarget.toArray());
      until(game, () => sheep.state === 'graze', 12 * 60, 'the sheep never returned to grazing');
    });
  }
}

test('a sheep aiming behind itself turns on the spot before taking its first step', async () => {
  const game = await createGame([{ pos: [0, 0] }]);
  const [sheep] = game.sheep.list;
  sheep.model.rotation.y = Math.PI;
  sheep.behavior.timeLeft = 0;
  const range = sheep.behavior.rng.range;
  sheep.behavior.rng.range = (min, max) => max === 2 * Math.PI ? Math.PI / 2 : range(min, max);

  until(game, () => sheep.behavior.target !== null, 60, 'the sheep never chose a point behind itself');
  assert(sheep.behavior.target.z > 0);
  assert.equal(speed(sheep), 0, 'the sheep took a step before turning');
  const frames = until(game, () => speed(sheep) > 0, 60, 'the sheep never started walking');
  const yaw = sheep.model.rotation.y;
  const angleToTarget = Math.abs(Math.atan2(Math.sin(yaw), Math.cos(yaw)));

  assert(frames >= 16, 'the sheep took a step before turning');
  assert(angleToTarget < 0.35, 'the sheep started walking while still facing away');
  assertClose(speed(sheep), 4 * DT / 0.5, 'speed after the first acceleration step');
});

test('opposing sheep brake before overlapping and both eventually take a new route', () => {
  const game = createGame([{ pos: [-5, 0] }, { pos: [5, 0] }]);
  const sheepPair = game.sheep.list;
  const oldTargets = [new Vector3(6, 0, 0), new Vector3(-6, 0, 0)];
  const parts = [
    ['torsos', sheepPair.map(({ model }) => model.userData.body.children
      .find(child => child.userData.isFur).userData.shellLayers.find(layer => layer.t === 0).mesh)],
    ['heads', sheepPair.map(({ model }) => model.userData.head)]
  ];
  const [leftBounds, rightBounds] = [new Box3(), new Box3()];
  for (const [index, sheep] of sheepPair.entries()) {
    const direction = index === 0 ? 1 : -1;
    sheep.model.rotation.y = direction * Math.PI / 2;
    sheep.model.userData.head.rotation.x = 0;
    sheep.state = 'roam';
    sheep.behavior.target = oldTargets[index];
    sheep.behavior.timeLeft = 0;
    sheep.velocity.set(direction * 4, 0, 0);
  }

  const startedNewRoutes = new Set();
  for (let frame = 0; frame < 8 * 60; frame++) {
    const previousSpeeds = sheepPair.map(speed);
    tick(game);
    for (const [name, [left, right]] of parts) {
      left.updateWorldMatrix(true, false);
      right.updateWorldMatrix(true, false);
      leftBounds.setFromObject(left, true);
      rightBounds.setFromObject(right, true);
      assert(!leftBounds.intersectsBox(rightBounds), `the opposing sheep’s ${name} overlapped`);
    }
    for (const [index, sheep] of sheepPair.entries()) {
      if (frame < 2.5 * 60) {
        assert(previousSpeeds[index] - speed(sheep) < 0.1, 'a sheep braked abruptly');
      }
      if (sheep.behavior.target && sheep.behavior.target !== oldTargets[index] && speed(sheep) > 0.1) {
        startedNewRoutes.add(sheep);
      }
    }
  }
  assert.equal(startedNewRoutes.size, 2, 'the sheep did not both resume walking after meeting');
});

test('a narrow, rotated gate blocks a natural crossing and counts each driven crossing once', async () => {
  const rotation = 37;
  const facing = (90 - rotation) * Math.PI / 180;
  const normal = new Vector3(Math.cos(facing), 0, Math.sin(facing));
  const game = await createGame([{ pos: [-normal.x, -normal.z] }, { pos: [8, -6] }], {
    pen: { pos: [0, 0, 0], width: 2, rotation }
  });
  const [sheep, outsideSheep] = game.sheep.list;
  const range = sheep.behavior.rng.range;
  let proposedDirections = 0;
  sheep.behavior.timeLeft = 0;
  sheep.behavior.rng.range = (min, max) => {
    if (max !== 2 * Math.PI) return range(min, max);
    return proposedDirections++ === 0 ? facing : facing + Math.PI;
  };
  tick(game);
  assert(proposedDirections > 1, 'the gate did not reject the first proposed route');
  assert(sheep.behavior.target.dot(normal) < -1);
  until(game, () => sheep.state === 'settle', 12 * 60, 'the sheep never reached its alternate point');
  assert(sheep.position.dot(normal) < 0);
  assert.equal(game.flow.sheepInPen, 0);

  let crossings = 0;
  game.events.on('sheep:penned', () => crossings++);
  sheep.position.copy(normal).multiplyScalar(-0.2);
  sheep.model.rotation.y = rotation * Math.PI / 180;
  game.dog.position.copy(normal).multiplyScalar(-2);
  until(game, () => sheep.state === 'penned', 60, 'the first driven crossing was not counted');
  assert.equal(game.flow.state, 'playing');
  game.events.emit('dog:bark', { pos: game.dog.position });
  until(game, () => sheep.penRoute.length === 0, 12 * 60, 'the penned sheep did not reach its open spot');
  assert.equal(sheep.state, 'penned', 'the penned sheep reacted to a second bark');
  assert(sheep.position.dot(normal) > 5, 'the penned sheep did not move clear of the gate');
  assert.equal(speed(sheep), 0, 'the penned sheep kept moving');
  assert.equal(game.flow.sheepInPen, 1);
  assert.equal(crossings, 1);
  assert.equal(game.flow.state, 'playing');

  const justOutside = new Vector3(normal.z, 0, -normal.x).multiplyScalar(4.8);
  outsideSheep.position.copy(justOutside).addScaledVector(normal, -1.3);
  game.dog.position.copy(justOutside).addScaledVector(normal, -2);
  for (let frame = 0; frame < 45; frame++) tick(game);
  assert(outsideSheep.position.dot(normal) < -0.2, 'the sheep moved through the frontage beside the opening');
  assert.equal(game.flow.sheepInPen, 1, 'a crossing just beyond the post was counted');

  outsideSheep.position.copy(normal).multiplyScalar(-0.2);
  outsideSheep.model.rotation.y = rotation * Math.PI / 180;
  game.dog.position.copy(normal).multiplyScalar(-2);
  until(game, () => game.flow.state === 'victory', 60, 'the second driven crossing did not win');
  assert.equal(outsideSheep.state, 'penned');
  assert.equal(game.flow.sheepInPen, 2);
  assert.equal(crossings, 2);
});

test('older edge layouts retain the rotated opening inside a closed stone perimeter', async () => {
  const pen = createPenLayout({ pos: [47, 0, -30], width: 2.4, rotation: 37 });
  assert.equal(pen.rotation, 37);
  assert.equal(pen.width, 2.4);
  assert.notDeepEqual(pen.position, [47, 0, -30]);
  const { segments } = createStoneWallLayout();
  assert.equal(segments.length, 4);
  for (const [index, wall] of segments.entries()) {
    const next = segments[(index + 1) % segments.length];
    assert.deepEqual([wall.x2, wall.z2], [next.x1, next.z1]);
  }
  for (const { x1, z1, x2, z2 } of pen.segments) {
    for (const [x, z] of [[x1, z1], [x2, z2]]) assert(x > -46.5 && x < 46.5 && z > -29.5 && z < 29.5);
  }
  assert.deepEqual(keepSpawnInsideStoneWall([48, -31]), [45.075, -28.075]);
});

test('sprinting and jumping keeps the dog inside the stone corner, and wood only opens at the gate', async () => {
  const pen = { pos: [0, 0, 0], width: 4.2, rotation: 0 };
  const perimeter = await createGame([], { dogStart: [43, 26], pen });
  perimeter.input.move.x = Math.SQRT1_2;
  perimeter.input.move.y = -Math.SQRT1_2;
  perimeter.input.sprint = true;
  perimeter.input.pressed = action => action === 'jump';
  tick(perimeter, 0.05);
  perimeter.input.pressed = () => false;
  for (let frame = 0; frame < 35; frame++) tick(perimeter, 0.05);
  assert(perimeter.dog.position.x >= 45 && perimeter.dog.position.x < 46.3);
  assert(perimeter.dog.position.z >= 28 && perimeter.dog.position.z < 29.3);

  const game = await createGame([], { dogStart: [5, -3], pen });
  game.input.move.y = -1;
  game.input.sprint = true;
  for (let frame = 0; frame < 24; frame++) tick(game, 0.05);
  assert(game.dog.position.z < -0.4, 'the dog crossed the closed wood frontage');
  game.dog.position.set(0, 0.7, -2.5);
  game.dog.velocity.set(0, 0, 0);
  for (let frame = 0; frame < 20; frame++) tick(game, 0.05);
  assert(game.dog.position.z > 3, 'the open gate did not let the dog into the enclosure');
});

test('the fence blocks a sheep under sustained dog pressure and physical pushing', async () => {
  const game = await createGame([{ pos: [44, 0] }], {
    dogStart: [39, 0], pen: { pos: [0, 0, 0], width: 4.2, rotation: 0 }
  });
  const [sheep] = game.sheep.list;
  game.input.move.x = 1;
  game.input.sprint = true;
  let closest = Infinity;
  let farthestSheepX = sheep.position.x;
  for (let frame = 0; frame < 100; frame++) {
    tick(game, 0.05);
    farthestSheepX = Math.max(farthestSheepX, sheep.position.x);
    assert(sheep.position.x < 46, 'dog pressure moved a sheep through the stone wall');
    assert(game.dog.position.x < 46, 'the dog slipped through the stone wall');
    closest = Math.min(closest, Math.hypot(game.dog.position.x - sheep.position.x,
      game.dog.position.z - sheep.position.z));
  }
  assert(farthestSheepX > 44.5, 'the test did not drive the sheep against the stone wall');
  assert(closest > 0.7 && closest < 1.6, 'the animals should touch and slide without their centers intersecting');
});

test('twelve consecutive sheep fit through a narrow opening and all leave the gate clear', async () => {
  const placements = Array.from({ length: 12 }, (_, index) => ({ pos: [0, -0.25 - index * 2.2] }));
  for (const dt of [DT, 0.05]) {
    const game = await createGame(placements, { dogStart: [0, -28], pen: { pos: [0, 0, 0], width: 1.8, rotation: 0 } });
    const events = [];
    game.events.on('sheep:penned', ({ id }) => events.push(id));
    for (const sheep of game.sheep.list) sheep.model.rotation.y = 0;
    // Stay behind the last sheep and keep driving from outside the entrance.
    game.input.sprint = true;
    game.input.down = action => action === 'bark';
    for (let frame = 0; frame < 40 / dt && game.flow.state === 'playing'; frame++) {
      const outside = game.sheep.list.filter(sheep => sheep.state !== 'penned');
      const tailZ = Math.min(...outside.map(sheep => sheep.position.z));
      game.input.move.y = game.dog.position.z < Math.min(-6, tailZ - 4) ? -1 : 0;
      tick(game, dt);
    }
    assert.equal(game.flow.state, 'victory', 'the narrow entrance stopped the flock');
    assert.equal(events.length, 12);
    assert.equal(new Set(events).size, 12);
    game.input.move.y = 0;
    for (let frame = 0; frame < 12 / dt; frame++) tick(game, dt);
    assert(game.sheep.list.every(sheep => sheep.position.z > 3.35 && sheep.position.z < 14),
      'some counted sheep failed to leave the entry lane');
  }
});

test('two driven sheep converging on a regular gate keep their torsos apart', async () => {
  const game = await createGame([{ pos: [-1.1, -2.4] }, { pos: [1.1, -2.4] }], {
    dogStart: [0, -8], pen: { pos: [0, 0, 0], width: 4.6, rotation: 0 }
  });
  for (const sheep of game.sheep.list) sheep.model.rotation.y = 0;
  game.input.move.y = -1;
  const [first, second] = game.sheep.list;
  let closeToOpening = false;
  for (let frame = 0; frame < 720 && game.flow.state === 'playing'; frame++) {
    tick(game);
    if (Math.abs(first.position.z) > 2.2 || Math.abs(second.position.z) > 2.2) continue;
    closeToOpening = true;
    assert(first.position.distanceTo(second.position) > 1.05, 'the sheep compressed into the same part of the opening');
  }
  assert(closeToOpening, 'the two animals never reached the opening together');
  assert.equal(game.flow.state, 'victory');
});

test('a 25-sheep custom level assigns separate parking spots and leaves the entrance clear', async () => {
  const count = 25;
  const level = parseLevel(JSON.stringify({
    sheep: Array.from({ length: count }, (_, index) => ({ pos: [0, -0.25 - index] })),
    pen: { pos: [0, 0, 0], width: 4.6, rotation: 0 }, dogStart: [0, -28]
  }));
  const game = await createGame(level.sheep, { pen: level.pen, dogStart: level.dogStart });
  assert(game.pen.layout.depth > createPenLayout(level.pen).depth, 'the imported level lacks interior space');
  const parking = Array.from({ length: count }, (_, index) => game.pen.layout.parking(index));
  assert.equal(new Set(parking.map(point => point.join(','))).size, count);
  for (const sheep of game.sheep.list) sheep.model.rotation.y = 0;
  const alreadyPenned = new Set();
  game.events.on('sheep:penned', ({ id }) => {
    assert(!alreadyPenned.has(id));
    alreadyPenned.add(id);
  });
  // Keep pressure on the tail of the flock while staying outside the entrance.
  for (let frame = 0; frame < 900 && game.flow.state === 'playing'; frame++) {
    const outside = game.sheep.list.filter(sheep => sheep.state !== 'penned');
    const tailZ = Math.min(...outside.map(sheep => sheep.position.z));
    game.input.move.y = game.dog.position.z < Math.min(-6, tailZ - 6) ? -1 : 0;
    tick(game, 0.05);
  }
  assert.equal(game.flow.state, 'victory');
  assert.equal(alreadyPenned.size, count);
  game.input.move.y = 0;
  for (let frame = 0; frame < 680 && game.sheep.list.some(sheep => sheep.penRoute.length); frame++) tick(game, 0.05);
  assert(game.sheep.list.every(sheep => sheep.position.z > 5 && sheep.penRoute.length === 0));
  for (const [index, sheep] of game.sheep.list.entries()) {
    for (const neighbor of game.sheep.list.slice(index + 1)) {
      assert(sheep.position.distanceTo(neighbor.position) > 2.45, 'parked sheep share the same spot');
    }
  }
});

test('a sheep rejects an unreachable grazing point beyond the wooden rails', async () => {
  const game = await createGame([{ pos: [9.5, 6] }], { pen: { pos: [0, 0, 0], width: 4.2, rotation: 0 } });
  const [sheep] = game.sheep.list;
  const range = sheep.behavior.rng.range;
  let attempts = 0;
  sheep.behavior.rng.range = (min, max) => {
    if (max === Math.PI * 2) return attempts++ === 0 ? Math.PI : 0;
    if (min === 1.5 && max === 4) return 3;
    return range(min, max);
  };
  sheep.behavior.timeLeft = 0;
  tick(game);
  assert(attempts > 1, 'the sheep accepted the first, blocked route');
  assert(sheep.behavior.target.x > 9.5);
  until(game, () => sheep.position.x > 10.5, 6 * 60, 'the sheep stayed trapped in the roaming state');
});

test('a sheep can turn back toward the meadow without rotating into the stone wall', async () => {
  const game = await createGame([{ pos: [45.38, 0] }], { pen: { pos: [0, 0, 0], width: 4.2, rotation: 0 } });
  const [sheep] = game.sheep.list;
  const { side, front } = sheep.model.userData.contactBody;
  const range = sheep.behavior.rng.range;
  sheep.model.rotation.y = 0;
  sheep.behavior.timeLeft = 0;
  sheep.behavior.rng.range = (min, max) => {
    if (max === Math.PI * 2) return Math.PI;
    if (min === 1.5 && max === 4) return 3;
    return range(min, max);
  };
  for (let frame = 0; frame < 120; frame++) {
    tick(game);
    const angle = Math.PI / 2 - sheep.model.rotation.y;
    const radius = Math.hypot(Math.sin(angle) * side, Math.cos(angle) * front);
    assert(sheep.position.x + radius + 0.425 < 46.501, 'the turning sheep clipped the stone wall');
  }
  assert(sheep.position.x < 44.7, 'the sheep did not escape the wall after turning');
});

test('a newly launched game starts with a full 180-second timer', async () => {
  const game = await createGame([{ pos: [0, 0] }]);
  assert.equal(game.flow.timeLeft, 180);
  tick(game);
  assertClose(game.flow.timeLeft, 180 - DT, 'countdown after the first gameplay update');
});


function prop(x, z, { radiusX = 0.75, radiusZ = 0.75, yaw = 0, bottom = 0, top = 2.8 } = {}) {
  return { x, z, yaw, radiusX, radiusZ, bottom, top };
}

test('the dog can sprint past a glancing rock and through an open gap, while a direct sprint stops', async () => {
  for (const dt of [DT, 0.05]) {
    const game = await createGame([], { dogStart: [0, -4] });
    const rock = prop(0, 0, { radiusX: 0.65, radiusZ: 1.35, yaw: 0.45 });
    game.props = { colliders: [prop(0, 0, { radiusX: 0.65, radiusZ: 1.35 })] };
    game.input.move.y = -1;
    game.input.sprint = true;
    for (let time = 0; time < 2; time += dt) game.dog.update(dt);
    assert.ok(game.dog.position.z < -1.45, 'a direct approach must stay on the near side');

    for (const [startX, pieces] of [
      [1.0, [rock]],
      [0, [prop(-1.15, 0), prop(1.15, 0)]]
    ]) {
      const route = await createGame([], { dogStart: [startX, -4] });
      route.props = { colliders: pieces };
      route.input.move.y = -1;
      route.input.sprint = true;
      for (let time = 0; time < 2; time += dt) route.dog.update(dt);
      assert.ok(route.dog.position.z > 4, 'a glancing hit or gap must leave forward progress');
    }
  }
});

test('a jump clears a low rock on a slope, lands and leaves a high obstacle impassable', async () => {
  for (const dt of [DT, 0.05]) {
    for (const top of [0.4, 2.8]) {
      const ground = (_x, z) => z * 0.1;
      const game = await createGame([], { dogStart: [0, -2.15], getHeightAt: ground });
      game.props = { colliders: [prop(0, 0, { radiusX: 0.8, radiusZ: 0.53, bottom: -0.15, top })] };
      game.input.move.y = -1;
      let press = true;
      game.input.pressed = () => press;
      let minimumOverRock = Infinity;
      for (let time = 0; time < 1.8; time += dt) {
        game.dog.update(dt);
        press = false;
        if (Math.abs(game.dog.position.z) < 0.53) minimumOverRock = Math.min(minimumOverRock, game.dog.feetY);
      }
      assert.equal(game.dog.onGround, true);
      assert.ok(Math.abs(game.dog.feetY - ground(game.dog.position.x, game.dog.position.z)) < 0.01);
      if (top < 1) {
        assert.ok(game.dog.position.z > 2, 'the same jump must clear the small rock');
        assert.ok(minimumOverRock >= top - 0.01 && Number.isFinite(minimumOverRock));
      } else {
        assert.ok(game.dog.position.z < -0.9, 'the rock must stop the jump');
      }
    }
  }
});

test('an elevated obstacle permits a dog underneath but stops a jump into its underside', async () => {
  const game = await createGame([], { dogStart: [0, -2.4] });
  game.props = { colliders: [prop(0, 0, { radiusX: 1.1, radiusZ: 0.8, bottom: 1.5, top: 2.25 })] };
  game.input.move.y = -1;
  for (let frames = 0; frames < 40 && game.dog.position.z < -0.2; frames++) game.dog.update(DT);
  assert.ok(game.dog.position.z > -0.5);
  game.input.move.y = 0;
  for (let frames = 0; frames < 14; frames++) game.dog.update(DT);
  game.input.pressed = () => true;
  game.dog.update(DT);
  game.input.pressed = () => false;
  let apex = 0;
  for (let frames = 0; frames < 45; frames++) {
    game.dog.update(DT);
    apex = Math.max(apex, game.dog.feetY);
  }
  assert.ok(apex > 0.2 && apex <= 0.361);
  assert.equal(game.dog.onGround, true);
});

test('a sheep reroutes around props under dog pressure and never moves through their footprint', async () => {
  for (const dt of [DT, 0.05]) {
    const game = await createGame([{ pos: [0, -2.4] }], { dogStart: [0, -5] });
    const [sheep] = game.sheep.list;
    sheep.model.rotation.y = 0;
    game.props = { colliders: [prop(0, 0, { radiusX: 0.8, radiusZ: 0.8 })] };
    let sideDistance = 0;
    for (let time = 0; time < 5; time += dt) {
      tick(game, dt);
      if (Math.abs(sheep.position.z) <= 0.7) assert.ok(Math.abs(sheep.position.x) > 1.04);
      sideDistance = Math.max(sideDistance, Math.abs(sheep.position.x));
    }
    assert.ok(sideDistance > 1.25);
    assert.ok(sheep.position.z > 0.8, 'sheep should make it around the solid rock');
  }
});

test('the game moves an animal spawned inside an obstacle to a nearby free position', async () => {
  const game = await createGame([{ pos: [6, 0] }], { dogStart: [0, 0] });
  game.props = { colliders: [prop(0, 0), prop(6, 0)] };
  clearObstacleSpawns(game);
  const [sheep] = game.sheep.list;
  assert.ok(game.dog.position.length() > 1.05 && game.dog.position.length() < 1.9);
  assert.ok(Math.hypot(sheep.position.x - 6, sheep.position.z) > 1.15);
  assert.deepEqual(sheep.prevPosition, sheep.position);
});



test('a body shove cannot push a sheep through an obstacle at either frame step', async () => {
  for (const dt of [DT, 0.05]) {
    const game = await createGame([{ pos: [0, -3] }], { dogStart: [0, -6] });
    const [sheep] = game.sheep.list;
    sheep.model.rotation.y = 0;
    game.props = { colliders: [prop(0, 0, { radiusX: 1.1, radiusZ: 1.1 })] };
    game.input.move.y = -1;
    game.input.sprint = true;
    // Advance the dog only. Any sheep movement here must be a body shove, not a response to pressure.
    for (let time = 0; time < 3; time += dt) game.dog.update(dt);
    assert.ok(sheep.position.z > -2.4, 'the dog should physically move the sheep toward the rock');
    assert.ok(sheep.position.z < -1.8 && game.dog.position.z < sheep.position.z - 1.1);
    assert.ok(game.dog.speed < 0.1);
  }
});

test('natural grazing skips a grass point beyond a rock and resumes at a reachable point', async () => {
  const pen = { pos: [25, 0, -15], width: 4.2, rotation: 0 };
  const game = await createGame([{ pos: [0, -1.7] }], { pen });
  const [sheep] = game.sheep.list;
  game.props = createProps(game, { props: createPropPreset('rock-medium', [0, 0], 0.5) });
  sheep.state = 'roam';
  sheep.behavior.timeLeft = 0;
  let directions = 0;
  sheep.behavior.rng = {
    range(min, max) {
      if (min === 0 && max === Math.PI * 2) return ++directions === 1 ? Math.PI / 2 : 3 * Math.PI / 2;
      if (min === 1.5 && max === 4) return 3.7;
      return (min + max) / 2;
    }
  };
  tick(game);
  assert.equal(directions, 2);
  assert.ok(sheep.behavior.target.z < -3);
  for (let frame = 0; frame < 600 && sheep.state !== 'graze'; frame++) tick(game);
  assert.equal(sheep.state, 'graze');
  assert.ok(sheep.position.z < -4.8);
  for (let frame = 0; frame < 60; frame++) tick(game);
  assert.ok(game.terrain.grazing.texture.image.data.some(depth => depth < 255));
});


test('real rock models block the large body, let the dog skirt its tip, and support a low jump on their surface', async () => {
  const pen = { pos: [25, 0, -15], width: 4.2, rotation: 0 };
  for (const dt of [DT, 0.05]) {
    const rock = createPropPreset('rock-large', [0, 0], 0.4);
    for (const [x, shouldPass] of [[0, false], [2.25, true]]) {
      const game = await createGame([], { pen, dogStart: [x, -5] });
      game.props = createProps(game, { props: rock });
      game.input.move.y = -1;
      game.input.sprint = true;
      const [large] = game.props.colliders;
      let turnedAside = false;
      for (let time = 0; time < 2.4; time += dt) {
        game.dog.update(dt);
        const { x: dogX, z } = game.dog.position;
        assert.equal(large.surfaceAt(dogX, z), null, 'the dog’s center must never enter the rock');
        if (z > -0.7 && Math.abs(dogX) > 1.8) turnedAside = true;
      }
      if (shouldPass) assert.ok(game.dog.position.z > 3, 'the narrow end must not collide like a bounding box');
      else assert.ok(game.dog.position.z < -1.25 || turnedAside, 'the approach must stop or deflect around a side');
    }

    const game = await createGame([], { pen, dogStart: [0, -2.25], getHeightAt: (_x, z) => z * 0.12 });
    game.props = createProps(game, { props: createPropPreset('rock-small', [0, 0], 0.4) });
    const [small] = game.props.colliders;
    let press = true;
    game.input.pressed = () => press;
    game.input.move.y = -1;
    const landings = [];
    game.events.on('dog:land', ({ pos }) => {
      landings.push({ feet: game.dog.feetY, ground: game.terrain.getHeightAt(pos.x, pos.z) });
    });
    for (let time = 0; time < 1.6; time += dt) {
      game.dog.update(dt);
      press = false;
      const { x, z } = game.dog.position;
      const top = small.surfaceAt(x, z);
      if (top != null) assert.ok(game.dog.feetY >= top - 0.015);
    }
    assert.equal(landings.length, 2, 'the dog must land on stone and then step down onto terrain');
    assert.ok(landings[0].feet > landings[0].ground + 0.08 && landings[0].feet <= small.top);
    assert.ok(Math.abs(landings[1].feet - landings[1].ground) < 0.001);
    assert.ok(game.dog.position.z > 2 && game.dog.onGround);
  }
});

test('the rendered two-layer hay preset has independent footprints and a raised member leaves headroom', async () => {
  const pen = { pos: [25, 0, -15], width: 4.2, rotation: 0 };
  const hay = createPropPreset('hay-3', [0, 0], 0, 'stack');
  const raisedTop = { ...hay.at(-1), elevation: hay.at(-1).elevation + 0.60 };
  for (const [items, shouldPass] of [[hay, false], [[raisedTop], true]]) {
    const game = await createGame([], { pen, dogStart: [0, -4] });
    game.props = createProps(game, { props: items });
    assert.equal(game.props.colliders.length, items.length);
    assert.ok(!shouldPass || !game.terrain.cover.isCovered(0, 0));
    game.input.move.y = -1;
    game.input.sprint = true;
    for (let time = 0; time < 2; time += 0.05) game.dog.update(0.05);
    if (shouldPass) assert.ok(game.dog.position.z > 3);
    else assert.ok(game.dog.position.z < -0.55);
  }
});

test('the default meadow with rendered obstacles, real terrain and normal input can win with twelve sheep', async () => {
  const level = getLevel('default');
  for (const dt of [DT, 0.05]) {
    const game = createGame(level.sheep, { dogStart: level.dogStart, pen: level.pen, useTerrain: true });
    game.props = createProps(game, level);
    clearObstacleSpawns(game);
    assert.ok(game.props.colliders.length >= 9);
    const { toLocal, toWorld } = game.pen.layout;
    game.input.down = action => action === 'bark';
    let finish = 0;
    for (let frame = 0; frame < 180 / dt && game.flow.state === 'playing'; frame++) {
      const outside = game.sheep.list
        .filter(sheep => sheep.state !== 'penned')
        .map(sheep => toLocal(sheep.position.x, sheep.position.z));
      const [tailX, tailZ] = outside.reduce((a, b) => a[1] < b[1] ? a : b);
      // Stay behind the flock and outside the gate. Approach stragglers from their outside flank.
      const targetX = Math.abs(tailX) > 2.5 ? tailX * 1.5 : 0;
      const [x, z] = toWorld(targetX, Math.min(-6, tailZ - 5));
      const dx = x - game.dog.position.x;
      const dz = z - game.dog.position.z;
      const moveX = Math.abs(dx) > 0.35 ? Math.sign(dx) : 0;
      const moveZ = Math.abs(dz) > 0.35 ? Math.sign(dz) : 0;
      const magnitude = Math.hypot(moveX, moveZ) || 1;
      game.input.move.x = moveX / magnitude;
      game.input.move.y = -moveZ / magnitude;
      tick(game, dt);
      finish += dt;
    }
    assert.equal(game.flow.getState().sheepInPen, 12, `sheep in pen at dt=${dt}`);
    assert.equal(game.flow.state, 'victory');
    assert.ok(finish < 180);
  }
});


test('local clearance under a bale beside the stone wall differs from its lowest point', async () => {
  const pen = { pos: [15, 0, -12], width: 4.2, rotation: 0 };
  for (const dt of [DT, 0.05]) {
    for (const elevation of [1.12, 0.70]) {
      const game = await createGame([], { pen, dogStart: [45.65, -4] });
      const [bale] = createPropPreset('hay-1', [45.01, 0]);
      game.props = createProps(game, { props: [{ ...bale, elevation }] });
      const [collider] = game.props.colliders;
      assert.ok(collider.bottom < 1.14, 'the whole-bale minimum cannot distinguish the approaches');
      game.input.move.y = -1;
      game.input.sprint = true;
      for (let time = 0; time < 2; time += dt) game.dog.update(dt);
      if (elevation === 1.12) {
        assert.ok(game.dog.position.z > 3 && game.dog.position.x > 45.5, 'the dog should run under the raised edge');
      } else {
        assert.ok(game.dog.position.z < -0.4, 'the lowered edge and stone wall should stop the dog');
      }
    }
  }
});
