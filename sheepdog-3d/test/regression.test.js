import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createRandom } from '../src/core/random.js';
import { initSheepBarkListener } from '../src/entities/sheep-ai.js';
import { createSheepManager } from '../src/entities/sheep.js';
import { createGameFlow } from '../src/game/flow.js';
import { getLevel } from '../src/game/level-loader.js';
import { runTests } from '../src/test/deterministic.js';
import { FIELD_BOUNDS } from '../src/world/field.js';
import { createGrazingMap } from '../src/world/meadow.js';
import { createMeadowCover } from '../src/world/meadow-cover.js';
import { createPen } from '../src/world/pen.js';

const DT = 1 / 60;
const speed = sheep => Math.hypot(sheep.velocity.x, sheep.velocity.z);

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

function createGame(spawnList, { menuOpen = false, pen } = {}) {
  const context = {
    scene: new Scene(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    params: {},
    rng: createRandom(12345),
    events: createEventBus(),
    dog: { position: new Vector3(-30, 0, -30) },
    terrain: {
      bounds: FIELD_BOUNDS,
      getHeightAt: () => 0,
      cover: createMeadowCover(FIELD_BOUNDS),
      grazing: createGrazingMap(FIELD_BOUNDS)
    },
    levelSelect: { overlay: { isConnected: menuOpen } }
  };
  context.sheep = createSheepManager(context, spawnList);
  initSheepBarkListener(context);
  if (pen) context.pen = createPen(context, pen);
  context.flow = createGameFlow(context);
  return context;
}

function tick(game) {
  game.sheep.update(DT);
  game.flow.update(DT);
}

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

test('the browser RNG and query-string suite also passes under Node', () => {
  const { pass, fail, results } = runTests();
  assert.equal(fail, 0, results.filter(result => !result.ok).map(result => result.error).join('\n'));
  assert.equal(pass, results.length);
  assert(pass > 0);
});

test('the menu holds sheep still, then the default flock grazes and walks on staggered schedules', () => {
  const spawnList = getLevel('default').sheep;
  const game = createGame(spawnList, { menuOpen: true });
  const replay = createGame(spawnList, { menuOpen: true });
  const flock = game.sheep.list;
  const startingPositions = flock.map(sheep => sheep.position.toArray());
  const startingTimers = flock.map(sheep => sheep.behavior.timeLeft);
  for (let frame = 0; frame < 8 * 60; frame++) {
    tick(game);
    tick(replay);
  }
  assert.deepEqual(flock.map(sheep => sheep.position.toArray()), startingPositions);
  assert.deepEqual(flock.map(sheep => sheep.behavior.timeLeft), startingTimers);
  assert(!grassWasEaten(game));

  game.levelSelect.overlay.isConnected = false;
  replay.levelSelect.overlay.isConnected = false;
  const firstWalk = new Map();
  const phases = new Set();
  const tripSpeeds = new Set();
  let settledBeforeGrazing = false;
  const firstSheep = flock[0];
  for (let frame = 0; frame < 30 * 60; frame++) {
    const previousPhase = firstSheep.state;
    tick(game);
    tick(replay);
    phases.add(firstSheep.state);
    if (firstSheep.behavior.target) tripSpeeds.add(firstSheep.behavior.walkSpeed);
    if (previousPhase === 'settle' && firstSheep.state === 'graze') settledBeforeGrazing = true;
    for (const sheep of flock) {
      const currentSpeed = speed(sheep);
      if (sheep.state === 'settle') assert.equal(currentSpeed, 0);
      assert(currentSpeed <= 1.001, 'natural walking speed exceeded 1 m/s');
      if (currentSpeed > 0.1 && !firstWalk.has(sheep)) firstWalk.set(sheep, frame);
    }
  }

  assert.equal(firstWalk.size, flock.length, 'every sheep should take at least one walk');
  assert(new Set(firstWalk.values()).size > 1, 'all sheep started walking on the same frame');
  assert.deepEqual(phases, new Set(['graze', 'roam', 'settle']));
  assert(tripSpeeds.size >= 2, 'walking speed should be redrawn between trips');
  assert(settledBeforeGrazing, 'a sheep did not return to grazing after standing still');
  assert(grassWasEaten(game), 'the animated bites did not change the real grazing map');
  assert.deepEqual(flock.map(sheep => sheep.position.toArray()),
    replay.sheep.list.map(sheep => sheep.position.toArray()));
});

test('a sheep slows on arrival and stands for a full pause before its next bites', () => {
  const game = createGame([{ pos: [10, 10] }]);
  const [sheep] = game.sheep.list;
  const start = sheep.position.clone();
  let peakSpeed = 0;
  let lastWalkSpeed = 0;
  until(game, () => {
    if (sheep.state === 'settle') return true;
    lastWalkSpeed = speed(sheep);
    peakSpeed = Math.max(peakSpeed, lastWalkSpeed);
    return false;
  }, 18 * 60, 'the sheep did not finish its first walk');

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
  until(game, () => {
    sheep.model.userData.mouth.getWorldPosition(mouth);
    const column = Math.floor((mouth.x - minX) / (maxX - minX) * width);
    const row = Math.floor((mouth.z - minZ) / (maxZ - minZ) * height);
    const cell = row * width + column;
    return grassData[cell] < grassAtArrival[cell];
  }, 60, 'the grass under the sheep’s mouth did not change at the new grazing point');
});

for (const phase of ['graze', 'roam', 'settle']) {
  for (const action of ['approach', 'bark']) {
    test(`${action} interrupts ${phase} and the sheep recovers before selecting a new point`, () => {
      const game = createGame([{ pos: [10, 10] }]);
      const [sheep] = game.sheep.list;
      until(game, () => sheep.state === phase && (phase !== 'roam' || speed(sheep) > 0.1),
        12 * 60, `the sheep never reached ${phase}`);
      const previousTarget = sheep.behavior.target;
      const start = sheep.position.clone();

      if (action === 'bark') {
        game.dog.position.copy(start).add(new Vector3(-9, 0, 0));
        game.events.emit('dog:bark', { pos: game.dog.position });
        assert(sheep.barkJump > 0, 'barking did not trigger the jump');
      } else {
        game.dog.position.copy(start).add(new Vector3(-3, 0, 0));
      }
      tick(game);
      assert.equal(sheep.state, action === 'bark' ? 'flee' : 'yield');
      assert(Math.abs(speed(sheep) - (action === 'bark' ? 6 : 2)) < 0.0001);
      assert(sheep.position.x > start.x, 'the sheep did not move away from the dog');

      game.dog.position.copy(start).add(new Vector3(-30, 0, 0));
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

test('a sheep aiming behind itself turns on the spot before taking its first step', () => {
  const game = createGame([{ pos: [0, 0] }]);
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
  assert(speed(sheep) < 0.04, 'the first step jumped to cruising speed');
});

test('opposing sheep brake before crowding and both eventually take a new route', () => {
  const game = createGame([{ pos: [-1.1, 0] }, { pos: [1.1, 0] }]);
  const [left, right] = game.sheep.list;
  const sheepPair = [left, right];
  const oldTargets = [new Vector3(3, 0, 0), new Vector3(-3, 0, 0)];
  for (const [index, sheep] of sheepPair.entries()) {
    sheep.state = 'roam';
    sheep.behavior.target = oldTargets[index];
    sheep.behavior.timeLeft = 0;
    sheep.behavior.walkSpeed = 0.9;
    sheep.velocity.set(index === 0 ? 0.9 : -0.9, 0, 0);
  }

  const startedNewRoutes = new Set();
  for (let frame = 0; frame < 8 * 60; frame++) {
    const previousSpeeds = sheepPair.map(speed);
    tick(game);
    assert(left.position.distanceTo(right.position) >= 0.89999, 'the sheep walked through one another');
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

test('the gate blocks a natural crossing and counts each driven crossing once', () => {
  const game = createGame([{ pos: [0, -1] }, { pos: [8, -6] }], {
    pen: { pos: [0, 0, 0], width: 3, rotation: 0 }
  });
  const [sheep, outsideSheep] = game.sheep.list;
  const range = sheep.behavior.rng.range;
  let proposedDirections = 0;
  sheep.behavior.timeLeft = 0;
  sheep.behavior.rng.range = (min, max) => {
    if (max !== 2 * Math.PI) return range(min, max);
    return proposedDirections++ === 0 ? Math.PI / 2 : 3 * Math.PI / 2;
  };
  tick(game);
  assert(proposedDirections > 1, 'the gate did not reject the first proposed route');
  assert(sheep.behavior.target.z < -1);
  until(game, () => sheep.state === 'settle', 12 * 60, 'the sheep never reached its alternate point');
  assert(sheep.position.z < 0);
  assert.equal(game.flow.sheepInPen, 0);

  let crossings = 0;
  game.events.on('sheep:penned', () => crossings++);
  sheep.position.set(0, 0, -0.2);
  game.dog.position.set(0, 0, -2);
  until(game, () => sheep.state === 'penned', 60, 'the first driven crossing was not counted');
  assert.equal(game.flow.state, 'playing');
  const pennedPosition = sheep.position.clone();
  game.events.emit('dog:bark', { pos: game.dog.position });
  for (let frame = 0; frame < 60; frame++) tick(game);
  assert.equal(sheep.state, 'penned', 'the penned sheep reacted to a second bark');
  assert.deepEqual(sheep.position.toArray(), pennedPosition.toArray(), 'the penned sheep changed position');
  assert.equal(speed(sheep), 0, 'the penned sheep kept moving');
  assert.equal(game.flow.sheepInPen, 1);
  assert.equal(crossings, 1);
  assert.equal(game.flow.state, 'playing');

  outsideSheep.position.set(0, 0, -0.2);
  until(game, () => game.flow.state === 'victory', 60, 'the second driven crossing did not win');
  assert.equal(outsideSheep.state, 'penned');
  assert.equal(game.flow.sheepInPen, 2);
  assert.equal(crossings, 2);
});
