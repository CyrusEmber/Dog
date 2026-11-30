import * as THREE from 'three';

export const PROP_TYPES = ['rock', 'tree', 'hay'];
export const FENCE_POST_RADIUS = 0.10;
const TREE_SPOTS = [[-36, -26], [-18, 27], [8, -27], [30, 26], [-40, 8], [20, -27]];

const matrix = new THREE.Matrix4();
const rotation = new THREE.Quaternion();
const euler = new THREE.Euler();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const bale = new THREE.CylinderGeometry(0.6, 0.6, 1.1, 24);
const rock = new THREE.IcosahedronGeometry(1, 2);
const trunk = new THREE.CylinderGeometry(0.14, 0.22, 1.8, 12);
const ball = new THREE.SphereGeometry(1, 20, 14);

export function placeGeometry(geo, [x, y, z], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]) {
  const copy = geo.index ? geo.toNonIndexed() : geo.clone();
  copy.deleteAttribute('uv');
  copy.applyMatrix4(matrix.compose(position.set(x, y, z), rotation.setFromEuler(euler.set(rx, ry, rz)), scale.set(sx, sy, sz)));
  return copy;
}

export function makePropParts({ type, pos: [x, z], size, yaw = 0 }, groundY) {
  if (type === 'hay') {
    const s = size ?? 1;
    return [['hay', placeGeometry(bale, [x, groundY + 0.6 * s, z], [s, s, s], [Math.PI / 2, yaw, 0])]];
  }
  if (type === 'rock') {
    const r = size ?? 0.38;
    return [['rock', placeGeometry(rock, [x, groundY + r * 0.3, z], [r, r * 0.7, r * 1.1], [0, yaw, 0])]];
  }
  const s = size ?? 1;
  return [
    ['trunk', placeGeometry(trunk, [x, groundY + 0.9 * s, z], [s, s, s])],
    ['leaf', placeGeometry(ball, [x, groundY + 2.6 * s, z], [1.5 * s, 1.3 * s, 1.5 * s])],
    ['leaf', placeGeometry(ball, [x + Math.cos(yaw) * 0.7 * s + Math.sin(yaw) * 0.3 * s, groundY + 3.3 * s,
      z - Math.sin(yaw) * 0.7 * s + Math.cos(yaw) * 0.3 * s], [s, 0.9 * s, s])]
  ];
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
  for (const pos of TREE_SPOTS) layout.push({ type: 'tree', pos: [...pos], size: 1, yaw: 0 });
  return layout;
}

export function fenceLayout({ minX, maxX, minZ, maxZ }, pen) {
  const posts = [];
  const rails = [];
  const inset = 1.5;
  const path = [
    [minX + inset, minZ + inset], [maxX - inset, minZ + inset],
    [maxX - inset, maxZ - inset], [minX + inset, maxZ - inset]
  ];
  for (const [edge, [x0, z0]] of path.entries()) {
    const [x1, z1] = path[(edge + 1) % path.length];
    const length = Math.hypot(x1 - x0, z1 - z0);
    const count = Math.ceil(length / 3);
    const segment = length / count;
    const dx = (x1 - x0) / count;
    const dz = (z1 - z0) / count;
    const yaw = Math.atan2(dx, dz);
    for (let i = 0; i <= count; i++) {
      const x = x0 + dx * i;
      const z = z0 + dz * i;
      if (Math.hypot(x - pen[0], z - pen[2]) <= 7) continue;
      posts.push([x, z]);
      const midX = x + dx / 2;
      const midZ = z + dz / 2;
      if (i < count && Math.hypot(midX - pen[0], midZ - pen[2]) > 7) rails.push({ x: midX, z: midZ, length: segment, yaw });
    }
  }
  return { posts, rails };
}
