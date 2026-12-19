import { getBackdropPreset } from '../world/backdrop-presets.js';
import { defaultObstacleProps, largePastureProps, PROP_TYPES } from '../world/prop-layout.js';
import { DEFAULT_PEN } from '../world/enclosure-layout.js';
import { recommendedGateWidth, SHEEP_SIZE_LABELS } from '../world/sheep-size.js';
import { CAMPAIGN, LESSONS } from './campaign.js';

const PASTURE_TEST_2 = 'pasture-test-2';
const SHEEP_PERSONALITIES = 'sheep-personalities';
const PRESET_TITLES = new Map([
  ['default', 'A · 原版草场'],
  ['pasture-b', 'B · 开阔草场'],
  ['pasture-c', 'C · 辽阔草场'],
  [PASTURE_TEST_2, '测试关卡2'],
  [SHEEP_PERSONALITIES, '羊性格试验场'],
  ...Object.entries({ ...LESSONS, ...CAMPAIGN }).map(([name, level]) => [name, level.title])
]);
const TEST_START = { pen: { pos: [35, 0, -25], width: 3.5, rotation: 45 }, dogStart: [-5, -5] };
const DEFAULT_LEVEL = {
  sheep: [1, 3.6, 6.2, 8.8].flatMap(z => [15.6, 18, 20.4].map(x => ({
    pos: [x, z], personality: 'normal'
  }))),
  pen: DEFAULT_PEN,
  dogStart: [18, 22],
  props: defaultObstacleProps()
};

function openPasture(sheepScale, fieldScale) {
  return {
    sheepScale, fieldScale,
    sheep: [7, 10, 13, 16].flatMap(z => [15.2, 18, 20.8].map(x => ({
      pos: [x, z], personality: 'normal'
    }))),
    dogStart: [18, 28],
    pen: { ...DEFAULT_PEN, pos: [26, 0, -9] },
    props: defaultObstacleProps().map(prop => prop.type === 'tree'
      ? { ...prop, pos: prop.pos.map(n => n * fieldScale) }
      : prop)
  };
}

function largeSheepPasture() {
  const level = { fieldScale: 2, sheepScale: 1.75, sizeVariation: .114 };
  // Keep a lamb near an adult in each of the two larger groups. The open
  // ground between groups gives the dog room to circle behind them.
  const flocks = [
    [[14.1, 13.6, 'large'], [18.4, 16.7, 'lamb'], [22.9, 15.4, 'medium'],
      [20.2, 10.4, 'small'], [15.1, 9.6, 'medium']],
    [[-7.5, 2.3, 'medium'], [-3.8, -1.9, 'large'], [-9.4, -3.4, 'small'], [-12.2, 1.3, 'lamb']],
    [[37.8, 1.6, 'medium'], [42.5, -.6, 'small']],
    [[4, -16.8, 'medium']]
  ];
  return {
    ...level,
    backdrop: 'hay-farm',
    sheep: flocks.flat().map(([x, z, sizeClass]) => ({ pos: [x, z], sizeClass, personality: 'normal' })),
    dogStart: [17.5, 28],
    pen: { ...DEFAULT_PEN, pos: [24, 0, -9], width: Math.max(6, recommendedGateWidth(level)) },
    props: largePastureProps(level.fieldScale)
  };
}

const MIXED_PERSONALITIES = [
  'normal', 'timid', 'foodie',
  'foodie', 'normal', 'normal',
  'normal', 'normal', 'timid',
  'timid', 'foodie', 'normal'
];

const LEVELS = {
  default: DEFAULT_LEVEL,
  'pasture-b': openPasture(1.15, 1.5),
  'pasture-c': largeSheepPasture(),

  test: {
    sheep: [
      { pos: [5, 5], personality: 'normal' },
      { pos: [8, 5], personality: 'normal' },
      { pos: [5, 8], personality: 'normal' },
      { pos: [15, 10], personality: 'normal' },
      { pos: [18, 12], personality: 'normal' },
      { pos: [25, 8], personality: 'normal' },
      { pos: [28, 10], personality: 'normal' },
      { pos: [30, 15], personality: 'normal' },
      { pos: [32, 15], personality: 'normal' },
      { pos: [10, 20], personality: 'normal' },
      { pos: [15, 22], personality: 'normal' },
      { pos: [20, 20], personality: 'normal' }
    ],
    ...TEST_START
  },

  [SHEEP_PERSONALITIES]: {
    ...DEFAULT_LEVEL,
    seed: 12345,
    sheep: DEFAULT_LEVEL.sheep.map((sheep, i) => ({ ...sheep, personality: MIXED_PERSONALITIES[i] }))
  },

  [PASTURE_TEST_2]: {
    ...TEST_START,
    fieldScale: 3,
    seed: 123,
    sheep: [
      [[5, 5], [8, 5], [5, 8], [10, 9]],
      [[29, 14], [32, 16], [36, 15], [30, 19], [34, 21]],
      [[-44, 17], [-40, 18], [-37, 21], [-42, 22]],
      [[-70, -26], [-66, -24], [-63, -21], [-68, -19]],
      [[-103, -58], [-99, -56], [-96, -52], [-100, -50]],
      [[-124, 31], [-120, 34], [-116, 32], [-118, 38], [-113, 39]],
      [[-68, 63], [-64, 65], [-61, 69], [-66, 71]],
      [[-11, 59], [-7, 63], [-3, 62], [-6, 68]],
      [[50, 52], [55, 54], [51, 57], [57, 59]],
      [[100, 63], [105, 64], [109, 67], [103, 71]],
      [[108, -17], [112, -15], [117, -16], [115, -11]],
      [[73, -65], [77, -63], [80, -66], [82, -60]]
    ].flat().map(pos => ({ pos, personality: 'normal' }))
  },
  ...LESSONS,
  ...CAMPAIGN
};

const STORAGE_PREFIX = 'sheepdog.level.';
const PREVIEW_KEY = 'sheepdog.editor-preview';
const memory = new Map();

export const SIZE_BOUNDS = { fieldScale: [1, 3], sheepScale: [0.8, 1.75], sizeVariation: [0, 0.15] };
const SIZE_LABELS = { fieldScale: '草场缩放倍率', sheepScale: '羊体型倍率', sizeVariation: '羊个体差异' };

export const pastureTrials = ['default', 'pasture-b', 'pasture-c'].map(name => {
  const { sheepScale = 1, fieldScale = 1 } = LEVELS[name];
  return { name, title: PRESET_TITLES.get(name), detail: `羊 ${Math.round(sheepScale * 100)}% · 面积 ×${fieldScale ** 2}` };
});

function point(coordinates, length) {
  return Array.isArray(coordinates) && coordinates.length === length && coordinates.every(Number.isFinite);
}

function shapeList(value, valid, label) {
  if (!Array.isArray(value) || !value.every(valid)) throw new Error(label + '格式无效');
  return value;
}

export function parseLevel(json) {
  const data = JSON.parse(json);
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('关卡应为 JSON 对象');
  if (data.backdrop !== undefined && !getBackdropPreset(data.backdrop)) {
    throw new Error('远景预设无效');
  }
  for (const [key, [min, max]] of Object.entries(SIZE_BOUNDS)) {
    const value = data[key];
    if (value !== undefined && (!Number.isFinite(value) || value < min || value > max)) {
      throw new Error(`${SIZE_LABELS[key]}必须在 ${min} 到 ${max} 之间`);
    }
  }
  const sheep = shapeList(data.sheep ?? [], sheep => sheep && point(sheep.pos, 2), '羊群');
  for (const { sizeClass } of sheep) {
    if (sizeClass !== undefined && (typeof sizeClass !== 'string' || !Object.hasOwn(SHEEP_SIZE_LABELS, sizeClass))) {
      throw new Error('羊的体型类别无效');
    }
  }
  const pen = { ...structuredClone(LEVELS.default.pen), ...data.pen };
  if (!point(pen.pos, 3) || !Number.isFinite(pen.width) || pen.width <= 0 || !Number.isFinite(pen.rotation)) {
    throw new Error('圈门格式无效');
  }
  const dogStart = data.dogStart ?? [0, 0];
  if (!point(dogStart, 2)) throw new Error('犬起点格式无效');
  const bareGround = shapeList(data.bareGround ?? [], stroke =>
    stroke && Number.isFinite(stroke.radius) && stroke.radius >= 0.25 && stroke.radius <= 12 &&
    Array.isArray(stroke.points) && stroke.points.length && stroke.points.every(pos => point(pos, 2)) &&
    (stroke.worn === undefined || typeof stroke.worn === 'boolean') &&
    (stroke.erase === undefined || typeof stroke.erase === 'boolean'), '裸土笔画');
  const level = { ...data, sheep, pen, dogStart, bareGround, obstacles: data.obstacles ?? [] };
  if (data.pens !== undefined) {
    const valid = entry => entry && point(entry.pos, 3) && Number.isFinite(entry.width) && entry.width > 0 &&
      Number.isFinite(entry.rotation) && ['red', 'blue'].includes(entry.team);
    const pens = shapeList(data.pens, valid, '分色羊圈');
    const teams = new Set(pens.map(entry => entry.team));
    if (pens.length !== 2 || teams.size !== 2 || sheep.some(entry => !teams.has(entry.team))) {
      throw new Error('分色羊圈需要红蓝各一圈且每只羊有对应颜色');
    }
  }
  for (const name of ['food', 'chaosFood']) {
    if (data[name] !== undefined) shapeList(data[name], pos => point(pos, 2), '食物点');
  }
  if (data.river !== undefined) {
    const r = data.river;
    if (!r || ![r.z, r.width, r.bridgeX, r.bridgeWidth].every(Number.isFinite) ||
        r.width <= 0 || r.bridgeWidth <= 0) throw new Error('河流或桥格式无效');
  }
  if (data.props !== undefined) {
    level.props = shapeList(data.props, prop => prop && PROP_TYPES.includes(prop.type) && point(prop.pos, 2) &&
      (prop.size === undefined || (Number.isFinite(prop.size) && prop.size > 0 && prop.size <= 12)) &&
      (prop.yaw === undefined || Number.isFinite(prop.yaw)) &&
      (prop.elevation === undefined || (Number.isFinite(prop.elevation) && Math.abs(prop.elevation) <= 36)) &&
      (prop.id === undefined || (typeof prop.id === 'string' && prop.id.trim().length > 0)) &&
      (prop.group === undefined || (typeof prop.group === 'string' && prop.group.trim().length > 0)), '道具');
    const ids = level.props.flatMap(prop => prop.id === undefined ? [] : [prop.id]);
    if (new Set(ids).size !== ids.length) throw new Error('道具 ID 重复');
  }
  return level;
}

export function getLevel(name) {
  if (isPreset(name)) return parseLevel(JSON.stringify(LEVELS[name]));
  const savedName = getSavedLevelName(name);
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_PREFIX + savedName);
    if (saved) return parseLevel(saved);
  } catch (err) {
    console.warn('无法读取本地关卡', err);
  }
  if (memory.has(savedName)) return structuredClone(memory.get(savedName));
  return null;
}

export function isPreset(name) {
  return Object.hasOwn(LEVELS, name);
}

export function getLevelTitle(name) {
  if (PRESET_TITLES.has(name)) return PRESET_TITLES.get(name);
  if ([...PRESET_TITLES.values()].includes(name)) return name + '（本地）';
  return getSavedLevelName(name);
}

export function loadLevel(levelName = 'default') {
  return getLevel(levelName) ?? getLevel('default');
}

function getSavedLevelNames() {
  const names = new Set(memory.keys());
  try {
    const storage = globalThis.localStorage;
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const key = storage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) names.add(key.slice(STORAGE_PREFIX.length));
    }
  } catch (err) {
    console.warn('无法读取本地关卡列表', err);
  }
  return names;
}

function getSavedLevelAliases(savedNames) {
  const aliases = new Map();
  for (const name of PRESET_TITLES.keys()) {
    if (!savedNames.has(name)) continue;
    // Keep old saves selectable if their name is now used by a preset.
    let alias = 'local:' + name;
    while (savedNames.has(alias)) alias += ':';
    aliases.set(alias, name);
  }
  return aliases;
}

function getSavedLevelName(name) {
  if (typeof name !== 'string' || !name.startsWith('local:')) return name;
  return getSavedLevelAliases(getSavedLevelNames()).get(name) ?? name;
}

export function getLevelNames() {
  const savedNames = getSavedLevelNames();
  for (const [alias, name] of getSavedLevelAliases(savedNames)) {
    savedNames.delete(name);
    savedNames.add(alias);
  }
  // Lessons are launched by the solo campaign, not the shared editor/coop picker.
  const presets = Object.keys(LEVELS).filter(name => !Object.hasOwn(LESSONS, name));
  return [...new Set([...presets, ...savedNames])];
}

export function saveLevel(name, data) {
  if (isPreset(name)) throw new Error('内置关卡请另存为新名称');
  const savedName = getSavedLevelName(name);
  const level = parseLevel(JSON.stringify(data));
  globalThis.localStorage?.setItem(STORAGE_PREFIX + savedName, JSON.stringify(level));
  memory.set(savedName, level);
}

export function exportLevel(name) {
  const level = getLevel(name);
  return level && JSON.stringify(level, null, 2);
}

export function importLevel(name, json) {
  try {
    saveLevel(name, parseLevel(json));
    return true;
  } catch (err) {
    console.error('Import failed:', err);
    return false;
  }
}

export function importLevelFile(filename, json) {
  const level = parseLevel(json);
  const names = new Set(getLevelNames());
  const base = filename.replace(/\.json$/i, '').trim() || '自定义关卡';
  let name = base;
  for (let copy = 2; names.has(name) || isPreset(name); copy++) name = `${base} (${copy})`;
  saveLevel(name, level);
  return name;
}

export function savePreviewLevel(data) {
  const level = parseLevel(JSON.stringify(data));
  sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(level));
}

export function loadPreviewLevel() {
  try {
    const saved = sessionStorage.getItem(PREVIEW_KEY);
    return saved ? parseLevel(saved) : null;
  } catch (err) {
    console.warn('无法读取编辑器预览', err);
    return null;
  }
}
