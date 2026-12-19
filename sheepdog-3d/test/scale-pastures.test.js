import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PerspectiveCamera } from 'three';
import { createDogCamera } from '../src/camera/camera.js';
import { clearObstacleSpawns } from '../src/entities/animal-contact.js';
import { BARK_CHARGE_TIME } from '../src/entities/bark.js';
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
  assert.equal(dogDistance(largest).filter(distance => distance < 24).length, 5);
  assert.ok(Math.max(...dogDistance(largest)) > 40);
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
    close(level.sheepScale ?? 1, scale);
    const random = createLevelRandom(resolveLevelSeed(level), 12);
    for (const [i, animal] of game.sheep.list.entries()) {
      const original = baseline.sheep.list[i];
      const { model, position } = animal;
      assert.deepEqual([position.x, position.z], level.sheep[i].pos);
      close(model.scale.y, sampleSheepScale(random.sheep[i], level, level.sheep[i]));
      const ratio = model.scale.y / original.model.scale.y;
      if (name !== 'pasture-c') close(ratio, scale);
      close(model.userData.contactBody.side, original.model.userData.contactBody.side * ratio);
      close(model.userData.footprint.height, original.model.userData.footprint.height * ratio);
      close(model.userData.back.length, original.model.userData.back.length * ratio);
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

test('C pasture has four loose groups and each lamb starts near an adult', () => {
  const level = getLevel('pasture-c');
  const ranges = { small: [1.55, 1.71], medium: [1.7, 1.85], large: [1.84, 1.95], lamb: [.95, 1.15] };
  const counts = { small: 0, medium: 0, large: 0, lamb: 0 };
  const [gate] = createLevelPenLayouts(level, getFieldBounds(level));
  const distance = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1]);
  const unseen = new Set(level.sheep);
  const groups = [];
  for (const first of unseen) {
    const group = [first];
    unseen.delete(first);
    for (const animal of group) {
      for (const other of unseen) {
        if (distance(animal, other) < 8) {
          group.push(other);
          unseen.delete(other);
        }
      }
    }
    groups.push(group.length);
  }
  assert.deepEqual(groups.sort(), [1, 2, 4, 5]);
  for (const entry of level.sheep) {
    const [x, z] = gate.toLocal(...entry.pos);
    assert.ok(Math.abs(x) > gate.halfWidth + 2 || z < -5 || z > gate.depth + 2);
    counts[entry.sizeClass]++;
    if (entry.sizeClass === 'lamb') {
      assert.ok(level.sheep.some(other => other.sizeClass !== 'lamb' && distance(entry, other) < 6));
    }
  }
  assert.deepEqual(counts, { small: 3, medium: 5, large: 2, lamb: 2 });
  for (const seed of [1, 123, 321, 937]) {
    const streams = createLevelRandom(seed, level.sheep.length);
    for (const [i, entry] of level.sheep.entries()) {
      const [min, max] = ranges[entry.sizeClass];
      const scale = sampleSheepScale(streams.sheep[i], level, entry);
      assert.ok(scale >= min && scale <= max);
    }
  }
});

test('C pasture keeps the central approach open and all prop clusters editable', () => {
  const level = getLevel('pasture-c');
  const rocks = level.props.filter(p => p.type.startsWith('rock'));
  const hay = level.props.filter(p => p.type === 'hay');
  const groups = props => new Set(props.map(p => p.group ?? p.id)).size;
  assert.equal(groups(rocks), 5);
  assert.equal(groups(hay), 4);
  const [gate] = createLevelPenLayouts(level, getFieldBounds(level));
  for (const prop of level.props) {
    for (const point of getPropPreviewFootprint(prop)) {
      const [x, z] = gate.toLocal(...point);
      assert.ok(Math.abs(x) > 7 || z < -32 || z > gate.depth + 1);
    }
  }
  assert.equal(worldHash(start(level)), worldHash(start(parseLevel(JSON.stringify(level)))));
});

test('invalid sizes are rejected and uniform sheep keep the same online world only for matching sizes', () => {
  for (const sheepScale of [0.79, 1.76, '1', null]) {
    assert.throws(() => parseLevel(JSON.stringify({ sheepScale })), /羊体型/);
  }
  for (const sizeVariation of [-0.01, 0.16, '0', null]) {
    assert.throws(() => parseLevel(JSON.stringify({ sizeVariation })), /个体差异/);
  }
  for (const sizeClass of [null, 'constructor', '__proto__', 'tiny', ['lamb']]) {
    assert.throws(() => parseLevel(JSON.stringify({ sheep: [{ pos: [0, 0], sizeClass }] })), /体型类别/);
  }
  const preset = getLevel('party-colors');
  const level = { ...preset, sheep: preset.sheep.map(({ sizeClass, ...entry }) => entry), sheepScale: 1.15, sizeVariation: 0 };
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

function repeatBark(input, holdFrames, releaseFrames) {
  let framesLeft = 0;
  let held = false;
  input.down = action => action === 'bark' && held;
  return ready => {
    if (framesLeft === 0 && ready) framesLeft = holdFrames + releaseFrames;
    held = framesLeft > releaseFrames;
    if (framesLeft > 0) framesLeft--;
  };
}

function driveLine(game, dt, { hold = .65, release = dt } = {}) {
  for (const sheep of game.sheep.list) sheep.model.rotation.y = 0;
  game.input.sprint = true;
  const bark = repeatBark(game.input, Math.round(hold / dt), Math.round(release / dt));
  for (let i = 0; i < 40 / dt && game.flow.state === 'playing'; i++) {
    const outside = game.sheep.list.filter(s => s.state !== 'penned');
    const tail = Math.min(...outside.map(s => s.position.z));
    game.input.move.y = game.dog.position.z < Math.min(-6, tail - 4) ? -1 : 0;
    bark(true);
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

test('a broad sheep can turn in from beside the right wing of the wide pasture gate', () => {
  const level = { ...getLevel('pasture-c'), props: [], dogStart: [28.86, .63],
    sheep: [{ pos: [28.86, -4.37], sizeClass: 'large' }] };
  const game = start(level);
  game.sheep.list[0].model.rotation.y = -1.49;
  for (let i = 0; i < 90 && game.flow.state === 'playing'; i++) {
    game.input.move.y = i >= 10 && game.dog.position.z > -3 ? 1 : 0;
    tick(game, .05);
  }
  assert.equal(game.flow.state, 'victory');
});

test('the largest custom flock can pass through the automatically widened minimum gate', () => {
  const game = start({ fieldScale: 2, sheepScale: 1.75, sizeVariation: 0.15, props: [],
    sheep: Array.from({ length: 12 }, (_, i) => ({ pos: [0, -0.25 - i * 3.8] })),
    dogStart: [0, -48.85], pen: { pos: [0, 0, 0], rotation: 0, width: 1.8 } });
  driveLine(game, 0.05, { hold: BARK_CHARGE_TIME, release: .2 });
});

for (const name of trials) {
  test(`${name}: all 12 sheep can be herded from their authored starts using movement and barks`, () => {
    const game = start(getLevel(name));
    const dog = game.dog.position;
    const gate = game.pen.position;
    const entries = new Set();
    game.events.on('sheep:penned', ({ id }) => entries.add(id));
    const dt = .05;
    const bark = repeatBark(game.input, Math.round(.2 / dt), Math.round(.4 / dt));
    let remaining = (name === 'pasture-c' ? game.flow.timeLeft : 60) / dt;
    function moveTo(px, pz, circling, canBark) {
      assert.ok(remaining-- > 0, `Time limit reached with ${entries.size}/12 penned`);
      const x = px - dog.x;
      const z = pz - dog.z;
      const distance = Math.hypot(x, z);
      game.input.move.x = x / Math.max(distance, 2);
      game.input.move.y = -z / Math.max(distance, 2);
      game.input.sprint = circling || distance > 4;
      bark(canBark && distance < 1.4);
      tick(game, dt);
      return distance;
    }
    function circle(points) {
      for (const [x, z] of points) {
        while (game.flow.state === 'playing' && moveTo(x, z, true, false) >= 1) {}
      }
    }
    function herd(ids) {
      const lastSweep = name === 'pasture-c' && !ids;
      while (game.flow.state === 'playing') {
        const outside = game.sheep.list.filter(s => s.state !== 'penned' && (!ids || ids.includes(s.id)));
        if (!outside.length) return;
        outside.sort((a, b) => b.position.distanceToSquared(gate) - a.position.distanceToSquared(gate));
        const target = outside[0].position;
        let dx = target.x - gate.x;
        let dz = target.z - gate.z;
        // Sweep down the outside of the west fence before turning toward the gate.
        if (lastSweep && Math.abs(dx) > 11 && dz < 0) { dx = Math.sign(dx) * .1; dz = -1; }
        else if (lastSweep && outside.length === 1 && Math.abs(dx) > 3 && dz < 6) dz = 0;
        else if (Math.abs(dx) < 6 && dz < 6) { dx = 0; dz = 1; }
        const length = Math.hypot(dx, dz);
        moveTo(target.x + dx / length * 5, target.z + dz / length * 5, false, dz > 0);
      }
    }
    if (name === 'pasture-c') {
      // Take the closest group, circle the bales for the eastern pair, then
      // collect the lone sheep north of the gate and the western flock.
      herd([0, 1, 2, 3, 4]);
      circle([[35, 5], [49, 11], [57, -3], [54, -15], [43, -13]]);
      herd([9, 10]);
      circle([[16, -3], [0, -8], [-7, -21], [0, -32], [10, -24], [8, -17]]);
      herd([11]);
      circle([[10, -3], [1, -16], [-14, -15], [-22, -8]]);
    }
    herd();
    assert.equal(game.flow.state, 'victory');
    assert.equal(entries.size, 12);
  });
}
