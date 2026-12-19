import assert from 'node:assert/strict';
import test from 'node:test';
import { CAMPAIGN } from '../src/game/campaign.js';
import { PerspectiveCamera, Vector3 } from 'three';
import { createDogCamera } from '../src/camera/camera.js';
import { createEventBus } from '../src/core/events.js';
import { bearing, createMapProjection, createNavigation } from '../src/ui/hud-navigation.js';
import { createLevelPenLayouts } from '../src/world/enclosure-layout.js';
import { getFieldBounds } from '../src/world/field.js';

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${actual} to be close to ${expected}`);
}

test('the full pasture fits the map at each supported field scale', () => {
  for (const fieldScale of [1, 1.5, 2, 3]) {
    const { minX, maxX, minZ, maxZ } = getFieldBounds({ fieldScale });
    const map = createMapProjection({ minX, maxX, minZ, maxZ });
    const west = map.x(minX);
    const east = map.x(maxX);
    const north = map.y(minZ);
    const south = map.y(maxZ);

    assert.ok(0 < west && west < east && east < 216);
    assert.ok(0 < north && north < south && south < 144);
    near(west + east, 216);
    near(north + south, 144);
    near((east - west) / (maxX - minX), map.scale);
    near((south - north) / (maxZ - minZ), map.scale);
  }
});

test('the map keeps the color pens west and east and the bridge pen across the river', () => {
  const colors = CAMPAIGN['party-colors'];
  const colorBounds = getFieldBounds(colors);
  const colorMap = createMapProjection(colorBounds);
  const [red, blue] = createLevelPenLayouts(colors, colorBounds);
  assert.equal(red.team, 'red');
  assert.equal(blue.team, 'blue');
  assert.ok(colorMap.x(red.position[0]) < colorMap.x(blue.position[0]));

  const bridge = CAMPAIGN['party-bridge'];
  const bridgeBounds = getFieldBounds(bridge);
  const map = createMapProjection(bridgeBounds);
  const [pen] = createLevelPenLayouts(bridge, bridgeBounds);
  const [gateX, gateZ] = pen.toWorld(0, 0);
  const [, insideZ] = pen.toWorld(0, pen.depth);
  const { bridgeX, z: riverZ, width } = bridge.river;

  near(map.x(gateX), map.x(bridgeX));
  assert.ok(map.y(insideZ) < map.y(gateZ));
  assert.ok(map.y(gateZ) < map.y(riverZ - width / 2));
  assert.ok(map.y(riverZ + width / 2) < map.y(bridge.dogStart[1]));
});

test('camera bearings match the map axes and rotate clockwise from north', () => {
  for (const [x, z, angle] of [
    [0, -1, 0],
    [2, 0, Math.PI / 2],
    [0, 1, Math.PI],
    [-1, 0, -Math.PI / 2],
    [1, -1, Math.PI / 4],
    [-1, 1, -3 * Math.PI / 4]
  ]) {
    const actual = bearing(x, z);
    near(Math.sin(actual), Math.sin(angle));
    near(Math.cos(actual), Math.cos(angle));
  }
});

function recordingCanvas() {
  const ctx = {
    dots: [], rectangles: [], labels: [],
    scale() {}, save() {}, restore() {}, beginPath() {}, closePath() {},
    fill() {}, stroke() {}, moveTo(x, y) { this.lastMove = [x, y]; }, lineTo() {},
    translate(x, y) { this.origin = [x, y]; },
    rotate(angle) { this.angle = angle; },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    clearRect() { this.dots.length = this.labels.length = 0; },
    fillText(text, x) { this.labels.push([text, x]); },
    fillRect(...rect) { this.rectangles.push(rect); },
    arc(x, y, r, a, b) {
      if (b - a === Math.PI * 2) this.dots.push([x, y, r]);
      else this.cone = (a + b) / 2;
    }
  };
  return { ctx, getContext: () => ctx };
}

test('map paints the bridge once, tracks active dogs and loose sheep, and shares the compass heading', () => {
  const level = CAMPAIGN['party-bridge'];
  const fieldBounds = getFieldBounds(level);
  const map = createMapProjection(fieldBounds);
  const camera = new PerspectiveCamera(75, 16 / 9);
  const dog = { id: 2, position: new Vector3(0, 0, 24) };
  const partner = { id: 0, position: new Vector3(-9, 0, 6) };
  const animal = { position: new Vector3(2, 0, 8) };
  const field = recordingCanvas(), markers = recordingCanvas(), bearings = recordingCanvas();
  const layers = { '#hud-field': field, '#hud-markers': markers, '#hud-bearings': bearings };
  const update = createNavigation({ querySelector: key => layers[key] }, {
    camera, fieldBounds, dog, dogs: [partner, dog], sheep: { list: [animal] },
    pen: { layouts: createLevelPenLayouts(level, fieldBounds) }, partyTerrain: { river: level.river }
  });
  const { bridgeX, bridgeWidth, z, width } = level.river;
  const rects = field.ctx.rectangles;
  assert.ok(rects.some(([left, top, span, depth]) => left === map.x(bridgeX - bridgeWidth / 2)
    && span === bridgeWidth * map.scale && top <= map.y(z - width / 2) && top + depth >= map.y(z + width / 2)));
  const staticCount = rects.length;
  update();
  assert.deepEqual(markers.ctx.dots.map(([x, y]) => [x, y]),
    [[map.x(2), map.y(8)], [map.x(-9), map.y(6)], [map.x(0), map.y(24)]]);
  const normalRadius = markers.ctx.dots[1][2];
  near(markers.ctx.angle, 0);
  assert.ok(bearings.ctx.labels.some(([label, x]) => label === 'N' && x === 180));
  animal.state = 'penned';
  partner.position.copy(dog.position);
  update();
  assert.equal(markers.ctx.dots.length, 2);
  assert.ok(markers.ctx.dots[0][2] > normalRadius);
  partner.inactive = true;
  camera.lookAt(10, -6, 0);
  update();
  assert.equal(rects.length, staticCount);
  assert.deepEqual(markers.ctx.dots.map(([x, y]) => [x, y]), [[map.x(0), map.y(24)]]);
  near(markers.ctx.angle, Math.PI / 2);
  near(bearings.ctx.labels.find(([label]) => label === 'E')[1], 180);
});

test('victory gently frames the last visible gate without turning around or carrying over on restart', () => {
  const camera = new PerspectiveCamera(75, 16 / 9, .1, 1000);
  const events = createEventBus();
  const context = { camera, dog: { position: new Vector3() }, sheep: { list: [] }, events, celebrating: true };
  const control = createDogCamera(context);
  const start = camera.position.clone();
  const entry = pos => events.emit('pasture:entry', { final: true, pos });
  entry(new Vector3(0, 0, 30));
  control.update(.5);
  assert.deepEqual(camera.position, start);
  entry(new Vector3(1, 0, -7));
  control.update(.42);
  near(camera.position.y, start.y + 1.35 / 2);
  control.update(.7);
  near(camera.position.y, start.y + 1.35);
  assert.ok(camera.getWorldDirection(new Vector3()).x > 0);
  control.restartIntro();
  control.update(.5);
  assert.deepEqual(camera.position, start);
});

test('the orbit camera turns the map pointer while the dog stands still, then its pivot follows movement', () => {
  const camera = new PerspectiveCamera(75, 16 / 9, .1, 1000);
  const context = {
    camera, dog: { position: new Vector3(5, .7, 7), speed: 0, yaw: 0 },
    fieldBounds: getFieldBounds({ fieldScale: 2 }), sheep: { list: [] }, input: { look: { dx: 0, dy: 0 } }
  };
  const map = createMapProjection(context.fieldBounds);
  const control = createDogCamera(context);
  const markers = recordingCanvas(), bearings = recordingCanvas();
  const layers = { '#hud-field': recordingCanvas(), '#hud-markers': markers, '#hud-bearings': bearings };
  const update = createNavigation({ querySelector: key => layers[key] }, context);
  for (let i = 0; i < 350; i++) control.update(1 / 60);
  for (const [i, label] of ['N', 'E', 'S', 'W', 'N'].entries()) {
    context.input.look.dx = i ? Math.PI / 2 : 0;
    control.update(1 / 60);
    update();
    near(Math.cos(markers.ctx.angle), Math.cos(i * Math.PI / 2));
    near(Math.sin(markers.ctx.angle), Math.sin(i * Math.PI / 2));
    near(markers.ctx.cone, markers.ctx.angle - Math.PI / 2);
    near(bearings.ctx.labels.find(([name]) => name === label)[1], 180);
    assert.deepEqual(markers.ctx.origin, [map.x(5), map.y(7)]);
  }
  context.dog.position.set(9, .7, -3);
  context.input.look.dx = 0;
  control.update(1 / 60);
  update();
  assert.deepEqual(markers.ctx.origin, [map.x(9), map.y(-3)]);
  assert.deepEqual(markers.ctx.lastMove, [0, -13]);
  context.dog.position.z = context.fieldBounds.minZ + 3;
  update();
  const [, tipY] = markers.ctx.lastMove;
  assert.ok(tipY < -5 && markers.ctx.origin[1] + tipY >= 2);
});

test('navigation can be hidden without failing HUD creation if 2D canvas is unavailable', () => {
  const elements = { '#hud-map': {}, '#hud-compass': {} };
  const root = { querySelector: name => elements[name] ?? { getContext: () => null } };
  assert.equal(createNavigation(root, { camera: new PerspectiveCamera(), fieldBounds: getFieldBounds() }), undefined);
  assert.equal(elements['#hud-map'].hidden, true);
  assert.equal(elements['#hud-compass'].hidden, true);
});
