import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEditor } from '../src/editor.js';
import { getLevel, importLevelFile, loadPreviewLevel, parseLevel } from '../src/game/level-loader.js';
import { createLevelPenLayouts, keepSpawnInsideStoneWall } from '../src/world/enclosure-layout.js';
import { getFieldBounds } from '../src/world/field.js';
import { createLevelRandom } from '../src/world/level-random.js';
import { resolveLevelProps } from '../src/world/prop-layout.js';
import { sampleSheepScale, sheepSpawnRadius } from '../src/world/sheep-size.js';

const noop = () => {};

function stubGlobal(t, key, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else delete globalThis[key];
  });
}

function fakeCanvas() {
  const handlers = new Map();
  const markers = [];
  let arc;
  const context = {
    beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop, drawImage: noop,
    clearRect: noop, fillRect() { markers.length = 0; }, setLineDash: noop,
    arc(x, y, radius) { arc = { x, y, radius }; },
    fill() { if (this.fillStyle === '#fff9ea') markers.push(arc); }
  };
  return {
    getContext: () => context,
    style: { setProperty: noop },
    addEventListener: (event, listener) => handlers.set(event, listener),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    clientLeft: 0, clientTop: 0,
    get clientWidth() { return this.width; },
    get clientHeight() { return this.height; },
    markers,
    click([x, z], bounds, button = 0) {
      handlers.get('pointerdown')({
        clientX: (x - bounds.minX) * this.width / (bounds.maxX - bounds.minX),
        clientY: (z - bounds.minZ) * this.height / (bounds.maxZ - bounds.minZ),
        button
      });
    }
  };
}

function setup(t) {
  const storage = new Map();
  const fakeStore = {
    get length() { return storage.size; },
    key: index => [...storage.keys()][index],
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value)
  };
  stubGlobal(t, 'document', { createElement: fakeCanvas });
  stubGlobal(t, 'Path2D', class { moveTo() {} lineTo() {} closePath() {} });
  stubGlobal(t, 'localStorage', fakeStore);
  stubGlobal(t, 'sessionStorage', fakeStore);
  stubGlobal(t, 'location', { href: 'http://localhost/editor.html' });
  stubGlobal(t, 'window', { open: url => url.endsWith('/?preview=1') && {} });

  const canvas = fakeCanvas();
  const output = {};
  const editor = createEditor(canvas, output);
  return { canvas, editor, output };
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${actual} near ${expected}`);
}

test('custom scales, shrinking warnings and world coordinates survive exports, saves and preview', t => {
  const { canvas, editor, output } = setup(t);
  const level = {
    fieldScale: 3, seed: 22,
    sheep: [{ pos: [87, 46] }, { pos: [86, 47] }],
    dogStart: [75, -48],
    pen: { pos: [62, 0, -37], width: 2.3, rotation: 180 },
    props: [{ pos: [75, -52], type: 'hay', id: 'keep-me' }],
    bareGround: [{ points: [[82, -45]], radius: 1.2 }]
  };
  editor.importFromJson(JSON.stringify(level));
  const oldCanvasHeight = canvas.height;
  assert.equal(editor.getSizeView().clippedSheep, 0);
  assert.equal(editor.getSizeView().clippedProps, 0);
  editor.setSizeProp('fieldScale', 1.27);
  editor.setSizeProp('sheepScale', 1.75);
  editor.setSizeProp('sizeVariation', 0.12);
  const view = editor.getSizeView();
  assert.equal(view.clippedSheep, 2);
  assert.equal(view.clippedDog, true);
  assert.equal(view.clippedProps, 1);
  assert.equal(view.clippedPaint, true);
  assert.equal(view.gates[0].shifted, true);
  assert.equal(view.crowded, true);
  assert.notEqual(canvas.height, oldCanvasHeight);

  const expected = parseLevel(JSON.stringify({ ...level, fieldScale: 1.27, sheepScale: 1.75, sizeVariation: 0.12 }));
  assert.deepEqual(editor.getLevelData(), expected);
  assert.deepEqual(parseLevel(output.value), expected);
  editor.saveAs('custom-scale-editor-regression');
  editor.preview();
  assert.deepEqual(loadPreviewLevel(), expected);
  assert.deepEqual(getLevel('custom-scale-editor-regression'), expected);
  editor.loadFrom('custom-scale-editor-regression');
  editor.resetSheepSize();
  assert.deepEqual(editor.getLevelData(), parseLevel(JSON.stringify({ ...level, fieldScale: 1.27 })));
  assert.equal(editor.getSizeView().sheepScale, 1);
  assert.equal(editor.getSizeView().sizeVariation, 0.08);
});

test('the C pasture enables the backdrop and the editor preserves it through exports, saves and previews', t => {
  const { editor, output } = setup(t);
  assert.equal(editor.getBackdrop(), undefined);
  for (const name of ['default', 'pasture-b', 'pasture-test-2']) {
    assert.equal(Object.hasOwn(getLevel(name), 'backdrop'), false);
  }
  editor.loadFrom('pasture-c');
  assert.equal(editor.getBackdrop(), 'hay-farm');
  assert.equal(JSON.parse(output.value).backdrop, 'hay-farm');

  editor.importFromJson('{"seed":89}');
  const legacy = editor.getLevelData();
  editor.setBackdrop('hay-farm');
  const decorated = { ...legacy, backdrop: 'hay-farm' };
  assert.deepEqual(JSON.parse(output.value), decorated);
  editor.saveAs('custom-backdrop-editor-regression');
  editor.preview();
  assert.deepEqual(loadPreviewLevel(), decorated);
  editor.setBackdrop(undefined);
  assert.deepEqual(JSON.parse(output.value), legacy);
  editor.preview();
  assert.deepEqual(loadPreviewLevel(), legacy);
  editor.loadFrom('custom-backdrop-editor-regression');
  assert.deepEqual(editor.getLevelData(), decorated);
  editor.importFromJson(output.value);
  assert.equal(editor.getBackdrop(), 'hay-farm');
});

test('both level import paths reject unregistered backdrop values', t => {
  const { editor } = setup(t);
  const original = editor.getLevelData();
  for (const backdrop of ['', 'unknown', 'constructor', '__proto__', null, ['hay-farm']]) {
    const json = JSON.stringify({ backdrop });
    assert.throws(() => editor.importFromJson(json), /远景预设无效/);
    assert.throws(() => importLevelFile('bad-backdrop.json', json), /远景预设无效/);
  }
  assert.deepEqual(editor.getLevelData(), original);
});

test('shrinking warns about a rock crossing the wall even when its centre stays inside', t => {
  const { editor } = setup(t);
  editor.importFromJson(JSON.stringify({
    fieldScale: 1.5, sheep: [], props: [{ type: 'rock', size: 2, pos: [45.9, 0] }]
  }));
  const original = editor.getSizeView();
  close(original.playableWidth, 138.225);
  close(original.playableDepth, 87.225);
  assert.equal(original.clippedProps, 0);
  editor.setSizeProp('fieldScale', 1);
  const view = editor.getSizeView();
  close(view.playableWidth, 92.15);
  close(view.playableDepth, 58.15);
  assert.equal(view.clippedProps, 1);
});

test('the base pasture accepts 50 sheep and larger legacy flocks keep their existing capacity', t => {
  const { canvas, editor } = setup(t);
  const bounds = getFieldBounds(editor.getLevelData());
  for (let i = 0; i < 51; i++) canvas.click([i % 10 * 3 - 25, Math.floor(i / 10) * 3], bounds);
  assert.equal(editor.getSheepView().limit, 50);
  assert.equal(editor.getLevelData().sheep.length, 50);

  const sheep = Array.from({ length: 55 }, (_, i) => ({ pos: [i % 10 * 3 - 25, Math.floor(i / 10) * 3] }));
  editor.importFromJson(JSON.stringify({ sheep, props: [] }));
  assert.equal(editor.getSheepView().limit, 55);
  editor.setSizeProp('fieldScale', 2);
  assert.deepEqual(editor.getLevelData().sheep, sheep);
  assert.equal(editor.getSheepView().limit, 55);
});

test('sheep markers use the seeded sizes and new wall spawns use the gameplay clearance', t => {
  const { canvas, editor } = setup(t);
  editor.importFromJson(JSON.stringify({ sheep: [{ pos: [0, 0] }], seed: 89, props: [], sizeVariation: 0 }));
  const bounds = getFieldBounds(editor.getLevelData());
  const pixelsPerMeter = canvas.width / (bounds.maxX - bounds.minX);
  editor.setMode('sheep-edit');
  editor.setSizeProp('sheepScale', 0.8);
  close(canvas.markers[0].radius, 0.75 * 0.8 * pixelsPerMeter);
  canvas.click([1.2, 0], bounds);
  assert.equal(editor.getSheepView().selected, -1);
  editor.setSizeProp('sheepScale', 1.3);
  close(canvas.markers[0].radius, 0.75 * 1.3 * pixelsPerMeter);
  canvas.click([1.2, 0], bounds);
  assert.equal(editor.getSheepView().selected, 0);

  editor.setSizeProp('sizeVariation', 0.15);
  const level = editor.getLevelData();
  const rng = createLevelRandom(level.seed, level.sheep.length).sheep[0];
  close(canvas.markers[0].radius, 0.75 * sampleSheepScale(rng, level) * pixelsPerMeter);
  editor.setMode('sheep');
  const corner = [bounds.maxX, bounds.maxZ];
  canvas.click(corner, bounds);
  const position = keepSpawnInsideStoneWall(corner, bounds, sheepSpawnRadius(level));
  assert.deepEqual(editor.getLevelData().sheep.at(-1).pos, position);
  close(canvas.markers[1].x, (position[0] - bounds.minX) * pixelsPerMeter);
});

test('switching only the size profile refreshes editor radii, and resetting returns to legacy sizing', t => {
  const { canvas, editor } = setup(t);
  const base = { seed: 631, props: [], sizeVariation: .15, sheep: [{ pos: [0, 0], sizeClass: 'large' }] };
  editor.importFromJson(JSON.stringify(base));
  const old = canvas.markers[0].radius;
  editor.importFromJson(JSON.stringify({ ...base, sheepSizeProfile: 'campaign' }));
  assert.notEqual(canvas.markers[0].radius, old);
  editor.resetSheepSize();
  assert.equal(editor.getLevelData().sheepSizeProfile, undefined);
  editor.setSizeProp('sizeVariation', .15);
  close(canvas.markers[0].radius, old);
});

test('editing one sheep updates its marker and preserves its size class through save and preview', t => {
  const { canvas, editor, output } = setup(t);
  editor.importFromJson(JSON.stringify({ seed: 89, sheepScale: 1.75, props: [], sheep: [{ pos: [0, 0] }, { pos: [4, 0] }] }));
  const bounds = getFieldBounds(editor.getLevelData());
  const [adult, neighbor] = canvas.markers.map(marker => marker.radius);
  editor.setMode('sheep-edit');
  canvas.click([0, 0], bounds);
  assert.equal(editor.getSheepView().selected, 0);
  editor.editSheepSizeClass('lamb');

  const level = editor.getLevelData();
  const lamb = level.sheep[0];
  assert.equal(editor.getSheepView().sheep[0].sizeClass, 'lamb');
  assert.equal(JSON.parse(output.value).sheep[0].sizeClass, 'lamb');
  assert.ok(canvas.markers[0].radius < adult);
  close(canvas.markers[1].radius, neighbor);
  const rng = createLevelRandom(level.seed, level.sheep.length).sheep[0];
  close(canvas.markers[0].radius, 0.75 * sampleSheepScale(rng, level, lamb) * canvas.width / (bounds.maxX - bounds.minX));

  editor.saveAs('custom-sheep-size-class');
  editor.preview();
  assert.deepEqual(loadPreviewLevel().sheep, level.sheep);
  editor.editSheepSizeClass('');
  assert.equal(Object.hasOwn(editor.getLevelData().sheep[0], 'sizeClass'), false);
  close(canvas.markers[0].radius, adult);
  editor.loadFrom('custom-sheep-size-class');
  assert.deepEqual(editor.getLevelData().sheep, level.sheep);
});

test('adaptation widens only undersized colored gates and keeps implicit legacy props', t => {
  const { editor } = setup(t);
  const level = {
    seed: 98, sheepScale: 1.3, sizeVariation: 0.15,
    sheep: [{ pos: [0, 0], team: 'red' }, { pos: [3, 0], team: 'blue' }],
    pens: [
      { team: 'blue', pos: [23, 0, -14], width: 9, rotation: 180 },
      { team: 'red', pos: [-32, 0, -11], width: 1.8, rotation: 180 }
    ]
  };
  editor.importFromJson(JSON.stringify(level));
  const { gates, recommendedWidth } = editor.getSizeView();
  assert.equal(gates[1].width, 1.8);
  assert.ok(gates[1].effectiveWidth > gates[1].width);
  assert.ok(gates[1].effectiveWidth < recommendedWidth);
  const bounds = getFieldBounds(level);
  const penPosition = createLevelPenLayouts(level, bounds)[0].position;
  const implicitProps = resolveLevelProps(level, bounds, penPosition, createLevelRandom(level.seed, level.sheep.length).props);
  editor.adaptGateWidths();
  const adapted = editor.getLevelData();
  assert.deepEqual(adapted.pens, [level.pens[0], { ...level.pens[1], width: recommendedWidth }]);
  assert.deepEqual(adapted.sheep, level.sheep);
  assert.deepEqual(adapted.props, implicitProps);
  editor.setPenProp('width', 6.5, 'red');
  assert.deepEqual(editor.getLevelData().pens.map(({ width }) => width), [9, 6.5]);
});
