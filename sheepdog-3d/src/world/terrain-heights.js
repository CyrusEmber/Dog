import { clamp, lerp, smoothstep } from '../core/math.js';
import { FIELD_BOUNDS, FIELD_WIDTH, FIELD_DEPTH } from './field.js';

export const SEGS_X = 192;
export const SEGS_Z = 124;
const AMPLITUDE = 0.55;
const FLAT_ZONES = [[40, -20, 5, 11], [0, 0, 3, 9]];
const COLS = SEGS_X + 1;

export function createTerrainHeights(rng) {
  const phase = Array.from({ length: 5 }, () => rng() * Math.PI * 2);
  const heights = new Float32Array(COLS * (SEGS_Z + 1));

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

  for (let iz = 0; iz <= SEGS_Z; iz++) {
    const z = FIELD_BOUNDS.minZ + iz * FIELD_DEPTH / SEGS_Z;
    for (let ix = 0; ix <= SEGS_X; ix++) {
      const x = FIELD_BOUNDS.minX + ix * FIELD_WIDTH / SEGS_X;
      heights[iz * COLS + ix] = sampleHeight(x, z);
    }
  }

  function getHeightAt(x, z) {
    const fx = clamp((x - FIELD_BOUNDS.minX) / FIELD_WIDTH * SEGS_X, 0, SEGS_X);
    const fz = clamp((z - FIELD_BOUNDS.minZ) / FIELD_DEPTH * SEGS_Z, 0, SEGS_Z);
    const ix = Math.min(SEGS_X - 1, Math.floor(fx));
    const iz = Math.min(SEGS_Z - 1, Math.floor(fz));
    const tx = fx - ix;
    const tz = fz - iz;

    return heights[iz * COLS + ix] * (1 - tx) * (1 - tz) +
           heights[iz * COLS + ix + 1] * tx * (1 - tz) +
           heights[(iz + 1) * COLS + ix] * (1 - tx) * tz +
           heights[(iz + 1) * COLS + ix + 1] * tx * tz;
  }

  return { heights, getHeightAt };
}
