import * as THREE from 'three';
import { projectHull } from './meadow-cover.js';
import { HAY_MODEL, ROCK_MODELS, styleLegacyRock } from './obstacle-models.js';

export const PROP_TYPES = ['rock', 'tree', 'hay', ...Object.keys(ROCK_MODELS)];
export const PROP_PRESETS = [
  { id: 'hay-1', label: '单草捆' },
  { id: 'hay-2', label: '双草捆' },
  { id: 'hay-3', label: '三草捆' },
  { id: 'rock-small', label: '小石' },
  { id: 'rock-medium', label: '伴石' },
  { id: 'rock-large', label: '巨岩' },
  { id: 'rock-cluster', label: '巨岩和伴石' }
];

const TREE_SPOTS = [[-36, -26], [-18, 27], [8, -27], [30, 26], [-40, 8], [20, -27]];
const legacyRock = new THREE.IcosahedronGeometry(1, 2).scale(1, 0.7, 1.1).translate(0, 0.3, 0);
styleLegacyRock(legacyRock);
const trunk = new THREE.CylinderGeometry(0.14, 0.22, 1.8, 12).translate(0, 0.9, 0);
const ball = new THREE.SphereGeometry(1, 20, 14);
const matrix = new THREE.Matrix4();
const rotation = new THREE.Quaternion();
const euler = new THREE.Euler();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const zeroHeight = () => 0;

function positionGeometry(points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  return geometry;
}

function outline(geometry) {
  return projectHull(geometry).map(({ x, z }) => [x, z]);
}

function readBody(geometry) {
  const input = geometry.index ? geometry.toNonIndexed() : geometry;
  const positions = input.attributes.position;
  const triangles = [];
  for (let i = 0; i < positions.count; i += 3) {
    triangles.push([i, i + 1, i + 2].map(j => [positions.getX(j), positions.getY(j), positions.getZ(j)]));
  }
  if (geometry.index) input.dispose();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  return {
    triangles,
    footprint: outline(geometry),
    bottom: min.y,
    top: max.y,
    radiusX: Math.max(-min.x, max.x),
    radiusZ: Math.max(-min.z, max.z)
  };
}

const bodies = {
  rock: readBody(legacyRock),
  hay: readBody(HAY_MODEL.body),
  ...Object.fromEntries(Object.entries(ROCK_MODELS).map(([type, model]) => [type, readBody(model.body)]))
};

function transform({ type, pos: [x, z], size = type === 'rock' ? 0.38 : 1, yaw = 0, elevation = 0 }, groundY) {
  return { x, y: groundY + elevation, z, size, yaw, cos: Math.cos(yaw), sin: Math.sin(yaw) };
}

function toWorld(t, x, y, z) {
  return [t.x + t.size * (x * t.cos + z * t.sin), t.y + y * t.size, t.z + t.size * (z * t.cos - x * t.sin)];
}

export function placeGeometry(geo, [x, y, z], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]) {
  const copy = geo.index ? geo.toNonIndexed() : geo.clone();
  copy.deleteAttribute('uv');
  copy.applyMatrix4(matrix.compose(position.set(x, y, z), rotation.setFromEuler(euler.set(rx, ry, rz)), scale.set(sx, sy, sz)));
  return copy;
}

export function makePropParts(prop, groundY) {
  const t = transform(prop, groundY);
  const { x, y, z, size: s, yaw } = t;
  const scaled = [s, s, s];
  const model = prop.type === 'hay' ? HAY_MODEL : ROCK_MODELS[prop.type];
  if (model) {
    const part = prop.type === 'hay' ? 'hay' : 'rock';
    return model.pieces.map(piece => [part, placeGeometry(piece, [x, y, z], scaled, [0, yaw, 0])]);
  }
  if (prop.type === 'rock') return [['rock', placeGeometry(legacyRock, [x, y, z], scaled, [0, yaw, 0])]];
  return [
    ['trunk', placeGeometry(trunk, [x, y, z], scaled, [0, yaw, 0])],
    ['leaf', placeGeometry(ball, [x, y + 2.6 * s, z], [1.5 * s, 1.3 * s, 1.5 * s])],
    ['leaf', placeGeometry(ball, toWorld(t, 0.7, 3.3, 0.3), [s, 0.9 * s, s])]
  ];
}

function heightRange(triangles, x, z) {
  let bottom = Infinity;
  let top = -Infinity;
  for (const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] of triangles) {
    const abx = bx - ax;
    const abz = bz - az;
    const acx = cx - ax;
    const acz = cz - az;
    const determinant = abx * acz - abz * acx;
    if (Math.abs(determinant) < 1e-8) continue;
    const dx = x - ax;
    const dz = z - az;
    const u = (dx * acz - dz * acx) / determinant;
    const v = (abx * dz - abz * dx) / determinant;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    const y = ay + u * (by - ay) + v * (cy - ay);
    bottom = Math.min(bottom, y);
    top = Math.max(top, y);
  }
  return bottom === Infinity ? null : [bottom, top];
}

function slicedFootprint(triangles, minY, maxY) {
  const points = [];
  for (const triangle of triangles) {
    for (let i = 0; i < triangle.length; i++) {
      const [x, y, z] = triangle[i];
      const [nx, ny, nz] = triangle[(i + 1) % triangle.length];
      if (y >= minY && y <= maxY) points.push([x, y, z]);
      for (const limit of [minY, maxY]) {
        if (limit <= Math.min(y, ny) || limit >= Math.max(y, ny)) continue;
        const step = (limit - y) / (ny - y);
        points.push([x + (nx - x) * step, limit, z + (nz - z) * step]);
      }
    }
  }
  if (!points.length) return [];
  const projection = positionGeometry(points);
  const footprint = outline(projection);
  projection.dispose();
  return footprint;
}

export function getPropCollider(prop, groundY = 0) {
  const t = transform(prop, groundY);
  const body = bodies[prop.type];
  const triangles = body.triangles.map(triangle => triangle.map(vertex => toWorld(t, ...vertex)));
  const extents = {
    x: t.x, z: t.z, yaw: t.yaw,
    radiusX: body.radiusX * t.size, radiusZ: body.radiusZ * t.size,
    bottom: t.y + body.bottom * t.size, top: t.y + body.top * t.size
  };
  const footprint = body.footprint.map(([x, z]) => {
    const [wx, , wz] = toWorld(t, x, 0, z);
    return [wx, wz];
  });
  const slices = new Map();
  const heightRangeAt = (x, z) => heightRange(triangles, x, z);
  return {
    ...extents, type: prop.type, triangles, footprint, heightRangeAt,
    footprintBetween(feet, head) {
      // 保守外扩到厘米，避免坡地移动时每次接触都重新裁切网格。
      const minY = Math.max(extents.bottom, Math.floor(feet * 100) / 100);
      const maxY = Math.min(extents.top, Math.ceil(head * 100) / 100);
      if (minY === extents.bottom && maxY === extents.top) return footprint;
      const key = minY + ',' + maxY;
      if (!slices.has(key)) {
        if (slices.size >= 64) slices.delete(slices.keys().next().value);
        slices.set(key, slicedFootprint(triangles, minY, maxY));
      }
      return slices.get(key);
    },
    surfaceAt: (x, z) => heightRangeAt(x, z)?.[1] ?? null
  };
}

export function getPropShape(prop, groundY = 0) {
  if (prop.type !== 'tree') return getPropCollider(prop, groundY);
  const geos = makePropParts(prop, groundY).map(([, geometry]) => geometry);
  const points = [];
  let top = -Infinity;
  let bottom = Infinity;
  for (const geometry of geos) {
    const { position } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      points.push([position.getX(i), y, position.getZ(i)]);
      top = Math.max(top, y);
      bottom = Math.min(bottom, y);
    }
    geometry.dispose();
  }
  const projection = positionGeometry(points);
  const footprint = outline(projection);
  projection.dispose();
  return { footprint, bottom, top };
}

export function getPropGroundFootprint(prop, groundY = 0, getHeightAt = () => groundY, shape = getPropShape(prop, groundY)) {
  if (prop.type === 'tree') return (prop.elevation ?? 0) <= 0.10 ? shape.footprint : [];
  const points = [];
  for (const triangle of shape.triangles) {
    const distance = triangle.map(([x, y, z]) => y - getHeightAt(x, z));
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      if (Math.abs(distance[i]) <= 0.10) points.push(triangle[i]);
      for (const limit of [-0.10, 0.10]) {
        if ((distance[i] < limit) === (distance[j] < limit)) continue;
        const factor = (distance[i] - limit) / (distance[i] - distance[j]);
        points.push(triangle[i].map((v, axis) => v + (triangle[j][axis] - v) * factor));
      }
    }
  }
  if (points.length < 3) return [];
  const projection = positionGeometry(points);
  const footprint = outline(projection);
  projection.dispose();
  return footprint;
}

export function getPropSupportElevation(prop, support, getHeightAt = zeroHeight) {
  if (!support || prop.type === 'tree' || support.type === 'tree') return null;
  const resting = getPropCollider({ ...prop, elevation: 0 }, getHeightAt(...prop.pos));
  const base = getPropCollider(support, getHeightAt(...support.pos));
  let elevation = -Infinity;
  const samples = [prop.pos, support.pos, ...resting.footprint, ...base.footprint];
  for (const hull of [resting, base]) {
    for (const [x, , z] of hull.triangles.flat()) samples.push([x, z]);
  }
  const ranges = [resting, base].map(({ footprint }) => {
    const xs = footprint.map(([x]) => x);
    const zs = footprint.map(([, z]) => z);
    return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  });
  const [a, b] = ranges;
  const minX = Math.max(a[0], b[0]);
  const maxX = Math.min(a[1], b[1]);
  const minZ = Math.max(a[2], b[2]);
  const maxZ = Math.min(a[3], b[3]);
  if (minX > maxX || minZ > maxZ) return null;
  for (let row = 1; row < 6; row++) {
    for (let col = 1; col < 6; col++) samples.push([
      THREE.MathUtils.lerp(minX, maxX, col / 6),
      THREE.MathUtils.lerp(minZ, maxZ, row / 6)
    ]);
  }
  const seen = new Set();
  for (const [x, z] of samples) {
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
    const key = `${x},${z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const supportY = base.surfaceAt(x, z);
    const restingY = supportY === null ? null : heightRange(resting.triangles, x, z)?.[0];
    if (restingY != null) elevation = Math.max(elevation, supportY - restingY);
  }
  return elevation === -Infinity ? null : elevation;
}

const ROCK_CLUSTER = [
  ['rock-large', 0, 0, 1, 0],
  ['rock-medium', -2.24, 1.23, 0.88, 0.61],
  ['rock-small', 1.82, 1.78, 0.91, -0.23],
  ['rock-medium', 2.60, -0.95, 0.98, -0.73],
  ['rock-small', -3.62, 1.39, 0.74, 0.32],
  ['rock-small', 3.38, 0.44, 1.10, 1.40]
];

const presetLayouts = {
  'rock-cluster': ROCK_CLUSTER.slice(0, 3),
  'hay-1': [['hay', 0, 0, 1, 0]],
  'hay-2': [['hay', 0, 0, 1, 0], ['hay', 0, -0.08, 0.73, 0]],
  'hay-3': [['hay', -0.555, 0, 1, 0], ['hay', 0.555, 0.035, 1, 0], ['hay', 0, -0.045, 0.91, 0]],
  'rock-small': [['rock-small', 0, 0, 1, 0]],
  'rock-medium': [['rock-medium', 0, 0, 1, 0]],
  'rock-large': [['rock-large', 0, 0, 1, 0]]
};

function placePreset(layout, pos, yaw, group) {
  const t = transform({ pos, yaw }, 0);
  return layout.map(([type, dx, dz, size, twist]) => {
    const [x, , z] = toWorld(t, dx, 0, dz);
    return { type, pos: [x, z], size, yaw: yaw + twist, ...(group && layout.length > 1 ? { group } : {}) };
  });
}

export function layoutPropPreset(presetId, pos, yaw = 0, group, getHeightAt = zeroHeight) {
  if (!Object.hasOwn(presetLayouts, presetId)) return [];
  const props = placePreset(presetLayouts[presetId], pos, yaw, group);
  if (presetId === 'hay-3') {
    const [left, right, top] = props;
    // Recenter the top bale between support crowns on a cross slope.
    const rise = getHeightAt(...right.pos) - getHeightAt(...left.pos);
    const correction = THREE.MathUtils.clamp(-rise * 0.90, -0.15, 0.15);
    top.pos[0] += Math.cos(yaw) * correction;
    top.pos[1] -= Math.sin(yaw) * correction;
  }
  return props;
}

export function createPropPreset(presetId, pos, yaw = 0, group, getHeightAt = zeroHeight) {
  const props = layoutPropPreset(presetId, pos, yaw, group, getHeightAt);
  if (presetId === 'hay-2' || presetId === 'hay-3') {
    const top = props.at(-1);
    const supports = props.slice(0, -1).map(prop => getPropSupportElevation(top, prop, getHeightAt));
    // A small amount of interlock represents compressed straw at the contact.
    top.elevation = Math.max(...supports) - 0.025;
  }
  return props;
}

const crownOutline = outline(ball);

export function getPropPreviewFootprint(prop) {
  const t = transform(prop, 0);
  if (prop.type !== 'tree') {
    return bodies[prop.type].footprint.map(([x, z]) => {
      const [wx, , wz] = toWorld(t, x, 0, z);
      return [wx, wz];
    });
  }
  const [cx, , cz] = toWorld(t, 0.7, 0, 0.3);
  // Both unrotated crowns enclose the trunk. Only project their outline vertices.
  const crowns = positionGeometry(crownOutline.flatMap(([x, z]) => [
    [t.x + x * 1.5 * t.size, 0, t.z + z * 1.5 * t.size],
    [cx + x * t.size, 0, cz + z * t.size]
  ]));
  const footprint = outline(crowns);
  crowns.dispose();
  return footprint;
}

function treeLayout() {
  return TREE_SPOTS.map(pos => ({ type: 'tree', pos: [...pos], size: 1, yaw: 0 }));
}

export function defaultObstacleProps() {
  return [
    ...placePreset(ROCK_CLUSTER, [10.5, 3.9], -0.14, 'default-rock-cluster'),
    ...createPropPreset('hay-3', [25.5, 9.1], 0.38, 'default-hay-stack'),
    ...treeLayout()
  ].map((prop, i) => ({ ...prop, id: 'default-prop-' + (i + 1) }));
}

// Authored groups, expanded to ordinary editable props. Leave the run into
// the gate and the gaps between grazing groups free of obstacles.
export function largePastureProps(fieldScale) {
  const rocks = [
    [[3.6, 6.5], -.14, 1, 6],
    [[-33, -16.5], 1.35, 1.18, 4],
    [[49, -11], 2.8, .83, 3],
    [[-22, 30.5], -2.1, .76, 3],
    [[62, 32], .73, 1.12, 5]
  ];
  const bales = [
    ['hay-3', [32.5, 12], .38],
    ['hay-2', [-26, -4], -1.06],
    ['hay-3', [46, 3.5], -.52],
    ['hay-1', [-47.5, 25], 1.8]
  ];
  return [
    ...rocks.flatMap(([pos, yaw, scale, count], index) => {
      const layout = ROCK_CLUSTER.slice(0, count).map(([type, x, z, size, twist]) =>
        [type, x * scale, z * scale, size * scale, twist]);
      return placePreset(layout, pos, yaw, 'pasture-rock-' + index);
    }),
    ...bales.flatMap(([preset, pos, yaw], index) => createPropPreset(preset, pos, yaw, 'pasture-hay-' + index)),
    ...treeLayout().map(tree => ({ ...tree, pos: tree.pos.map(n => n * fieldScale) }))
  ].map((prop, i) => ({ ...prop, id: 'pasture-prop-' + (i + 1) }));
}

export function defaultProps(bounds, pen, rng) {
  const { minX, maxX, minZ, maxZ } = bounds;
  const layout = [];
  function scatter(count, minDist, make) {
    for (let k = 0, added = 0; added < count && k < count * 20; k++) {
      const x = rng.range(minX + 5, maxX - 5);
      const z = rng.range(minZ + 5, maxZ - 5);
      if (Math.hypot(x, z) < 8 || Math.hypot(x - pen[0], z - pen[2]) <= minDist) continue;
      layout.push(make([x, z]));
      added++;
    }
  }
  scatter(3, 10, pos => ({ type: 'hay', pos, size: 1, yaw: rng.range(0, 3) }));
  scatter(10, 6, pos => ({ type: 'rock', pos, size: rng.range(0.25, 0.5), yaw: rng.range(0, 3) }));
  return [...layout, ...treeLayout()];
}

export function resolveLevelProps(level, bounds, penPosition, rng) {
  return level.props ?? defaultProps(bounds, penPosition, rng);
}
