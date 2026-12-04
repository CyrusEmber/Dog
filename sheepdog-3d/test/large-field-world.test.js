import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { PerspectiveCamera, Scene } from 'three';
import { createDogCamera } from '../src/camera/camera.js';
import { createEventBus } from '../src/core/events.js';
import { createRandom } from '../src/core/random.js';
import { createTestDog } from '../test-fixtures/dog.js';
import { createSheepManager } from '../src/entities/sheep.js';
import { getLevel } from '../src/game/level-loader.js';
import { createStoneWallLayout, keepSpawnInsideStoneWall } from '../src/world/enclosure-layout.js';
import { FIELD_BOUNDS, getFieldBounds } from '../src/world/field.js';
import { createGrass } from '../src/world/grass.js';
import { createPen } from '../src/world/pen.js';
import { createProps } from '../src/world/props.js';
import { createTerrain } from '../src/world/terrain.js';
import { createTerrainHeights } from '../src/world/terrain-heights.js';

const level = getLevel('pasture-test-2');
const fieldBounds = getFieldBounds(level);
const bareSpot = [117, 56];
const context = {
  scene: new Scene(),
  fieldBounds,
  camera: new PerspectiveCamera(75, 16 / 9, 0.1, 1000),
  rng: createRandom(level.seed),
  events: createEventBus(),
  input: { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, sprint: true, pressed: () => false, down: () => false },
  params: {},
  quality: { name: 'high' },
  weather: { registerMaterial() {} }
};
const near = (actual, expected, tolerance = 1e-8) => assert(Math.abs(actual - expected) < tolerance,
  `expected ${actual} to be within ${tolerance} of ${expected}`);

before(async () => {
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {}
      })
    })
  };
  context.terrain = createTerrain(context);
  context.dog = createTestDog(context);
  context.sheep = createSheepManager(context, level.sheep);
  context.pen = createPen(context, level.pen);
  context.props = createProps(context, {
    ...level,
    bareGround: [{ points: [bareSpot], radius: 2 }]
  });
});

after(() => {
  delete globalThis.document;
});

test('the 50-sheep field triples the inside wall spans and shares terrain heights with the editor', () => {
  assert.equal(context.sheep.list.length, 50);
  assert.equal(getFieldBounds({}), FIELD_BOUNDS);
  assert.equal(getFieldBounds({ fieldScale: 1 }), FIELD_BOUNDS);
  const standard = createStoneWallLayout().segments;
  const large = context.pen.barriers.filter(({ kind }) => kind === 'stone');
  for (const [i, wall] of large.entries()) {
    const base = standard[i];
    const span = ({ x1, x2, z1, z2, thickness }) => Math.hypot(x2 - x1, z2 - z1) - thickness;
    near(span(wall), 3 * span(base));
  }
  const { terrain } = context;
  near(terrain.width, 280.30);
  near(terrain.depth, 178.30);
  const editorSurface = createTerrainHeights(createRandom(level.seed).fork(), fieldBounds);
  const { position } = terrain.mesh.geometry.attributes;
  for (const i of [0, 276, 12595, position.count - 1]) {
    const x = position.getX(i);
    const z = position.getZ(i);
    near(terrain.getHeightAt(x, z), position.getY(i), 1e-5);
    near(editorSurface.getHeightAt(x, z), position.getY(i), 1e-5);
  }
  const { maxX, maxZ } = fieldBounds;
  const scenery = context.scene.getObjectByName('hill').geometry.attributes.position;
  for (let i = 0; i < scenery.count; i++) {
    assert(Math.abs(scenery.getX(i)) >= maxX - 1e-4 || Math.abs(scenery.getZ(i)) >= maxZ - 1e-4);
  }
  const landscape = context.scene.getObjectByName('Surrounding landscape');
  const outside = landscape.geometry.attributes.position;
  near(outside.getX(0), position.getX(0));
  near(outside.getY(0), position.getY(0));
  near(outside.getZ(0), position.getZ(0));
  for (let i = 0; i < outside.count; i++) {
    assert(Math.abs(outside.getX(i)) >= maxX - 1e-4 || Math.abs(outside.getZ(i)) >= maxZ - 1e-4);
  }
});

test('the opening camera starts behind the dog and keeps the closest flock in view', () => {
  const { camera, sheep, dog, terrain } = context;
  dog.position.set(level.dogStart[0], terrain.getHeightAt(...level.dogStart) + 0.7, level.dogStart[1]);
  const dogCamera = createDogCamera(context);
  const closest = sheep.list.reduce((first, next) => first.position.distanceToSquared(dog.position) <
    next.position.distanceToSquared(dog.position) ? first : next);
  for (const frames of [0, 210, 100]) {
    for (let i = 0; i < frames; i++) dogCamera.update(1 / 60);
    camera.updateMatrixWorld();
    const sheepOnScreen = closest.position.clone().project(camera);
    const dogOnScreen = dog.position.clone().project(camera);
    assert(Math.abs(sheepOnScreen.x) < 1 && Math.abs(sheepOnScreen.y) < 1);
    assert(sheepOnScreen.y > dogOnScreen.y);
  }
});

test('the dog and sheep pass the old edge and are stopped by the resized wall', () => {
  const { dog, terrain, input, pen } = context;
  const east = pen.barriers.find(({ kind, x1, x2 }) => kind === 'stone' && x1 === x2 && x1 > 0);
  const innerEdge = east.x1 - east.thickness / 2;
  const [x, z] = keepSpawnInsideStoneWall([fieldBounds.maxX + 10, -42], fieldBounds, 1);
  near(x, innerEdge - 1);
  dog.position.set(45, terrain.getHeightAt(45, z) + 0.7, z);
  input.move.x = 1;
  for (let i = 0; i < 12 * 60; i++) dog.update(1 / 60);
  assert(dog.position.x > innerEdge - 1);
  assert(dog.position.x < innerEdge);
  assert(dog.speed < 0.01);

  const sheep = context.sheep.list[0];
  const startX = innerEdge - 1.2;
  dog.position.set(startX - 3, terrain.getHeightAt(startX - 3, z) + 0.7, z);
  sheep.position.set(startX, terrain.getHeightAt(startX, z), z);
  for (let i = 0; i < 30; i++) {
    context.sheep.update(1 / 60);
    assert(sheep.position.x < innerEdge);
  }
  assert(sheep.position.x > Math.max(startX + 0.15, FIELD_BOUNDS.maxX));
  near(sheep.position.y, terrain.getHeightAt(sheep.position.x, sheep.position.z));
});

test('expanded ground supports painted soil, grazing, and visible grass with trail effects', () => {
  const { terrain, camera, dog } = context;
  const [x, z] = bareSpot;
  const grassSpot = [x - 5, z];
  assert(terrain.cover.isCovered(x, z));
  assert(!terrain.cover.isCovered(...grassSpot));

  function pixel({ image }, [px, pz]) {
    const col = Math.floor((px - fieldBounds.minX) * image.width / terrain.width);
    const row = Math.floor((pz - fieldBounds.minZ) * image.height / terrain.depth);
    return row * image.width + col;
  }
  const { texture } = terrain.grazing;
  terrain.grazing.bite(...grassSpot);
  terrain.grazing.flush();
  assert(texture.image.data[pixel(texture, grassSpot)] < 255);

  const grass = createGrass(context);
  assert(grass.count < 1_000_000);
  camera.position.set(x, 5, z);
  dog.position.set(grassSpot[0], terrain.getHeightAt(...grassSpot), grassSpot[1]);
  grass.update(1 / 60);
  assert(grass.mesh.children.some(chunk => chunk.visible &&
    chunk.geometry.boundingBox.min.x > FIELD_BOUNDS.maxX));
  const trail = grass.trail.texture;
  assert(trail.image.data[pixel(trail, grassSpot) * 4 + 2] > 0);
});
