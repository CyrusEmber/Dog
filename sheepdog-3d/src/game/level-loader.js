import { defaultObstacleProps, PROP_TYPES } from '../world/prop-layout.js';
import { DEFAULT_PEN } from '../world/enclosure-layout.js';

const LEVELS = {
  default: {
    sheep: [1, 3.6, 6.2, 8.8].flatMap(z => [15.6, 18, 20.4].map(x => ({
      pos: [x, z], personality: 'normal'
    }))),
    pen: DEFAULT_PEN,
    dogStart: [18, 22],
    props: defaultObstacleProps()
  },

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
    pen: { pos: [35, 0, -25], width: 3.5, rotation: 45 },
    dogStart: [-5, -5]
  }
};

const STORAGE_PREFIX = 'sheepdog.level.';
const PREVIEW_KEY = 'sheepdog.editor-preview';
const memory = new Map();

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
  const sheep = shapeList(data.sheep ?? [], sheep => sheep && point(sheep.pos, 2), '羊群');
  const pen = { ...structuredClone(LEVELS.default.pen), ...data.pen };
  if (!point(pen.pos, 3) || !Number.isFinite(pen.width) || pen.width <= 0 || !Number.isFinite(pen.rotation)) {
    throw new Error('圈门格式无效');
  }
  const dogStart = data.dogStart ?? [0, 0];
  if (!point(dogStart, 2)) throw new Error('犬起点格式无效');
  const bareGround = shapeList(data.bareGround ?? [], stroke =>
    stroke && Number.isFinite(stroke.radius) && stroke.radius >= 0.25 && stroke.radius <= 12 &&
    Array.isArray(stroke.points) && stroke.points.length && stroke.points.every(pos => point(pos, 2)) &&
    (stroke.erase === undefined || typeof stroke.erase === 'boolean'), '裸土笔画');
  const level = { ...data, sheep, pen, dogStart, bareGround, obstacles: data.obstacles ?? [] };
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
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_PREFIX + name);
    if (saved) return parseLevel(saved);
  } catch (err) {
    console.warn('无法读取本地关卡', err);
  }
  if (memory.has(name)) return structuredClone(memory.get(name));
  return null;
}

export function isPreset(name) {
  return Object.hasOwn(LEVELS, name);
}

export function loadLevel(levelName = 'default') {
  return getLevel(levelName) ?? getLevel('default');
}

export function getLevelNames() {
  const names = new Set([...Object.keys(LEVELS), ...memory.keys()]);
  try {
    const storage = globalThis.localStorage;
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const key = storage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) names.add(key.slice(STORAGE_PREFIX.length));
    }
  } catch (err) {
    console.warn('无法读取本地关卡列表', err);
  }
  return [...names];
}

export function saveLevel(name, data) {
  if (isPreset(name)) throw new Error('内置关卡请另存为新名称');
  const level = parseLevel(JSON.stringify(data));
  globalThis.localStorage?.setItem(STORAGE_PREFIX + name, JSON.stringify(level));
  memory.set(name, level);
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
