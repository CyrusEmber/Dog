import * as THREE from 'three';

const CELL = 0.5;
const DECAY_TAU = 1.1;

// 压痕图：R/G = 推开方向 * 强度（0.5 为零），B = 压低强度。每帧衰减，草慢慢弹回。
export function createGrassTrail(terrain) {
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const w = Math.round(width / CELL);
  const h = Math.round(depth / CELL);
  const cellX = width / w;
  const cellZ = depth / h;
  const n = w * h;
  const vx = new Float32Array(n);
  const vz = new Float32Array(n);
  const vm = new Float32Array(n);
  const data = new Uint8Array(n * 4);

  const texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  function stamp(x, z, radius, strength) {
    const ix0 = Math.max(0, Math.floor((x - radius - minX) / cellX));
    const ix1 = Math.min(w - 1, Math.floor((x + radius - minX) / cellX));
    const iz0 = Math.max(0, Math.floor((z - radius - minZ) / cellZ));
    const iz1 = Math.min(h - 1, Math.floor((z + radius - minZ) / cellZ));
    for (let iz = iz0; iz <= iz1; iz++) {
      const dz = minZ + (iz + 0.5) * cellZ - z;
      for (let ix = ix0; ix <= ix1; ix++) {
        const dx = minX + (ix + 0.5) * cellX - x;
        const d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        let s = 1 - d / radius;
        s = s * s * (3 - 2 * s) * strength;
        const i = iz * w + ix;
        if (s <= vm[i]) continue;
        vm[i] = s;
        if (d > 1e-3) {
          vx[i] = (dx / d) * s;
          vz[i] = (dz / d) * s;
        } else {
          vx[i] = 0;
          vz[i] = 0;
        }
      }
    }
  }

  return {
    texture,
    rect: new THREE.Vector4(minX, minZ, width, depth),

    // sources: [{ x, z, radius, strength }]
    update(dt, sources) {
      let dirty = sources.length > 0;
      for (const s of sources) stamp(s.x, s.z, s.radius, s.strength);

      const k = Math.exp(-dt / DECAY_TAU);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        data[o]     = Math.round(127.5 + vx[i] * 127.5);
        data[o + 1] = Math.round(127.5 + vz[i] * 127.5);
        data[o + 2] = Math.round(Math.min(1, vm[i]) * 255);
        data[o + 3] = 255;
        if (vx[i] !== 0 || vz[i] !== 0 || vm[i] !== 0) dirty = true;
        vx[i] *= k;
        vz[i] *= k;
        vm[i] *= k;
      }
      if (dirty) texture.needsUpdate = true;
    }
  };
}
