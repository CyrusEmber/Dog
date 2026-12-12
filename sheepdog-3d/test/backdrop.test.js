import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { createDogCamera } from '../src/camera/camera.js';
import { getLevel } from '../src/game/level-loader.js';
import { worldHash } from '../src/net/interpolation.js';
import { createWeatherSystem } from '../src/weather/weather.js';
import { createBackdrop } from '../src/world/backdrop.js';
import { getBackdropPreset, SHELF_END, SHELF_START } from '../src/world/backdrop-presets.js';
import { getFieldBounds } from '../src/world/field.js';
import { createProps } from '../src/world/props.js';
import { createGame, installDocument, recordTrajectory, removeDocument } from './game-harness.js';

before(installDocument);
after(removeDocument);

function start(level) {
  const game = createGame(level.sheep, {
    seed: 123, useTerrain: true, fieldBounds: getFieldBounds(level), level, dogStart: level.dogStart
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
