import { clamp, lerp, smoothstep } from '../core/math.js';
import { FIELD_BOUNDS } from './field.js';

const AMPLITUDE = 0.55;
const FLAT_ZONES = [[40, -20, 5, 11], [0, 0, 3, 9]];

export function createTerrainHeights(rng, bounds = FIELD_BOUNDS) {
  const { minX, minZ, maxX, maxZ } = bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const segmentsX = Math.max(192, Math.ceil(width));
  const segmentsZ = Math.max(124, Math.ceil(depth));
  const cols = segmentsX + 1;
  const phase = Array.from({ length: 5 }, () => rng() * Math.PI * 2);
  const heights = new Float32Array(cols * (segmentsZ + 1));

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

  for (let iz = 0; iz <= segmentsZ; iz++) {
    const z = minZ + iz * depth / segmentsZ;
    for (let ix = 0; ix <= segmentsX; ix++) {
      const x = minX + ix * width / segmentsX;
      heights[iz * cols + ix] = sampleHeight(x, z);
    }
  }

  function getHeightAt(x, z) {
    const fx = clamp((x - minX) / width * segmentsX, 0, segmentsX);
    const fz = clamp((z - minZ) / depth * segmentsZ, 0, segmentsZ);
    const ix = Math.min(segmentsX - 1, Math.floor(fx));
    const iz = Math.min(segmentsZ - 1, Math.floor(fz));
    const tx = fx - ix;
    const tz = fz - iz;

    return heights[iz * cols + ix] * (1 - tx) * (1 - tz) +
           heights[iz * cols + ix + 1] * tx * (1 - tz) +
           heights[(iz + 1) * cols + ix] * (1 - tx) * tz +
           heights[(iz + 1) * cols + ix + 1] * tx * tz;
  }

  return { heights, segmentsX, segmentsZ, getHeightAt };
}
