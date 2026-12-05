import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRandom } from '../src/core/random.js';
import { createEditor } from '../src/editor.js';
import {
  exportLevel, getLevel, getLevelNames, getLevelTitle, importLevelFile, loadLevel, loadPreviewLevel, parseLevel
} from '../src/game/level-loader.js';
import { levelUrl, shouldStartGame } from '../src/game/route.js';
import { createLevelPreview } from '../src/ui/level-preview.js';
import { createPenLayout, keepSpawnInsideStoneWall } from '../src/world/enclosure-layout.js';
import { FIELD_BOUNDS, getFieldBounds } from '../src/world/field.js';
import { createLevelRandom, resolveLevelSeed } from '../src/world/level-random.js';
import { defaultProps, getPropPreviewFootprint } from '../src/world/prop-layout.js';

const PRESET = 'pasture-test-2';
const MIXED_PRESET = 'sheep-personalities';
const STORE_PREFIX = 'sheepdog.level.';
const distance = ([x, z], [otherX, otherZ]) => Math.hypot(x - otherX, z - otherZ);
const noop = () => {};

function stubGlobal(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else delete globalThis[key];
  });
}

function fakeStorage(initial = []) {
  const data = new Map(initial);
  return {
    get length() { return data.size; },
    key: index => [...data.keys()][index],
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value)
  };
}

function fakeCanvas() {
  const handlers = new Map();
  const sheepCenters = [];
  const strokeColors = [];
  let ellipseX;
  let captured = false;
  const ctx = {
    beginPath: noop, arc: noop, moveTo: noop, lineTo: noop, stroke() { strokeColors.push(this.strokeStyle); },
    drawImage: noop, clearRect: noop, fillRect: noop, setLineDash: noop,
    strokeText: noop, fillText: noop, isPointInPath: () => false,
    createLinearGradient: () => ({ addColorStop: noop }),
    ellipse(x) { ellipseX = x; },
    fill() { if (this.fillStyle === '#fff9e4') sheepCenters.push(ellipseX); }
  };
  return {
    sheepCenters, strokeColors,
    clientWidth: 1000,
    clientHeight: 600,
    clientLeft: 1,
    clientTop: 1,
    style: { setProperty: noop },
    getContext: () => ctx,
    setAttribute: noop,
    getBoundingClientRect: () => ({ left: 80, top: 20 }),
    setPointerCapture: () => { captured = true; },
    hasPointerCapture: () => captured,
    addEventListener: (type, listener) => handlers.set(type, listener),
    click([x, z], bounds, button = 0) {
      const clientX = 81 + (x - bounds.minX) / (bounds.maxX - bounds.minX) * this.clientWidth;
      const clientY = 21 + (z - bounds.minZ) / (bounds.maxZ - bounds.minZ) * this.clientHeight;
      const event = { clientX, clientY, button, pointerId: 1 };
      handlers.get('pointerdown')(event);
      handlers.get('pointerup')(event);
      captured = false;
    }
  };
}

test('the test preset launches directly with 50 clear and spread-out starts', () => {
  const url = levelUrl('http://localhost/?menu=levels', PRESET);
  assert.equal(url.search, '?level=pasture-test-2');
  assert.equal(shouldStartGame(url.searchParams, false), true);
  const level = loadLevel(url.searchParams.get('level'));
  assert.equal(getLevelTitle(PRESET), '测试关卡2');
  assert.equal(level.fieldScale, 3);
  assert.deepEqual(level.pen, loadLevel('test').pen);
  assert.deepEqual(level.dogStart, loadLevel('test').dogStart);
  assert.equal(level.sheep.length, 50);
  assert.deepEqual(level, loadLevel(PRESET));
  const bounds = getFieldBounds(level);
  const pen = createPenLayout(level.pen, bounds, level.sheep.length);
  assert.deepEqual(pen.position, level.pen.pos);
  const rng = createRandom(level.seed);
  rng.fork(); // Terrain stream.
  for (const sheep of level.sheep) rng.fork();
  const props = defaultProps(bounds, pen.position, rng.fork());
  const obstacleRadius = props.map(prop => Math.max(...getPropPreviewFootprint(prop)
    .map(point => distance(point, prop.pos))));
  for (const [index, { pos, personality }] of level.sheep.entries()) {
    assert.equal(personality, 'normal');
    assert.deepEqual(keepSpawnInsideStoneWall(pos, bounds), pos);
    const [localX, localZ] = pen.toLocal(...pos);
    assert.ok(Math.abs(localX) > pen.halfWidth + 1 || localZ < -1 || localZ > pen.depth + 1);
    assert.ok(distance(pos, level.dogStart) > 2);
    assert.ok(level.sheep.slice(index + 1).every(sheep => distance(pos, sheep.pos) >= 2));
    assert.ok(props.every((prop, i) => distance(pos, prop.pos) > obstacleRadius[i] + 1));
  }
  assert.ok(level.sheep.filter(({ pos: [x, z] }) => Math.abs(x) > FIELD_BOUNDS.maxX ||
    Math.abs(z) > FIELD_BOUNDS.maxZ).length >= 30);
  for (const name of ['default', 'test']) {
    const oldLevel = loadLevel(name);
    assert.equal(oldLevel.sheep.length, 12);
    assert.equal(getFieldBounds(oldLevel), FIELD_BOUNDS);
  }
});

test('existing saves retain their data and can be distinguished from the preset', t => {
  const oldTest = JSON.stringify({ sheep: [{ pos: [8, 9] }] });
  const literalAlias = 'local:' + PRESET;
  const storage = fakeStorage([
    [STORE_PREFIX + 'test2', oldTest],
    [STORE_PREFIX + '测试关卡2', oldTest],
    [STORE_PREFIX + PRESET, oldTest],
    [STORE_PREFIX + literalAlias, JSON.stringify({ sheep: [] })]
  ]);
  stubGlobal(t, 'localStorage', storage);
  stubGlobal(t, 'document', { createElement: fakeCanvas });
  stubGlobal(t, 'Path2D', class { moveTo() {} lineTo() {} closePath() {} });
  const names = getLevelNames();
  assert.equal(names.filter(name => name === PRESET).length, 1);
  assert.equal(getLevel(PRESET).sheep.length, 50);
  assert.deepEqual(getLevel('test2').sheep, getLevel('测试关卡2').sheep);
  assert.equal(getLevelTitle('测试关卡2'), '测试关卡2（本地）');
  assert.equal(getLevel(literalAlias).sheep.length, 0);
  const oldPresetName = names.find(name => getLevelTitle(name) === PRESET);
  assert.deepEqual(getLevel(oldPresetName).sheep, getLevel('test2').sheep);

  const canvas = fakeCanvas();
  const editor = createEditor(canvas);
  editor.loadFrom(oldPresetName);
  canvas.click([12, 11], FIELD_BOUNDS);
  editor.saveAs(oldPresetName);
  assert.equal(storage.getItem(STORE_PREFIX + oldPresetName), null);
  assert.equal(getLevelNames().find(name => getLevelTitle(name) === PRESET), oldPresetName);
  assert.equal(getLevel(PRESET).sheep.length, 50);
  editor.loadFrom(literalAlias);
  assert.equal(editor.getLevelData().sheep.length, 0);
  canvas.click([1, 2], FIELD_BOUNDS);
  editor.saveAs(literalAlias);
  assert.deepEqual(getLevel(literalAlias).sheep.map(sheep => sheep.pos), [[1, 2]]);
  editor.loadFrom(oldPresetName);
  assert.deepEqual(editor.getLevelData().sheep.map(sheep => sheep.pos), [[8, 9], [12, 11]]);
  assert.throws(() => editor.saveAs(PRESET), /内置关卡/);
});

test('replacing a colored sheep keeps both save-as and game preview usable', t => {
  stubGlobal(t, 'document', { createElement: fakeCanvas });
  stubGlobal(t, 'Path2D', class { moveTo() {} lineTo() {} closePath() {} });
  stubGlobal(t, 'localStorage', fakeStorage());
  stubGlobal(t, 'sessionStorage', fakeStorage());
  stubGlobal(t, 'location', { href: 'http://localhost/editor.html' });
  let previewUrl;
  stubGlobal(t, 'window', { open(url) { previewUrl = new URL(url); return {}; } });

  const canvas = fakeCanvas();
  const editor = createEditor(canvas);
  editor.loadFrom('party-colors');
  assert.equal(editor.getSheepView().hasTeams, true);
  assert(canvas.strokeColors.includes('#e7534f'));
  assert(canvas.strokeColors.includes('#4598ff'));
  const level = editor.getLevelData();
  const { pos, team } = level.sheep.find(sheep => sheep.team === 'blue');
  const bounds = getFieldBounds(level);
  canvas.click(pos, bounds, 2);
  assert.equal(editor.getLevelData().sheep.length, level.sheep.length - 1);
  editor.setSheepTeam(team);
  canvas.click(pos, bounds);
  editor.saveAs('分羊行动-补羊');
  editor.preview();
  assert.equal(previewUrl.searchParams.get('preview'), '1');
  for (const result of [getLevel('分羊行动-补羊'), loadPreviewLevel()]) {
    assert.equal(result.sheep.length, level.sheep.length);
    assert.equal(result.sheep.at(-1).team, team);
  }
});

test('the host can import an exported level without overwriting an existing name', t => {
  const storage = fakeStorage([[STORE_PREFIX + '移植关卡', JSON.stringify({ sheep: [{ pos: [0, 0] }] })]]);
  stubGlobal(t, 'localStorage', storage);
  const json = exportLevel('party-colors');
  const name = importLevelFile('移植关卡.json', json);
  assert.equal(name, '移植关卡 (2)');
  assert(getLevelNames().includes(name));
  assert.deepEqual(getLevel(name), parseLevel(json));
  assert.deepEqual(getLevel('移植关卡').sheep, [{ pos: [0, 0] }]);
  assert.throws(() => importLevelFile('坏关卡.json', '{"sheep":false}'), /羊群格式无效/);
  assert(!getLevelNames().includes('坏关卡'));
});

test('authored and legacy level seeds use the original terrain, sheep, and prop streams', () => {
  const level = getLevel('party-colors');
  const seed = resolveLevelSeed(level);
  assert.equal(seed, level.seed);
  assert.equal(resolveLevelSeed(level, 0), 0);
  assert.equal(resolveLevelSeed(getLevel('test')), 123);
  const previous = createRandom(seed);
  const { root, terrain, sheep, props } = createLevelRandom(seed, level.sheep.length);
  assert.equal(terrain.seed, previous.fork().seed);
  for (const stream of sheep) assert.equal(stream.seed, previous.fork().seed);
  assert.equal(props.seed, previous.fork().seed);
  assert.equal(root.fork().seed, previous.fork().seed);
});

test('the editor and card use the full playable area and preserve edited bounds', t => {
  stubGlobal(t, 'document', { createElement: fakeCanvas });
  stubGlobal(t, 'Path2D', class { moveTo() {} lineTo() {} closePath() {} });
  stubGlobal(t, 'localStorage', fakeStorage());
  stubGlobal(t, 'sessionStorage', fakeStorage());
  stubGlobal(t, 'location', { href: 'http://localhost/editor.html?level=pasture-test-2' });
  let previewUrl;
  stubGlobal(t, 'window', { open(url) { previewUrl = new URL(url); return {}; } });

  const canvas = fakeCanvas();
  const output = {};
  const editor = createEditor(canvas, output);
  assert.equal(canvas.height, 496);
  editor.loadFrom(PRESET);
  const bounds = getFieldBounds(editor.getLevelData());
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  assert.equal(canvas.height, Math.round(canvas.width * depth / width));
  canvas.click([-124, 31], bounds, 2);
  assert.equal(editor.getLevelData().sheep.length, 49);
  canvas.click([-124, 31], bounds);
  assert.deepEqual(editor.getLevelData().sheep.at(-1), { pos: [-124, 31], personality: 'normal' });

  editor.setMode('dog');
  canvas.click([-95, -55], bounds);
  editor.setMode('pen');
  canvas.click([105, -54], bounds);
  editor.setMode('tree');
  canvas.click([120, -65], bounds);
  editor.setMode('select');
  canvas.click([120, -65], bounds);
  editor.editProps(props => props.setValue('x', 133));
  editor.setMode('soil');
  canvas.click([114, 72], bounds);

  const edited = editor.getLevelData();
  assert.equal(edited.fieldScale, 3);
  assert.deepEqual(edited.dogStart, [-95, -55]);
  assert.deepEqual(edited.pen.pos, [105, 0, -54]);
  assert.deepEqual(edited.props.at(-1).pos, [133, -65]);
  assert.ok(distance(edited.bareGround.at(-1).points[0], [114, 72]) < 1e-8);
  assert.deepEqual(parseLevel(output.value), edited);
  editor.saveAs('large-edited-regression');
  editor.preview();
  assert.equal(previewUrl.search, '?preview=1');
  assert.deepEqual(loadPreviewLevel(), edited);
  editor.loadFrom('test');
  assert.equal(canvas.height, 496);
  editor.loadFrom('large-edited-regression');
  assert.deepEqual(editor.getLevelData(), edited);
  editor.importFromJson(JSON.stringify(edited));
  assert.deepEqual(editor.getLevelData(), edited);
  assert.throws(() => parseLevel('{"fieldScale":4}'), /缩放倍率/);

  const card = createLevelPreview(getLevel(PRESET));
  assert.equal(card.sheepCenters.length, 50);
  assert.ok(new Set(card.sheepCenters).size >= 48);
});

test('the mixed personality preset keeps the default layout and legacy saves remain available', t => {
  const oldLevel = { sheep: [{ pos: [3, 4], personality: 'future', custom: { mark: true } }] };
  const literalAlias = 'local:' + MIXED_PRESET;
  stubGlobal(t, 'localStorage', fakeStorage([
    [STORE_PREFIX + MIXED_PRESET, JSON.stringify(oldLevel)],
    [STORE_PREFIX + literalAlias, JSON.stringify({ sheep: [] })]
  ]));
  const names = getLevelNames();
  assert.equal(names.filter(name => name === MIXED_PRESET).length, 1);
  assert.equal(getLevelTitle(MIXED_PRESET), '羊性格试验场');
  assert.deepEqual(getLevel(literalAlias + ':').sheep, oldLevel.sheep);
  assert.deepEqual(getLevel(literalAlias).sheep, []);

  const url = levelUrl('http://localhost/?menu=levels', MIXED_PRESET);
  assert.equal(url.search, '?level=sheep-personalities');
  assert.equal(shouldStartGame(url.searchParams, false), true);
  const mixed = loadLevel(MIXED_PRESET);
  const baseline = loadLevel('default');
  const { seed, ...layout } = mixed;
  assert.equal(seed, 12345);
  assert.deepEqual({ ...layout, sheep: layout.sheep.map(sheep => ({ ...sheep, personality: 'normal' })) }, baseline);
  assert.deepEqual(new Set(mixed.sheep.slice(-3).map(sheep => sheep.personality)), new Set(['normal', 'timid', 'foodie']));
  for (const [personality, count] of [['normal', 6], ['timid', 3], ['foodie', 3]]) {
    assert.equal(mixed.sheep.filter(sheep => sheep.personality === personality).length, count);
  }
});

test('individual sheep traits survive editing, placement, save-as, JSON and game preview', t => {
  stubGlobal(t, 'document', { createElement: fakeCanvas });
  stubGlobal(t, 'Path2D', class { moveTo() {} lineTo() {} closePath() {} });
  stubGlobal(t, 'localStorage', fakeStorage());
  stubGlobal(t, 'sessionStorage', fakeStorage());
  stubGlobal(t, 'location', { href: 'http://localhost/editor.html?level=sheep-personalities' });
  stubGlobal(t, 'window', { open: url => url.endsWith('/?preview=1') && {} });
  const output = {};
  const canvas = fakeCanvas();
  const editor = createEditor(canvas, output);

  editor.loadFrom(MIXED_PRESET);
  const original = editor.getLevelData();
  editor.setMode('sheep-edit');
  canvas.click(original.sheep[0].pos, FIELD_BOUNDS);
  assert.equal(editor.getSheepView().selected, 0);
  editor.editSheepPersonality('foodie');
  const expected = structuredClone(original);
  expected.sheep[0].personality = 'foodie';
  assert.deepEqual(editor.getLevelData(), expected);
  assert.deepEqual(getLevel(MIXED_PRESET), original);
  canvas.click(original.sheep[0].pos, FIELD_BOUNDS, 2);
  assert.equal(editor.getSheepView().selected, -1);
  editor.setMode('sheep');
  editor.setSheepPersonality('timid');
  canvas.click([16, 1], FIELD_BOUNDS);
  assert.deepEqual(editor.getLevelData().sheep.at(-1), { pos: [16, 1], personality: 'timid' });

  const edited = editor.getLevelData();
  const json = output.value;
  const copyName = 'mixed-traits-regression';
  editor.saveAs(copyName);
  editor.preview();
  assert.deepEqual(loadPreviewLevel(), edited);
  assert.deepEqual(parseLevel(json), edited);
  assert.deepEqual(parseLevel(exportLevel(copyName)), edited);
  editor.loadFrom('default');
  editor.loadFrom(copyName);
  assert.deepEqual(editor.getLevelData(), edited);
  editor.importFromJson(json);
  assert.deepEqual(editor.getLevelData(), edited);

  const legacy = {
    seed: 123, extra: 'keep',
    sheep: [
      { pos: [4, 4], notes: ['legacy'] },
      { pos: [4, 4], personality: 'future', notes: ['future'] }
    ]
  };
  editor.importFromJson(JSON.stringify(legacy));
  editor.setMode('sheep-edit');
  canvas.click([4, 4], FIELD_BOUNDS);
  assert.equal(editor.getSheepView().selected, 0);
  assert.equal(editor.getSheepView().sheep[0].personality, 'normal');
  editor.selectSheep(1);
  assert.equal(editor.getSheepView().sheep[1].unknown, true);
  assert.deepEqual(parseLevel(output.value), parseLevel(JSON.stringify(legacy)));
  editor.editSheepPersonality('normal');
  legacy.sheep[1].personality = 'normal';
  assert.deepEqual(parseLevel(output.value), parseLevel(JSON.stringify(legacy)));
});
