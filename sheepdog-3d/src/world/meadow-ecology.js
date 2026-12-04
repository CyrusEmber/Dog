import { Color } from 'three';
import { lerp, saturate, smoothstep } from '../core/math.js';
import { sampleMeadowColor, sampleWindPatch } from './meadow.js';

const ROOT_CELL = 0.8;
const SPECIES = [
  {
    moisture: 0.32, shade: 0.16, radius: 0.20, reach: 0.75, competition: 0.98, blades: 28,
    height: [0.07, 0.59], width: [0.021, 0.048], bend: [0.43, 0.79], stiffness: 0.73,
    young: new Color('#a0c448'), mature: new Color('#639036'), old: new Color('#738140')
  },
  {
    moisture: 0.72, shade: 0.24, radius: 0.31, reach: 0.96, competition: 0.82, blades: 32,
    height: [0.29, 1.0], width: [0.028, 0.071], bend: [0.60, 1.12], stiffness: 0.43,
    young: new Color('#aed950'), mature: new Color('#6da33c'), old: new Color('#879647')
  },
  {
    moisture: 0.56, shade: 0.74, radius: 0.23, reach: 0.64, competition: 1.18, blades: 28,
    height: [0.14, 0.76], width: [0.023, 0.058], bend: [0.43, 0.91], stiffness: 0.57,
    young: new Color('#96c058'), mature: new Color('#4e8742'), old: new Color('#687e46')
  }
];

function habitatAt(terrain, trees, x, z, wind) {
  const h = terrain.getHeightAt(x, z);
  const west = terrain.getHeightAt(x - 1.2, z);
  const east = terrain.getHeightAt(x + 1.2, z);
  const north = terrain.getHeightAt(x, z - 1.2);
  const south = terrain.getHeightAt(x, z + 1.2);
  const grade = Math.hypot(east - west, south - north) / 2.4;
  const basin = (west + east + north + south) * 0.25 - h;
  const aspect = ((east - west) * wind.x + (south - north) * wind.y) / 2.4;
  const patch = sampleWindPatch(x * wind.x + z * wind.y, z * wind.x - x * wind.y);
  let shade = 0;
  let windbreak = 0;
  for (const [tx, tz] of trees) {
    const dx = x - tx;
    const dz = z - tz;
    shade = Math.max(shade, 1 - smoothstep(0.95, 3.1, Math.hypot(dx, dz)));
    const downstream = dx * wind.x + dz * wind.y;
    const crosswind = dz * wind.x - dx * wind.y;
    const wake = smoothstep(-0.5, 1.0, downstream) * (1 - smoothstep(1.9, 8.5, downstream))
      * (1 - smoothstep(0.8, 2.8, Math.abs(crosswind)));
    windbreak = Math.max(windbreak, wake);
  }
  const moisture = saturate(0.50 - h * 0.13 + basin * 3.4 - grade * 0.74
    + aspect * 0.27 + (patch - 0.5) * 0.39 + shade * 0.17);
  const exposure = saturate(0.83 + aspect - windbreak * 0.47 + (patch - 0.5) * 0.20);
  return { moisture, shade, patch, exposure };
}

export function growMeadow(terrain, vegetation, rng, wind, spacing = 1) {
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const { trees = [] } = vegetation ?? {};
  const cols = Math.ceil((maxX - minX) / ROOT_CELL);
  const rows = Math.ceil((maxZ - minZ) / ROOT_CELL);
  const buckets = Array.from({ length: cols * rows }, () => []);
  const crowns = [];

  function seedAt(x, z, generation, parentSpecies) {
    if (x < minX || x >= maxX || z < minZ || z >= maxZ) return null;
    if (terrain.cover.isCovered(x, z)) return null;
    const habitat = habitatAt(terrain, trees, x, z, wind);
    let fitness = -Infinity;
    let species;
    for (const type of SPECIES) {
      const score = 1 - Math.abs(type.moisture - habitat.moisture) * 1.35
        - Math.abs(type.shade - habitat.shade) * 0.86
        + (type === parentSpecies ? 0.16 : 0) + rng.range(-0.16, 0.16);
      if (score > fitness) {
        fitness = score;
        species = type;
      }
    }
    return { x, z, generation, species, fitness: saturate(fitness), habitat };
  }

  // 冠径之和和邻株遮蔽半径都小于分桶边长，附近九个桶涵盖竞争邻株。
  function nearby(x, z, visit) {
    const col = Math.floor((x - minX) / ROOT_CELL);
    const row = Math.floor((z - minZ) / ROOT_CELL);
    for (let iz = Math.max(0, row - 1); iz <= Math.min(rows - 1, row + 1); iz++) {
      for (let ix = Math.max(0, col - 1); ix <= Math.min(cols - 1, col + 1); ix++) {
        for (const crown of buckets[iz * cols + ix]) visit(crown);
      }
    }
    return buckets[row * cols + col];
  }

  function recruit(seeds) {
    seeds.sort((a, b) => b.fitness - a.fitness);
    const cohort = [];
    for (const crown of seeds) {
      const { x, z, species, fitness } = crown;
      let roots = 0;
      let canopy = 0;
      const bucket = nearby(x, z, (other) => {
        const distance = Math.hypot(x - other.x, z - other.z);
        roots += (1 - smoothstep(0, species.radius + other.radius, distance)) * (0.66 + other.vigor * 0.34);
        canopy += (1 - smoothstep(other.radius * 0.55, other.radius * 1.9, distance))
          * other.vigor * other.species.height[1];
      });
      const pressure = roots + canopy * (1 - species.shade) * 0.46;
      if (pressure > species.competition * (0.58 + fitness * 0.64)) continue;
      crown.vigor = saturate(fitness * (1 - pressure * 0.43));
      crown.radius = species.radius * lerp(0.62, 1.23, crown.vigor);
      bucket.push(crown);
      cohort.push(crown);
      crowns.push(crown);
    }
    return cohort;
  }

  function seedBank(step, generation) {
    step *= spacing;
    const seeds = [];
    for (let z = minZ; z < maxZ; z += step) {
      for (let x = minX; x < maxX; x += step) {
        const seed = seedAt(x + rng.range(0, step), z + rng.range(0, step), generation);
        if (seed) seeds.push(seed);
      }
    }
    return seeds;
  }

  let cohort = recruit(seedBank(0.91, 0));
  for (let generation = 1; generation <= 3; generation++) {
    const seeds = [];
    for (const parent of cohort) {
      if (rng() > lerp(0.37, 0.95, parent.vigor)) continue;
      const angle = rng.range(0, Math.PI * 2);
      const spread = parent.species.reach * rng.range(0.22, 1.0);
      const drift = spread * 0.42 * parent.habitat.exposure;
      const child = seedAt(parent.x + Math.cos(angle) * spread + wind.x * drift,
                           parent.z + Math.sin(angle) * spread + wind.y * drift,
                           generation, parent.species);
      if (child) seeds.push(child);
    }
    cohort = recruit(seeds);
  }
  recruit(seedBank(0.66, 4));

  // 低矮分蘖偏向定植在成熟冠层漏光的空隙。用下风偏移估算叶冠覆盖，
  // 让补苗集中在俯视会露底的地方，并继续接受同一套根区竞争。
  const understory = seedBank(0.40, 5).filter(({ x, z }) => {
    let lightBlock = 0;
    nearby(x, z, (other) => {
      const dx = x - other.x;
      const dz = z - other.z;
      const along = (dx * wind.x + dz * wind.y - 0.07) / 1.15;
      const across = dz * wind.x - dx * wind.y;
      const gap = Math.hypot(along, across);
      lightBlock += (1 - smoothstep(other.radius * 0.66, 0.072 + other.radius * 1.36, gap)) * other.vigor;
    });
    return lightBlock < 0.42;
  });
  recruit(understory);

  // 最终冠层遮蔽取定植完成后的邻株密度，与种子进入分桶的先后无关。
  for (const crown of crowns) {
    let cover = 0;
    nearby(crown.x, crown.z, (other) => {
      const distance = Math.hypot(crown.x - other.x, crown.z - other.z);
      cover += (1 - smoothstep(0, crown.radius + other.radius, distance)) * other.vigor * other.species.height[1];
    });
    crown.cover = saturate(cover * 0.58);
  }
  return crowns;
}

export function plantMeadowLeaves(terrain, vegetation, rng, wind, lowQuality, chunkSize, spacing = 1) {
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const chunkCols = Math.ceil((maxX - minX) / chunkSize);
  const crowns = growMeadow(terrain, vegetation, rng, wind, spacing);
  const field = new Map();
  const localColor = new Color();
  const tint = new Color();
  const windYaw = Math.atan2(wind.y, wind.x);
  const leafDensity = 1 / spacing ** 2;
  const leafSpread = Math.sqrt(spacing);

  for (const crown of crowns) {
    const { x, z, species, vigor, radius, generation, habitat } = crown;
    const understory = generation === 5;
    const count = Math.round(species.blades * lerp(0.68, 1.10, vigor) * (understory ? 0.42 : 1) * leafDensity);
    const phase = rng.range(0, Math.PI * 2);
    const patchYaw = windYaw + (habitat.patch - 0.5) * 1.45;
    const downwindX = Math.cos(patchYaw);
    const downwindZ = Math.sin(patchYaw);
    sampleMeadowColor(x, z, localColor);
    for (let i = 0; i < count; i++) {
      const radial = phase + i * 2.39996323 + rng.range(-0.23, 0.23);
      const offset = radius * Math.sqrt((i + 0.5) / count) * leafSpread;
      const along = Math.cos(radial) * offset * 1.62;
      const across = Math.sin(radial) * offset * 1.04;
      const rx = x + along * downwindX - across * downwindZ;
      const rz = z + along * downwindZ + across * downwindX;
      if (rx < minX || rx >= maxX || rz < minZ || rz >= maxZ) continue;
      if (terrain.cover.isCovered(rx, rz)) continue;
      const age = saturate(i / count * 0.78 + rng.range(0, 0.24) + (2 - generation) * 0.035);
      const outward = radial + patchYaw;
      const yaw = Math.atan2(0.61 * Math.sin(outward) + 0.73 * downwindZ,
                             0.61 * Math.cos(outward) + 0.73 * downwindX);
      const height = saturate(lerp(species.height[0], species.height[1], Math.sin(age * Math.PI * 0.79))
        * lerp(0.67, 1.13, vigor) + rng.range(-0.12, 0.12)) * (understory ? 0.52 : 1);
      const width = rng.range(...species.width) * lerp(0.77, 1.20, age) * (understory ? 1.19 : 1) * leafSpread;
      const bend = rng.range(...species.bend) * lerp(0.45, 1.17, age) * (understory ? 1.55 : 1);
      const twist = rng.range(-1.04, 1.04) * lerp(0.43, 1.0, age);
      const stiffness = saturate(species.stiffness + rng.range(-0.13, 0.13));
      const phaseOffset = rng();
      if (lowQuality && i % 5 === 4) continue;
      const key = Math.floor((rz - minZ) / chunkSize) * chunkCols + Math.floor((rx - minX) / chunkSize);
      if (!field.has(key)) {
        field.set(key, Array.from({ length: 2 }, () => ({ roots: [], shapes: [], leaves: [], tints: [], habitat: [] })));
      }
      const data = field.get(key)[Number(i % 3 !== 0)];
      tint.lerpColors(species.young, species.mature, smoothstep(0.09, 0.66, age));
      tint.lerp(species.old, smoothstep(0.74, 1.0, age)).lerp(localColor, 0.24);
      tint.multiplyScalar(lerp(0.86, 1.12, vigor) * (1 - habitat.shade * 0.09));
      data.roots.push(rx, terrain.getHeightAt(rx, rz) - 0.024, rz);
      data.shapes.push(yaw, height, width, bend);
      data.leaves.push(twist, stiffness, age, phaseOffset);
      data.tints.push(tint.r, tint.g, tint.b);
      data.habitat.push(habitat.exposure, crown.cover);
    }
  }
  return field;
}
