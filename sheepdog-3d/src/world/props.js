import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createToonMaterial } from '../render/toon-material.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function placed(geo, [x, y, z], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
  return g;
}

const post = new THREE.CylinderGeometry(0.09, 0.1, 1.1, 12);
const cap = new THREE.SphereGeometry(0.1, 12, 8);
const bale = new THREE.CylinderGeometry(0.6, 0.6, 1.1, 24);
const rock = new THREE.IcosahedronGeometry(1, 2);
const trunk = new THREE.CylinderGeometry(0.14, 0.22, 1.8, 12);
const ball = new THREE.SphereGeometry(1, 20, 14);

export function createProps(context) {
  const { scene, terrain, pen } = context;
  const rng = context.rng.fork();
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const h = (x, z) => terrain.getHeightAt(x, z);
  const farFromPen = (x, z, d) => Math.hypot(x - pen.position.x, z - pen.position.z) > d;
  const parts = { wood: [], hay: [], rock: [], trunk: [], leaf: [], hill: [] };

  function fence(x0, z0, x1, z1) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 3);
    const seg = Math.hypot(x1 - x0, z1 - z0) / n;
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    const rail = new THREE.BoxGeometry(0.07, 0.09, seg);
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n;
      const z = z0 + ((z1 - z0) * i) / n;
      if (!farFromPen(x, z, 7)) continue;
      const y = h(x, z);
      parts.wood.push(placed(post, [x, y + 0.55, z]), placed(cap, [x, y + 1.1, z], [1, 1, 1]));
      if (i === n) continue;
      const mx = x + ((x1 - x0) / n) / 2;
      const mz = z + ((z1 - z0) / n) / 2;
      if (!farFromPen(mx, mz, 7)) continue;
      for (const ry of [0.45, 0.85]) parts.wood.push(placed(rail, [mx, h(mx, mz) + ry, mz], [1, 1, 1], [0, yaw, 0]));
    }
  }
  const i0 = 1.5;
  fence(minX + i0, minZ + i0, maxX - i0, minZ + i0);
  fence(maxX - i0, minZ + i0, maxX - i0, maxZ - i0);
  fence(maxX - i0, maxZ - i0, minX + i0, maxZ - i0);
  fence(minX + i0, maxZ - i0, minX + i0, minZ + i0);

  function scatter(count, minDist, fn) {
    for (let k = 0, placedN = 0; placedN < count && k < count * 20; k++) {
      const x = rng.range(minX + 5, maxX - 5);
      const z = rng.range(minZ + 5, maxZ - 5);
      if (Math.hypot(x, z) < 8 || !farFromPen(x, z, minDist)) continue;
      fn(x, z);
      placedN++;
    }
  }

  scatter(3, 10, (x, z) => {
    parts.hay.push(placed(bale, [x, h(x, z) + 0.6, z], [1, 1, 1], [Math.PI / 2, rng.range(0, 3), 0]));
  });

  scatter(10, 6, (x, z) => {
    const r = rng.range(0.25, 0.5);
    parts.rock.push(placed(rock, [x, h(x, z) + r * 0.3, z], [r, r * 0.7, r * 1.1], [0, rng.range(0, 3), 0]));
  });

  const treeSpots = [[-36, -26], [-18, 27], [8, -27], [30, 26], [-40, 8], [20, -27]];
  for (const [x, z] of treeSpots) {
    const y = h(x, z);
    parts.trunk.push(placed(trunk, [x, y + 0.9, z]));
    parts.leaf.push(
      placed(ball, [x, y + 2.6, z], [1.5, 1.3, 1.5]),
      placed(ball, [x + 0.7, y + 3.3, z + 0.3], [1.0, 0.9, 1.0])
    );
  }

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng.range(-0.15, 0.15);
    const d = rng.range(72, 90);
    const r = rng.range(20, 32);
    parts.hill.push(placed(ball, [Math.cos(a) * d, -r * 0.55, Math.sin(a) * d * 0.8], [r, r * 0.6, r]));
  }

  const mats = {
    wood: createToonMaterial(0xb98a5a),
    hay: createToonMaterial(0xe0bb52),
    rock: createToonMaterial(0x9a968c),
    trunk: createToonMaterial(0x7a5a3a),
    leaf: createToonMaterial(0x5fa83a),
    hill: createToonMaterial(0x7ab84a),
  };
  const meshes = [];
  for (const [key, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), mats[key]);
    mesh.castShadow = key !== 'hill';
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshes.push(mesh);
  }

  return { meshes };
}
