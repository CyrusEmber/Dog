import * as THREE from 'three';
import { lerp, smoothstep } from '../core/math.js';

const SHADOW_GREEN = new THREE.Color('#4d8030');
const SUN_GREEN = new THREE.Color('#91b84d');
const CELL_SIZE = 0.25;
const BITE_RADIUS = 0.42;

function hash(x, z) {
  const n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  return (Math.imul(n ^ (n >>> 13), 1274126177) >>> 0) / 4294967296;
}

function noise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(0, 1, x - ix);
  const fz = smoothstep(0, 1, z - iz);
  return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), fx),
              lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), fx), fz);
}

// 草尖、草根和远处的地表沿用同一套世界坐标色带。
export function sampleMeadowColor(x, z, color) {
  const patch = noise(x * 0.10 + 8.2, z * 0.10 + 4.9);
  const detail = noise(x * 0.44 - 3.6, z * 0.44 + 9.1);
  return color.lerpColors(SHADOW_GREEN, SUN_GREEN, patch * 0.77 + detail * 0.23);
}

export function sampleWindPatch(along, across) {
  // 顺风方向上的变化比横风方向慢，让草片沿风势延展。
  return noise(along * 0.21 + 18.7, across * 0.72 + 6.3);
}

export function createGrazingMap({ minX, maxX, minZ, maxZ }) {
  const width = Math.ceil((maxX - minX) / CELL_SIZE);
  const height = Math.ceil((maxZ - minZ) / CELL_SIZE);
  const dx = (maxX - minX) / width;
  const dz = (maxZ - minZ) / height;
  const data = new Uint8Array(width * height).fill(255);
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  let dirty = false;

  return {
    texture,
    rect: new THREE.Vector4(minX, minZ, maxX - minX, maxZ - minZ),
    bite(x, z) {
      let eaten = false;
      const ix0 = Math.max(0, Math.floor((x - BITE_RADIUS - minX) / dx));
      const ix1 = Math.min(width - 1, Math.floor((x + BITE_RADIUS - minX) / dx));
      const iz0 = Math.max(0, Math.floor((z - BITE_RADIUS - minZ) / dz));
      const iz1 = Math.min(height - 1, Math.floor((z + BITE_RADIUS - minZ) / dz));
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const distance = Math.hypot(minX + (ix + 0.5) * dx - x, minZ + (iz + 0.5) * dz - z);
          const i = iz * width + ix;
          const amount = Math.round(96 * (1 - smoothstep(0.16, BITE_RADIUS, distance)));
          const remaining = Math.max(0, data[i] - amount);
          if (remaining === data[i]) continue;
          data[i] = remaining;
          dirty = eaten = true;
        }
      }
      return eaten;
    },
    flush() {
      if (!dirty) return;
      texture.needsUpdate = true;
      dirty = false;
    },
    reset() {
      data.fill(255);
      dirty = false;
      texture.needsUpdate = true;
    }
  };
}
