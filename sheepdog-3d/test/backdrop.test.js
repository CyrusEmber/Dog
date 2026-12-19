import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { createDogCamera } from '../src/camera/camera.js';
import { createChallengeLayout } from '../src/game/challenge-layout.js';
import { getLevel, parseLevel } from '../src/game/level-loader.js';
import { worldHash } from '../src/net/interpolation.js';
import { createWeatherSystem } from '../src/weather/weather.js';
import { createBackdrop } from '../src/world/backdrop.js';
import { getBackdropPreset, SHELF_END, SHELF_START } from '../src/world/backdrop-presets.js';
import { keepSpawnInsideStoneWall } from '../src/world/enclosure-layout.js';
import { getFieldBounds } from '../src/world/field.js';
import { createProps } from '../src/world/props.js';
import { createGame, installDocument, recordTrajectory, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

function start(level) {
  const game = createGame(level.sheep, {
    seed: level.seed ?? 123, useTerrain: true, fieldBounds: getFieldBounds(level), level, dogStart: level.dogStart
  });
  game.props = createProps(game, level);
  if (game.backdropPreset) game.backdrop = createBackdrop(game);
  game.camera = new PerspectiveCamera(75, 16 / 9, 0.1, 1000);
  game.input.look = { dx: 0, dy: 0 };
  game.scene.updateMatrixWorld();
  return game;
}

test('the backdrop is visual only, including in a shared world and seeded gameplay', () => {
  const level = getLevel('pasture-c');
  const farm = start(level);
  const plain = start({ ...level, backdrop: undefined });
  assert.ok(plain.scene.getObjectByName('hill'));
  assert.equal(farm.scene.getObjectByName('hill'), undefined);
  assert.equal(worldHash(farm), worldHash(plain));
  assert.equal(farm.rng(), plain.rng());
  assert.deepEqual(farm.terrain.cover.texture.image.data, plain.terrain.cover.texture.image.data);
  assert.deepEqual(recordTrajectory(farm, { frames: 125 }), recordTrajectory(plain, { frames: 125 }));
  for (const id of ['constructor', '__proto__', ['hay-farm'], { toString: null }, 'missing']) {
    assert.equal(getBackdropPreset(id), undefined);
  }
});

test('trees and the barn stay on the exterior terrace, out of reach of the long co-op camera', () => {
  const p = new Vector3();
  for (const fieldScale of [1, 1.75, 2, 3]) {
    const game = start({ ...getLevel('pasture-c'), fieldScale });
    const { maxX, maxZ } = game.fieldBounds;
    assert.equal(game.backdrop.length, 2);
    for (const mesh of game.backdrop) {
      assert.ok(mesh.material.userData.isWeatherMaterial);
      const { position, color } = mesh.geometry.attributes;
      assert.equal(color.count, position.count);
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        const outside = Math.max(Math.abs(p.x) - maxX, Math.abs(p.z) - maxZ);
        assert.ok(outside >= SHELF_START && outside <= SHELF_END);
        // At minimum co-op pitch the longest boom projects 25.2 m horizontally.
        if (p.y > 4) assert.ok(outside > 25.2, mesh.name);
      }
    }
  }
});

test('meadow farm buildings frame the pen in the overview and the normal dog camera', () => {
  const level = createChallengeLayout('party-meadow', getLevel('party-meadow'), 8);
  const game = start(level);
  const { camera, scene, pen, terrain } = game;
  const control = createDogCamera(game);
  const cottage = scene.getObjectByName('Farm cottage');
  const barn = scene.getObjectByName('Pasture barn');
  assert.ok(barn.position.x < pen.position.x && pen.position.x < cottage.position.x);
  assert.ok(terrain.cover.isCovered(pen.position.x, pen.position.z));
  assert.ok(terrain.cover.isCovered(-8.1, -19.3));
  for (const { points, radius } of level.bareGround) {
    for (const pos of points) assert.deepEqual(keepSpawnInsideStoneWall(pos, terrain.bounds, radius), pos);
  }
  assert.ok(pen.layout.segments.every(rail => Math.min(rail.z1, rail.z2) > terrain.bounds.minZ + 4.4));
  for (const frames of [0, 350]) {
    for (let i = 0; i < frames; i++) control.update(1 / 60);
    camera.updateMatrixWorld();
    for (const [mesh, y, z] of [[barn, 8, 0], [barn, 3, 8.6], [cottage, 6, 0], [cottage, 2.8, 3.6]]) {
      const point = mesh.localToWorld(new Vector3(0, y, z));
      const screen = point.clone().project(camera);
      assert.ok(Math.abs(screen.x) < .9 && Math.abs(screen.y) < .9 && Math.abs(screen.z) < 1);
      const ray = new Raycaster(camera.position, point.sub(camera.position).normalize());
      assert.equal(ray.intersectObjects(scene.children)[0].object, mesh);
    }
  }
});

test('the farmyard stays outside play and the closed gate still stops the dog', () => {
  const level = createChallengeLayout('party-meadow', getLevel('party-meadow'), 8, 'c');
  const farm = start(level);
  const plain = start({ ...level, backdrop: undefined });
  assert.equal(worldHash(farm), worldHash(plain));
  assert.deepEqual(farm.pen.barriers, plain.pen.barriers);
  assert.deepEqual(farm.terrain.cover.texture.image.data, plain.terrain.cover.texture.image.data);
  assert.throws(() => parseLevel(JSON.stringify({ bareGround: [{ radius: 1, points: [[0, 0]], worn: 'true' }] })), /裸土笔画/);
  assert.equal(farm.props.colliders.length, level.props.length);
  assert.ok(farm.scene.getObjectByName('Farmyard'));
  assert.ok(farm.scene.getObjectByName('Closed farm gate'));
  const p = new Vector3();
  const { maxX, maxZ } = farm.fieldBounds;
  for (const mesh of farm.backdrop) {
    assert.ok(mesh.material.userData.isWeatherMaterial);
    const { position, color } = mesh.geometry.attributes;
    assert.equal(position.count, color.count);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const outside = Math.max(Math.abs(p.x) - maxX, Math.abs(p.z) - maxZ);
      assert.ok(outside >= SHELF_START && outside <= SHELF_END, mesh.name);
      // The co-op camera can project 25.2 m, but climbs at a minimum
      // pitch of .45 rad. Nearer porch roofs must stay under the boom.
      assert.ok(outside > 25.2 || p.y < (outside + 1.925) * Math.tan(.45) + .35, mesh.name);
    }
  }
  const x = farm.backdropPreset.farmGateX;
  const wall = farm.pen.barriers.find(rail => rail.kind === 'stone' && rail.z1 === rail.z2 && rail.z1 < 0);
  const z = wall.z1 + 4;
  farm.dog.reset(new Vector3(x, farm.terrain.getHeightAt(x, z) + .7, z), Math.PI);
  farm.input.move.y = 1;
  farm.input.sprint = true;
  for (let i = 0; i < 105; i++) {
    farm.input.pressed = action => action === 'jump' && i === 18;
    tick(farm);
    assert.ok(farm.dog.position.z > wall.z1 + wall.thickness / 2);
  }
  assert.ok(farm.dog.position.z < wall.z1 + 1.5);
});

test('rain and snow land on the terrace while gameplay keeps its original ground', t => {
  const game = start(getLevel('pasture-c'));
  game.quality = { name: 'low' };
  const z = game.fieldBounds.minZ - 20;
  const y = game.backdropPreset.shelfHeight;
  assert.ok(game.terrain.getHeightAt(0, z) < y - 0.1);
  const weather = createWeatherSystem(game);
  const positions = type => game.scene.getObjectByProperty('type', type).geometry.attributes.position;
  weather.setWeather('rain');
  const rain = positions('LineSegments');
  rain.setXYZ(0, 0, y + 0.9, z);
  rain.setXYZ(1, 0, y - 0.1, z);
  weather.update(0);
  assert.ok(Math.abs(positions('Points').getY(0) - y) < 1e-6);
  assert.ok(rain.getY(1) > y);

  t.mock.method(document, 'createElement', () => ({
    getContext: () => ({ fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} })
  }));
  weather.setWeather('snow');
  const flakes = positions('Points');
  flakes.setXYZ(0, 0, y - 0.1, z);
  weather.update(0);
  assert.ok(flakes.getY(0) > y);
  weather.setWeather('clear');
});

test('the roof and door remain in view from the opening and follow cameras', () => {
  const game = start(getLevel('pasture-c'));
  const { camera, scene } = game;
  const control = createDogCamera(game);
  const barn = scene.getObjectByName('Pasture barn');
  for (const frames of [0, 350]) {
    for (let i = 0; i < frames; i++) control.update(1 / 60);
    camera.updateMatrixWorld();
    for (const local of [[0, 11.8, 0], [0, 3, 8.8]]) {
      const point = barn.localToWorld(new Vector3(...local));
      const screen = point.clone().project(camera);
      assert.ok(screen.x < -0.15 && screen.x > -0.9 && Math.abs(screen.y) < 0.9 && Math.abs(screen.z) < 1);
      const ray = new Raycaster(camera.position, point.sub(camera.position).normalize());
      assert.equal(ray.intersectObjects(scene.children)[0].object, barn);
    }
  }
});

test('looking back at the flock from the wall keeps a low camera above the exterior slope', () => {
  const game = start(getLevel('pasture-c'));
  const { camera, dog, terrain, scene } = game;
  const ground = scene.getObjectByName('Surrounding landscape');
  const z = terrain.bounds.minZ + 2.7;
  for (const x of [-35, 0, 25, 58]) {
    dog.position.set(x, terrain.getHeightAt(x, z) + 0.7, z);
    const control = createDogCamera(game);
    for (let i = 0; i < 100; i++) {
      game.input.look.dx = i === 55 ? control.yaw - Math.PI : 0;
      game.input.look.dy = -1;
      control.update(0.05);
    }
    const origin = camera.position.clone();
    origin.y = 50;
    const ray = new Raycaster(origin, new Vector3(0, -1, 0));
    const [hit] = ray.intersectObjects([ground, terrain.mesh]);
    assert.ok(hit && camera.position.y > hit.point.y + 0.4);
  }
});
