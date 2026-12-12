import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PerspectiveCamera } from 'three';
import { createDogCamera } from '../src/camera/camera.js';
import { clearObstacleSpawns } from '../src/entities/animal-contact.js';
import { getLevel, getLevelNames, parseLevel, pastureTrials } from '../src/game/level-loader.js';
import { worldHash } from '../src/net/interpolation.js';
import { createLevelPenLayouts } from '../src/world/enclosure-layout.js';
import { getFieldBounds, WALL_INSET, WALL_THICKNESS } from '../src/world/field.js';
import { createLevelRandom, resolveLevelSeed } from '../src/world/level-random.js';
import { getPropPreviewFootprint } from '../src/world/prop-layout.js';
import { createProps } from '../src/world/props.js';
import {
  GATE_POST_WIDTH, recommendedGateWidth, sampleSheepScale, sheepContactBody, sheepSpawnRadius
} from '../src/world/sheep-size.js';
import { createGame, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

const trials = ['default', 'pasture-b', 'pasture-c'];
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

function start(level) {
  const game = createGame(level.sheep, {
    level, dogStart: level.dogStart, useTerrain: true, seed: resolveLevelSeed(level), fieldBounds: getFieldBounds(level)
  });
  game.props = createProps(game, level);
  clearObstacleSpawns(game);
  return game;
}

test('pasture trials are selectable, reproducible, and preserve original seed streams and ratios', () => {
  assert.deepEqual(getLevelNames().slice(0, 3), trials);
  assert.deepEqual(pastureTrials.map(t => t.name), trials);
  const baseline = start(getLevel('default'));
  const expanded = getLevel('pasture-b');
  const largest = getLevel('pasture-c');
  const dogDistance = level => level.sheep.map(({ pos: [x, z] }) =>
    Math.hypot(x - level.dogStart[0], z - level.dogStart[1]));
  assert.ok(Math.abs(Math.min(...dogDistance(expanded)) - Math.min(...dogDistance(largest))) < 1);
  assert.ok(Math.max(...dogDistance(largest)) < 24);
  assert.equal(largest.pen.pos[2], expanded.pen.pos[2]);
  assert.ok(Math.abs(largest.pen.pos[0] - expanded.pen.pos[0]) <= 3);
  assert.equal(largest.pen.rotation, expanded.pen.rotation);
  assert.ok(largest.pen.width >= recommendedGateWidth(largest));
  assert.ok(largest.sheep.every(({ personality }) => personality === 'normal'));
  const spawnRadius = sheepSpawnRadius(largest);
  for (const prop of largest.props) {
    const [x, z] = prop.pos;
    const propRadius = Math.max(...getPropPreviewFootprint(prop).map(([px, pz]) => Math.hypot(px - x, pz - z)));
    assert.ok(largest.sheep.every(({ pos: [sx, sz] }) => Math.hypot(sx - x, sz - z) > propRadius + spawnRadius));
  }
  for (const [index, name] of trials.entries()) {
    const level = getLevel(name);
    const scale = [1, 1.15, 1.75][index];
    const span = [1, 1.5, 2][index];
    const game = index ? start(level) : baseline;
    const { minX, maxX, minZ, maxZ } = game.terrain.bounds;
    const walls = 2 * WALL_INSET + WALL_THICKNESS;
    close(maxX - minX - walls, 92.15 * span);
    close(maxZ - minZ - walls, 58.15 * span);
    assert.equal(game.sheep.list.length, 12);
    assert.equal(game.flow.timeLeft, 180);
    const random = createLevelRandom(resolveLevelSeed(level), 12);
    for (const [i, animal] of game.sheep.list.entries()) {
      const original = baseline.sheep.list[i];
      const { model, position } = animal;
      assert.deepEqual([position.x, position.z], level.sheep[i].pos);
      close(model.scale.y, sampleSheepScale(random.sheep[i], level));
      close(model.scale.y, original.model.scale.y * scale);
      close(model.userData.contactBody.side, original.model.userData.contactBody.side * scale);
      close(model.userData.footprint.height, original.model.userData.footprint.height * scale);
      close(model.userData.back.length, original.model.userData.back.length * scale);
      assert.equal(animal.behaviorSeed, original.behaviorSeed);
      assert.equal(animal.animationSeed, original.animationSeed);
      for (const other of game.sheep.list.slice(0, i)) {
        assert.ok(position.distanceTo(other.position) > 2 * sheepSpawnRadius(level));
      }
    }
    game.camera = new PerspectiveCamera(75, 16 / 9, 0.1, 1000);
    createDogCamera(game);
    game.camera.updateMatrixWorld();
    for (const subject of [game.dog, game.pen, ...game.sheep.list]) {
      const p = subject.position.clone().project(game.camera);
      assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1);
    }
  }
});

test('invalid sizes are rejected and uniform sheep keep the same online world only for matching sizes', () => {
  for (const sheepScale of [0.79, 1.76, '1', null]) {
    assert.throws(() => parseLevel(JSON.stringify({ sheepScale })), /羊体型/);
  }
  for (const sizeVariation of [-0.01, 0.16, '0', null]) {
    assert.throws(() => parseLevel(JSON.stringify({ sizeVariation })), /个体差异/);
  }
  const level = { ...getLevel('party-colors'), sheepScale: 1.15, sizeVariation: 0 };
  const host = start(level);
  const guest = start(parseLevel(JSON.stringify(level)));
  assert.equal(worldHash(host), worldHash(guest));
  for (const { model } of host.sheep.list) {
    close(model.scale.y, 1.15);
    const marker = model.children.find(child => child.geometry?.type === 'TorusGeometry');
    close(marker.position.y * model.scale.y, model.userData.footprint.height + 0.115);
  }
  const hash = worldHash(guest);
  guest.sheep.list[0].model.userData.contactBody.side += 0.01;
  assert.notEqual(worldHash(guest), hash);
});

for (const sheepScale of [1.3, 1.75]) {
  test(`50 sheep at scale ${sheepScale} with maximum variation have distinct parking and gate clearance`, () => {
    const level = { sheepScale, sizeVariation: 0.15, sheep: Array(50),
      pen: { pos: [45, 0, 26], rotation: 37, width: 1.8 } };
    const bounds = getFieldBounds(level);
    const [layout] = createLevelPenLayouts(level, bounds);
    const body = sheepContactBody(sheepScale * 1.15, 1.06);
    assert.ok(layout.width - GATE_POST_WIDTH > body.side * 2);
    const slots = Array.from({ length: 50 }, (_, i) => layout.parking(i));
    for (const [i, [x, z]] of slots.entries()) {
      assert.ok(Math.abs(x) < bounds.maxX - WALL_INSET && Math.abs(z) < bounds.maxZ - WALL_INSET);
      for (const [sx, sz] of slots.slice(0, i)) assert.ok(Math.hypot(x - sx, z - sz) > 2 * body.front);
    }
  });
}

function driveLine(game, dt) {
  for (const sheep of game.sheep.list) sheep.model.rotation.y = 0;
  game.input.sprint = true;
  game.input.down = action => action === 'bark';
  for (let i = 0; i < 40 / dt && game.flow.state === 'playing'; i++) {
    const outside = game.sheep.list.filter(s => s.state !== 'penned');
    const tail = Math.min(...outside.map(s => s.position.z));
    game.input.move.y = game.dog.position.z < Math.min(-6, tail - 4) ? -1 : 0;
    tick(game, dt);
  }
  assert.equal(game.flow.state, 'victory');
  for (let n = 0; n < 12 / dt; n++) tick(game, dt);
  assert.ok(game.sheep.list.every(s => s.position.z > 3.35));
}

test('an enlarged flock at the minimum gate leaves the centre lane clear for the leader', () => {
  const game = start({ fieldScale: 1.5, sheepScale: 1.3, sizeVariation: 0.15, props: [],
    sheep: Array.from({ length: 12 }, (_, i) => ({ pos: [0, -0.25 - i * 2.6] })),
    dogStart: [0, -33], pen: { pos: [0, 0, 0], rotation: 0, width: 1.8 } });
  driveLine(game, 0.05);
});

test('an enlarged sheep can clear the outer end of a wing before turning into the lane', () => {
  const level = { fieldScale: 2, sheepScale: 1.3, sizeVariation: 0.15,
    sheep: Array.from({ length: 12 }, (_, i) => ({ pos: [0, -0.25 - i * 2.7] })),
    dogStart: [0, -34], pen: { pos: [0, 0, 0], rotation: 0, width: 1.8 } };
  driveLine(createGame(level.sheep, {
    fieldBounds: getFieldBounds(level), dogStart: level.dogStart, level, seed: 12345
  }), 1 / 60);
});

test('the largest custom flock can pass through the automatically widened minimum gate', () => {
  const game = start({ fieldScale: 2, sheepScale: 1.75, sizeVariation: 0.15, props: [],
    sheep: Array.from({ length: 12 }, (_, i) => ({ pos: [0, -0.25 - i * 3.8] })),
    dogStart: [0, -48.85], pen: { pos: [0, 0, 0], rotation: 0, width: 1.8 } });
  driveLine(game, 0.05);
});

for (const name of trials) {
  test(`${name}: all 12 sheep can be herded from their authored starts using movement and barks`, () => {
    const game = start(getLevel(name));
    const dog = game.dog.position;
    const gate = game.pen.position;
    const entries = new Set();
    game.events.on('sheep:penned', ({ id }) => entries.add(id));
    // Run behind the most distant straggler, then straighten the approach near the gate.
    for (let frame = 0; frame < 1200 && game.flow.state === 'playing'; frame++) {
      const outside = game.sheep.list.filter(s => s.state !== 'penned');
      outside.sort((a, b) => b.position.distanceToSquared(gate) - a.position.distanceToSquared(gate));
      const target = outside[0].position;
      let dx = target.x - gate.x;
      let dz = target.z - gate.z;
      if (Math.abs(dx) < 6 && dz < 6) { dx = 0; dz = 1; }
      const length = Math.hypot(dx, dz);
      const x = target.x + dx / length * 5 - dog.x;
      const z = target.z + dz / length * 5 - dog.z;
      const distance = Math.hypot(x, z);
      game.input.move.x = x / Math.max(distance, 2);
      game.input.move.y = -z / Math.max(distance, 2);
      game.input.sprint = distance > 4;
      game.input.down = action => action === 'bark' && distance < 1.4 && dz > 0;
      tick(game, 0.05);
    }
    assert.equal(game.flow.state, 'victory');
    assert.equal(entries.size, 12);
  });
}
