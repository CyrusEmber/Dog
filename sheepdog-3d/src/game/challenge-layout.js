import { createRandom } from '../core/random.js';
import { sheepYieldDistance } from '../entities/sheep-personalities.js';
import { getFieldBounds } from '../world/field.js';
import { createLevelPenLayouts, keepSpawnInsideStoneWall } from '../world/enclosure-layout.js';
import { getPropPreviewFootprint } from '../world/prop-layout.js';
import { BODY_WIDTH_VARIATION, sheepContactBody, sheepSize } from '../world/sheep-size.js';
import { CAMPAIGN } from './campaign.js';

const distance = ([x, z], [otherX, otherZ]) => Math.hypot(x - otherX, z - otherZ);

function segmentDistance([x, z], { x1, z1, x2, z2 }) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - x1 - t * dx, z - z1 - t * dz);
}

// Vary the number, side and centres of grazing groups without changing the
// role of the river, colour teams or feeding grounds in each challenge.
function grazingGroups(name, level, rng, centralMeadow) {
  const group = (sheep, x, z) => ({ sheep, center: [x + rng.range(-1.5, 1.5), z + rng.range(-1.5, 1.5)] });
  const sheep = level.sheep.map((entry, index) => ({ entry, index }));
  const side = rng.sign();
  const lateral = x => side * x + (side > 0 ? 3 : 0);
  switch (name) {
    case 'party-meadow': {
      const count = rng() < 0.45 ? sheep.length : rng.int(9, 12);
      const groups = [group(sheep.slice(0, count), side * (centralMeadow ? rng.range(5.5, 8) : rng.range(11.5, 14)), 2)];
      if (count < sheep.length) groups.push(group(sheep.slice(count), side * rng.range(20, 22), centralMeadow ? 4 : 8.5));
      return groups;
    }
    case 'party-narrow': {
      const count = rng.int(8, 10);
      return [group(sheep.slice(0, count), lateral(15), 2),
        group(sheep.slice(count), -side * 16 + (side < 0 ? 3 : 0), 1)];
    }
    case 'party-colors':
      return [group(sheep.filter(({ entry }) => entry.team === 'red'), -28, rng.range(1, 6)),
        group(sheep.filter(({ entry }) => entry.team === 'blue'), 28, rng.range(1, 6))];
    case 'party-bridge': {
      const count = rng.int(9, 12);
      return [group(sheep.slice(0, count), lateral(16), 12),
        group(sheep.slice(count), -side * 16 + (side < 0 ? 3 : 0), 12)];
    }
    case 'party-food': {
      const count = rng.int(10, 13);
      const other = rng.int(6, 8);
      return [group(sheep.slice(0, count), lateral(16), 5),
        group(sheep.slice(count, count + other), -side * 19 + (side < 0 ? 3 : 0), 5),
        group(sheep.slice(count + other), lateral(26), 12)];
    }
  }
}

function layoutRules(level) {
  const bounds = getFieldBounds(level);
  const pens = createLevelPenLayouts(level, bounds);
  const { sheepScale, sizeVariation } = sheepSize(level);
  const body = sheepContactBody(sheepScale * (1 + sizeVariation), 1 + BODY_WIDTH_VARIATION);
  const bodyRadius = Math.max(body.side, body.front);
  const food = [...(level.food ?? []), ...(level.chaosFood ?? [])];
  const [dogX, dogZ] = level.dogStart;
  const dogSide = dogX > (bounds.minX + bounds.maxX) / 2 ? -1 : 1;
  const dogs = Array.from({ length: 4 }, (_, i) => [dogX + dogSide * 2.7 * i, dogZ]);

  function clearPen(pos, radius, clearance, queueDepth) {
    return pens.every(pen => {
      const [x, z] = pen.toLocal(...pos);
      const lateral = Math.abs(x);
      const margin = radius + clearance;
      // Exclude pen interiors and preserve the approach from in front of the wings.
      if (lateral < pen.halfWidth + radius && z > -radius && z < pen.depth + radius) return false;
      if (lateral < pen.width / 2 + 2.7 + radius && z > -queueDepth - radius && z < radius) return false;
      return pen.segments.every(segment => segmentDistance(pos, segment) >= margin + segment.thickness / 2);
    });
  }

  function clearShore([x, z], radius, clearance) {
    if (!level.river) return true;
    const { z: riverZ, width, bridgeX, bridgeWidth } = level.river;
    return z >= riverZ + width / 2 + radius + clearance &&
      (Math.abs(x - bridgeX) >= bridgeWidth / 2 + 3 + radius || z >= riverZ + 15 + radius);
  }

  function clearWall(pos, margin) {
    return distance(pos, keepSpawnInsideStoneWall(pos, bounds, margin)) < 1e-6;
  }

  return {
    bodyRadius,
    sheep(pos, entry) {
      return clearWall(pos, bodyRadius + 3) && clearPen(pos, bodyRadius, 0.6, 8) &&
        clearShore(pos, bodyRadius, 1) && food.every(point => distance(pos, point) >= 2.3) &&
        dogs.every(point => distance(pos, point) >= sheepYieldDistance(entry.personality) + 0.5);
    },
    rock({ pos, radius }, rocks) {
      return clearWall(pos, radius + 3) && clearPen(pos, radius, 2.5, 7.5) &&
        clearShore(pos, radius, 2.8) && food.every(point => distance(pos, point) >= radius + 2) &&
        dogs.every(point => distance(pos, point) >= radius + 2) &&
        rocks.every(other => distance(pos, other.pos) >= radius + other.radius + 3);
    }
  };
}

function placeSheep(name, groups, rules, rocks, rng) {
  const placed = [];
  for (const { sheep, center } of groups) {
    const flock = [];
    const radius = Math.sqrt(sheep.length) * 1.8;
    for (const { entry, index } of sheep) {
      let pos;
      // Start a compact flock and expand it from existing neighbours. The
      // bounded radius and attachment distance prevent lone spawn outliers.
      for (let attempt = 0; attempt < 100; attempt++) {
        const [x, z] = flock.length ? rng.pick(flock).pos : center;
        const angle = rng.range(0, Math.PI * 2);
        const step = flock.length ? rng.range(2.3, 3.65) : rng.range(0, 0.7);
        const candidate = [x + Math.cos(angle) * step, z + Math.sin(angle) * step];
        if (distance(candidate, center) > radius || !rules.sheep(candidate, entry) ||
          (name === 'party-meadow' && Math.abs(candidate[0]) > 24)) continue;
        if (rocks.some(rock => distance(candidate, rock.pos) < rock.radius + 1.75)) continue;
        if (flock.some(other => distance(candidate, other.pos) < 2 * rules.bodyRadius + 0.23)) continue;
        if (placed.some(other => distance(candidate, other.pos) < 6)) continue;
        pos = candidate;
        break;
      }
      if (!pos) return null;
      flock.push({ entry, index, pos });
    }
    if (flock.some(({ entry, pos }) => entry.sizeClass === 'lamb' && !flock.some(other =>
      other.entry.sizeClass !== 'lamb' && distance(pos, other.pos) <= 4.2))) return null;
    placed.push(...flock);
  }
  return placed.sort((a, b) => a.index - b.index).map(({ entry, pos }) => ({ ...entry, pos }));
}

// Local coordinates face the first flock. Each pair adds another decision:
// intercept or jump, steer between shoulders, then manage the outer flanks.
// [lateral metres, z, yaw in radians] follows the level's gate / river geometry.
const ROUTES = {
  'party-meadow': [
    [4, 11.9, -0.65], [9.3, -2.8, 0.68],
    [13.1, 9.2, -1.04], [-7.9, -0.6, -1.1],
    [18.9, -3.3, -0.55], [-5.6, 9.7, -0.36]
  ],
  'party-narrow': [
    [5.8, 12, -0.9], [8.4, -3.2, 1.36],
    [14.8, 11.8, -1.1], [-8.2, -2, -1.36],
    [-10.5, 10, -0.83], [18.7, -5.4, 0.35]
  ],
  'party-colors': [
    [10.5, 13.4, -1.1], [24.6, -3, 0.6],
    [-11.8, 13, 1.1], [-24.7, -2.9, -0.6],
    [20.7, 9.2, -0.7], [-20.7, 9.2, 0.7]
  ],
  'party-bridge': [
    [7.6, 18.7, -0.95], [9.6, 10, 1.25],
    [-10.7, 19.3, 1.08], [-9.6, 9.3, -1.25],
    [19, 20.4, -0.4], [-20, 20.5, 0.4]
  ],
  'party-food': [
    [8.3, 18.3, -0.92], [12.4, -2.3, 0.55],
    [16.7, 15.7, -1.25], [-12.4, -2, -0.55],
    [-15.4, 14.8, -1.05], [22, -3, -0.5]
  ]
};
const GROUPS = ['shortcut', 'split', 'detour', 'channel', 'bend', 'flank'];

function rockCluster(group, [x, z, angle], side, rng) {
  const low = group === 'shortcut' || group === 'bend';
  const yaw = angle + rng.range(-0.22, 0.22);
  const cx = x + rng.range(-1, 1);
  const cz = z + rng.range(-0.8, 0.8);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  function rock(type, size, dx, dz) {
    const pos = [side * (cx + c * dx + s * dz), cz - s * dx + c * dz];
    const prop = { group, type, pos, size, yaw: side * (yaw + rng.range(-0.38, 0.38)) };
    const radius = Math.max(...getPropPreviewFootprint(prop).map(point => distance(point, pos)));
    return { ...prop, radius };
  }
  // Overlap the feet of companions so no sheep-sized pocket opens in a ridge.
  const size = low ? rng.range(0.9, 1) : rng.range(0.96, 1.08);
  const rocks = [rock(low ? 'rock-medium' : 'rock-crag', size, 0, 0)];
  for (const sign of [-1, 1]) {
    const offset = sign * size * (low ? 1.42 : 2.52);
    rocks.push(rock('rock-medium', low ? rng.range(0.71, 0.82) : rng.range(0.85, 1.1),
      offset, rng.range(-0.32, 0.32)));
  }
  if (rng() < 0.5) rocks.push(rock('rock-small', rng.range(1.2, 1.6), rng.sign() * size, size * (low ? 0.74 : 1.4)));
  return rocks;
}

function planRocks(name, side, rules, rng) {
  const rocks = [];
  for (const [index, anchor] of ROUTES[name].entries()) {
    let cluster;
    for (let attempt = 0; attempt < 16; attempt++) {
      cluster = rockCluster(GROUPS[index], anchor, side, rng);
      if (cluster.every(prop => rules.rock(prop, rocks))) break;
      cluster = null;
    }
    if (!cluster) return null;
    rocks.push(...cluster);
  }
  return rocks;
}

function tryLayout(name, level, rules, rng, tier) {
  const centralMeadow = name === 'party-meadow' && rng() < 0.5;
  const terrainRng = createRandom(rng.seed).fork();
  const count = tier === 'a' ? 2 : tier === 'c' ? 6 : 4;
  for (let attempt = 0; attempt < 48; attempt++) {
    const groups = grazingGroups(name, level, rng, centralMeadow);
    // Reserve all six clusters before placing any sheep. Lower tiers only
    // remove rocks, keeping identical grazing groups and individual spawns.
    const rocks = planRocks(name, Math.sign(groups[0].center[0]), rules, terrainRng);
    if (!rocks) continue;
    const sheep = placeSheep(name, groups, rules, rocks, rng);
    if (!sheep) continue;
    const props = rocks.filter(rock => GROUPS.indexOf(rock.group) < count).map(({ radius, ...prop }) => prop);
    return { ...level, sheep, props };
  }
  return null;
}

// The level seed continues to drive terrain and behaviour independently of
// this session's layout seed. Only formal challenges get new spawn positions.
export function createChallengeLayout(name, level, layoutSeed, tier = 'b') {
  if (!Object.hasOwn(CAMPAIGN, name) || !Number.isInteger(layoutSeed)) return level;
  const rules = layoutRules(level);
  return tryLayout(name, level, rules, createRandom(layoutSeed), tier) ??
    tryLayout(name, level, rules, createRandom(0), tier) ?? level;
}
