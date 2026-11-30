import * as THREE from 'three';
import { createToonMaterial } from '../render/toon-material.js';
import { getTextureSet } from '../render/textures.js';
import { smoothstep, lerp } from '../core/math.js';

const WIDTH  = 96;
const DEPTH  = 62;
const SEGS_X = 192;
const SEGS_Z = 124;
const AMPLITUDE = 0.55;
const GRASS_TILE = 4;

// [x, z, 全平半径, 过渡外径]：圈门与犬出生点压平，栅栏柱贴地
const FLAT_ZONES = [
  [40, -20, 5, 11],
  [0, 0, 3, 9]
];

export function createTerrain(context) {
  const { scene } = context;
  // fork 隔离：地形消耗的 rng 序列不影响羊群等后续模块
  const rng = context.rng.fork();
  const phase = Array.from({ length: 5 }, () => rng() * Math.PI * 2);

  function sampleHeight(x, z) {
    let h =
      Math.sin(x * 0.11 + phase[0]) * 0.9 +
      Math.cos(z * 0.14 + phase[1]) * 0.8 +
      Math.sin((x + z) * 0.07 + phase[2]) * 0.7 +
      Math.sin(x * 0.31 + z * 0.23 + phase[3]) * 0.25 +
      Math.cos(x * 0.47 - z * 0.39 + phase[4]) * 0.12;
    h *= AMPLITUDE;
    for (const [fx, fz, r0, r1] of FLAT_ZONES) {
      h = lerp(0, h, smoothstep(r0, r1, Math.hypot(x - fx, z - fz)));
    }
    return h;
  }

  const geo = new THREE.PlaneGeometry(WIDTH, DEPTH, SEGS_X, SEGS_Z);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const heights = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    heights[i] = sampleHeight(pos.getX(i), pos.getZ(i));
    pos.setY(i, heights[i]);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * (WIDTH / GRASS_TILE), uv.getY(i) * (DEPTH / GRASS_TILE));
  }
  uv.needsUpdate = true;

  const grass = getTextureSet('grass', 512, context.renderer.capabilities.getMaxAnisotropy());
  const mesh = new THREE.Mesh(geo, createToonMaterial(0xffffff, { map: grass.albedo, normalMap: grass.normal }));
  mesh.receiveShadow = true;
  scene.add(mesh);

  const cols = SEGS_X + 1;
  const rows = SEGS_Z + 1;

  // bilinear sample of terrain height at world (x, z)
  function getHeightAt(wx, wz) {
    const fx = THREE.MathUtils.clamp(((wx + WIDTH / 2) / WIDTH) * (cols - 1), 0, cols - 2);
    const fz = THREE.MathUtils.clamp(((wz + DEPTH / 2) / DEPTH) * (rows - 1), 0, rows - 2);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;

    const h00 = heights[iz       * cols + ix];
    const h10 = heights[iz       * cols + (ix + 1)];
    const h01 = heights[(iz + 1) * cols + ix];
    const h11 = heights[(iz + 1) * cols + (ix + 1)];

    return h00 * (1 - tx) * (1 - tz) +
           h10 *      tx  * (1 - tz) +
           h01 * (1 - tx) *      tz  +
           h11 *      tx  *      tz;
  }

  return {
    mesh,
    width: WIDTH,
    depth: DEPTH,
    bounds: { minX: -WIDTH / 2, maxX: WIDTH / 2, minZ: -DEPTH / 2, maxZ: DEPTH / 2 },
    getHeightAt,
    rebuild(heightData) {
      for (let i = 0; i < pos.count; i++) {
        heights[i] = heightData[i];
        pos.setY(i, heights[i]);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  };
}
