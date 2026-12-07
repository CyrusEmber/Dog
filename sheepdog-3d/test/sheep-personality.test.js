import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createRandom } from '../src/core/random.js';
import { initSheepBarkListener } from '../src/entities/sheep-ai.js';
import { createSheepManager } from '../src/entities/sheep.js';
import { createGameFlow } from '../src/game/flow.js';
import { FIELD_BOUNDS } from '../src/world/field.js';
import { createGrazingMap } from '../src/world/meadow.js';
import { createPen } from '../src/world/pen.js';

const DT = 1 / 60;

before(() => {
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData() {}
      })
    })
  };
});

after(() => {
  delete globalThis.document;
});

function createGame(personality, { seed = 12345, pen = false } = {}) {
  const grazing = createGrazingMap(FIELD_BOUNDS);
  const bites = [];
  const bite = grazing.bite;
  grazing.bite = (x, z) => {
    bites.push([x, z]);
    bite(x, z);
  };

  const context = {
    scene: new Scene(),
    rng: createRandom(seed),
    events: createEventBus(),
    dog: { position: new Vector3(0, 0, -25) },
    terrain: { bounds: FIELD_BOUNDS, getHeightAt: () => 0, grazing }
  };
  const spawn = { pos: [0, pen ? -0.35 : 0] };
  if (personality !== undefined) spawn.personality = personality;
  context.sheep = createSheepManager(context, pen ? [spawn, { pos: [-20, -15] }] : [spawn]);
  if (pen) context.pen = createPen(context, { pos: [0, 0, 0], width: 4.6, rotation: 0 });
  initSheepBarkListener(context);
  context.flow = createGameFlow(context);

  return {
    context,
    sheep: context.sheep.list[0],
    bites,
    tick(dogZ = context.dog.position.z) {
      context.dog.position.z = dogZ;
      context.sheep.update(DT);
      context.flow.update(DT);
    },
    bark() {
      context.events.emit('dog:bark', { pos: context.dog.position });
    }
  };
}

function tickUntil(game, predicate, seconds) {
  for (let frame = 1; frame <= seconds / DT; frame++) {
    game.tick();
    if (predicate()) return frame * DT;
  }
  assert.fail('the expected sheep behavior did not occur');
}

test('the same dog approach makes a timid sheep lift its head near 12 m and yield near 10 m', t => {
  const normal = createGame('normal');
  const undisturbed = createGame('normal');
  const timid = createGame('timid');
  let alert;
  let firstYield;
  for (let frame = 0; frame <= 180; frame++) {
    const dogZ = -15 + 2 * frame * DT;
    const distance = timid.sheep.position.z - dogZ;
    normal.tick(dogZ);
    undisturbed.tick();
    assert.equal(normal.sheep.state, undisturbed.sheep.state);
    assert.deepEqual(normal.sheep.position.toArray(), undisturbed.sheep.position.toArray());
    const bitesBefore = timid.bites.length;
    timid.tick(dogZ);
    if (timid.sheep.state === 'alert') {
      alert ??= distance;
      assert.equal(timid.bites.length, bitesBefore);
      assert.equal(timid.sheep.velocity.length(), 0);
      assert.equal(timid.sheep.grazeTime, 0);
    }
    if (timid.sheep.state === 'yield') firstYield ??= distance;
    if (frame === 111) {
      const pose = game => game.sheep.model.userData.head.rotation.x;
      assert.equal(timid.sheep.state, 'alert');
      assert(pose(timid) < 0.12 && pose(normal) > 0.8);
      t.diagnostic(`Head pitch at 11.3 m: timid ${pose(timid).toFixed(3)} rad, normal ${pose(normal).toFixed(3)} rad`);
    }
  }
  assert(alert >= 11.9 && alert <= 12);
  assert(firstYield >= 9.9 && firstYield <= 10);
  assert.equal(timid.sheep.state, 'yield');
  assert(timid.sheep.position.z > 0.9);
  t.diagnostic(`Timid first alert ${alert.toFixed(2)} m, first yield ${firstYield.toFixed(2)} m, distance walked when the dog reaches -9 m ${timid.sheep.position.z.toFixed(2)} m`);
});

test('a timid sheep stays alert as a slowly advancing dog closes from 12 m to 10 m', () => {
  const game = createGame('timid');
  let alertFrames = 0;
  for (let frame = 0; frame < 800 && game.sheep.state !== 'yield'; frame++) {
    game.tick(-12.3 + 0.18 * frame * DT);
    if (game.sheep.state === 'alert') alertFrames++;
    else if (alertFrames > 0) assert.equal(game.sheep.state, 'yield');
  }
  assert.equal(game.sheep.state, 'yield');
  assert(alertFrames * DT > 10);
});

test('timid sheep resumes eating near a stationary dog and rearms after retreat without flickering', t => {
  const game = createGame('timid');
  const { sheep } = game;
  // Keep a full meal active while the dog stops, oscillates, retreats and approaches again.
  sheep.behavior.timeLeft = 7;
  for (let frame = 0; frame <= 108; frame++) game.tick(-15 + 2 * frame * DT);
  assert.equal(sheep.state, 'alert');
  const mealTime = sheep.behavior.timeLeft;
  const resumeDelay = tickUntil(game, () => sheep.state === 'graze', 1);
  assert(Math.abs(sheep.behavior.timeLeft - (mealTime - DT)) < 1e-9);
  const bitesBefore = game.bites.length;
  for (let frame = 0; frame < 60; frame++) game.tick();
  assert.equal(sheep.state, 'graze');
  assert(game.bites.length > bitesBefore);

  game.tick(-12.16);
  for (let frame = 0; frame < 150; frame++) {
    game.tick(-12 - 0.16 * Math.cos(2 * Math.PI * frame * DT / 2.4));
    assert.equal(sheep.state, 'graze');
  }
  for (let frame = 0; frame <= 30; frame++) game.tick(-12 - 0.04 * frame);
  for (let frame = 0; frame <= 50; frame++) game.tick(-13.2 + 0.04 * frame);
  assert.equal(sheep.state, 'alert');
  assert.equal(sheep.grazeTime, 0);
  game.tick(-13.3);
  assert.equal(sheep.state, 'graze');

  game.tick(-9.95);
  assert.equal(sheep.state, 'yield');
  for (let frame = 0; frame < 8; frame++) game.tick(sheep.position.z - 9.5);
  game.tick(sheep.position.z - 11.9);
  assert.equal(sheep.state, 'yield');
  game.tick(sheep.position.z - 12.1);
  assert.equal(sheep.state, 'recover');
  t.diagnostic(`Initial grazing resumed after ${resumeDelay.toFixed(2)} s with the dog stopped at 11.4 m`);
});

test('dog oscillation after an alert does not keep a timid sheep frozen', () => {
  const game = createGame('timid');
  for (let frame = 0; frame <= 108; frame++) game.tick(-15 + 2 * frame * DT);
  assert.equal(game.sheep.state, 'alert');
  let resumed = false;
  for (let frame = 0; frame < 150; frame++) {
    game.tick(-11.4 + 0.16 * Math.sin(2 * Math.PI * frame * DT / 0.5));
    if (game.sheep.state !== 'alert') resumed = true;
    else assert(!resumed, 'small oscillations rearmed an alert');
  }
  assert(resumed, 'small oscillations kept the sheep alert');
});

test('a timid sheep resumes its meal when its only dog starts riding', () => {
  const game = createGame('timid');
  for (let frame = 0; frame <= 108; frame++) game.tick(-15 + 2 * frame * DT);
  assert.equal(game.sheep.state, 'alert');
  game.context.dog.ridingSheep = game.sheep;
  game.tick();
  assert.equal(game.sheep.state, 'graze');
});

function measureGrazing(personality, seed) {
  const game = createGame(personality, { seed });
  const { sheep } = game;
  const texture = game.context.terrain.grazing.texture;
  const lastMeal = sheep.position.clone();
  const walks = [];
  const mealDurations = [];
  let eatingFrames = 0;
  let mealFrames = 0;
  let ateAtNewSpots = 0;
  let awaitingFreshBite = false;

  for (let frame = 0; frame < 90 / DT; frame++) {
    const previous = sheep.state;
    const grassVersion = texture.version;
    game.tick();
    if (previous === 'roam' && sheep.state === 'settle') {
      walks.push(sheep.position.distanceTo(lastMeal));
      lastMeal.copy(sheep.position);
      awaitingFreshBite = true;
    }
    if (sheep.grazeTime > 0) {
      eatingFrames++;
      mealFrames++;
      if (awaitingFreshBite && texture.version > grassVersion) {
        ateAtNewSpots++;
        awaitingFreshBite = false;
      }
    } else if (mealFrames > 0) {
      mealDurations.push(mealFrames * DT);
      mealFrames = 0;
    }
  }
  return { seconds: eatingFrames * DT, bites: game.bites.length, walks, mealDurations, ateAtNewSpots };
}

test('foodie sheep spends more time grazing and still walks to fresh grass across five matched seeds', t => {
  let wins = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const normal = measureGrazing('normal', seed);
    const foodie = measureGrazing('foodie', seed);
    if (foodie.seconds > normal.seconds) wins++;
    assert(foodie.ateAtNewSpots >= 5);
    assert(foodie.walks.every(distance => distance >= 0.95 && distance <= 2.5));
    assert(foodie.mealDurations.every(seconds => seconds >= 5 - DT && seconds <= 9 + DT));
    t.diagnostic(`Seed ${seed}: normal ${normal.seconds.toFixed(2)} s (${normal.bites} bites), foodie ${foodie.seconds.toFixed(2)} s (${foodie.bites} bites), foodie ate at ${foodie.ateAtNewSpots} new spots`);
  }
  assert(wins >= 4);
});

test('dog pressure within 8 m interrupts a foodie meal and the sheep later bites again', () => {
  const game = createGame('foodie');
  const { sheep } = game;
  for (let frame = 0; frame < 60; frame++) game.tick(-8.05);
  assert.equal(sheep.state, 'graze');
  assert(game.bites.length > 0);
  const before = game.bites.length;
  game.tick(-8);
  assert.equal(sheep.state, 'yield');
  assert.equal(sheep.grazeTime, 0);
  for (let frame = 0; frame < 8; frame++) game.tick(sheep.position.z - 7.5);
  game.tick(sheep.position.z - 9.9);
  assert.equal(sheep.state, 'yield');
  game.tick(-20);
  assert.equal(sheep.state, 'recover');
  assert.equal(game.bites.length, before);
  tickUntil(game, () => game.bites.length > before, 12);
  assert.equal(sheep.state, 'graze');
});

test('the 11 m bark overrides every personality for 1.5 s and each penned sheep stays counted once', () => {
  for (const personality of ['normal', 'timid', 'foodie', 'mischievous', 'leader']) {
    const game = createGame(personality);
    const { sheep } = game;
    game.tick(-12.4);
    game.tick(-11.1);
    game.bark();
    assert.equal(sheep.state, personality === 'timid' ? 'alert' : 'graze');
    game.tick(-11);
    game.bark();
    assert.equal(sheep.state, 'flee');
    assert.equal(sheep.fleeTimer, 1.5);
    assert(sheep.barkJump > 0);
    game.tick();
    assert(sheep.velocity.length() > 0 && sheep.velocity.length() < 7);
    const accelerationTime = tickUntil(game, () => Math.abs(sheep.velocity.length() - 7) < 1e-6, 0.5);
    const flightTime = DT + accelerationTime + tickUntil(game, () => sheep.state !== 'flee', 2);
    assert(Math.abs(flightTime - 1.5) <= DT + 1e-9);
    assert.equal(sheep.state, 'recover');
    assert.equal(game.bites.length, 0);

    const penGame = createGame(personality, { pen: true });
    const { context } = penGame;
    const events = [];
    context.events.on('sheep:penned', ({ id }) => events.push(id));
    penGame.tick(-2);
    tickUntil(penGame, () => penGame.sheep.state === 'penned', 1);
    penGame.bark();
    tickUntil(penGame, () => penGame.sheep.penRoute.length === 0, 12);
    assert.equal(penGame.sheep.state, 'penned');
    assert(penGame.sheep.position.z > 3);
    assert.equal(context.flow.sheepInPen, 1);
    assert.deepEqual(events, [0]);
  }
});

test('missing and unknown runtime personalities replay the normal sheep exactly', () => {
  const games = ['normal', undefined, 'unknown', 'constructor', null].map(personality => createGame(personality));
  const snapshot = ({ sheep, bites }) => ({
    state: sheep.state,
    position: sheep.position.toArray(),
    velocity: sheep.velocity.toArray(),
    headPitch: sheep.model.userData.head.rotation.x,
    timer: sheep.behavior.timeLeft,
    bites: bites.length
  });
  assert(games.every(({ sheep }) => sheep.personality === 'normal'));
  for (let frame = 0; frame < 900; frame++) {
    const dogZ = frame < 240 ? -15 + 2 * frame * DT : -25;
    for (const game of games) game.tick(dogZ);
    for (const game of games.slice(1)) assert.deepEqual(snapshot(game), snapshot(games[0]));
  }
});
