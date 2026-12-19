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
    bodyRadius, pens,
    sheep(pos, entry) {
      return clearWall(pos, bodyRadius + 3) && clearPen(pos, bodyRadius, 0.6, 8) &&
        clearShore(pos, bodyRadius, 1) && food.every(point => distance(pos, point) >= 2.3) &&
        dogs.every(point => distance(pos, point) >= sheepYieldDistance(entry.personality) + 0.5);
    },
    rock(pos, radius, sheep, rocks) {
      return clearWall(pos, radius + 4) && clearPen(pos, radius, 3.6, 16) &&
        clearShore(pos, radius, 4) && food.every(point => distance(pos, point) >= radius + 3.5) &&
        dogs.every(point => distance(pos, point) >= radius + 3.6) &&
        sheep.every(entry => distance(pos, entry.pos) >= radius + 3) &&
        rocks.every(other => distance(pos, other.pos) >= radius + other.radius + 4);
    }
  };
}

function placeSheep(name, groups, rules, rng) {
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

function rockLayout(name, level, groups, sheep, rules, rng) {
  const rocks = [];
  const count = rng.int(1, 2);
  const routes = groups.map(group => {
    const pen = rules.pens.find(pen => pen.team === group.sheep[0].entry.team) ?? rules.pens[0];
    const target = level.river
      ? [level.river.bridgeX, level.river.z + level.river.width / 2 + 2]
      : [pen.position[0], pen.position[2]];
    const start = [0, 1].map(axis => group.sheep.reduce((sum, { index }) =>
      sum + sheep[index].pos[axis], 0) / group.sheep.length);
    return { start, target };
  });
  for (let i = 0; i < count; i++) {
    for (let attempt = 0; attempt < 90; attempt++) {
      const { start, target } = rng.pick(routes);
      const t = rng.range(0.3, 0.66);
      const meadowFlank = name === 'party-meadow' && (Math.abs(start[0]) < 11 || rng() < 0.75);
      // For a central first flock, keep its direct lane clear and offer a
      // side rock that changes how the dog circles and redirects the group.
      const pos = meadowFlank
        ? [Math.sign(start[0]) * rng.range(8, 19), target[1] + rng.range(5, 21)]
        : start.map((value, axis) => value + (target[axis] - value) * t + rng.range(-0.8, 0.8));
      const type = rng.pick(['rock-medium', 'rock-large']);
      const size = type === 'rock-large' ? rng.range(0.62, 0.88) : rng.range(1.15, 1.55);
      const prop = { type, pos, size, yaw: rng.range(-Math.PI, Math.PI) };
      const radius = Math.max(...getPropPreviewFootprint(prop).map(point => distance(point, pos)));
      if (meadowFlank && segmentDistance(pos, { x1: start[0], z1: start[1], x2: target[0], z2: target[1] }) > radius + 6) continue;
      if (!rules.rock(pos, radius, sheep, rocks)) continue;
      rocks.push({ ...prop, radius });
      break;
    }
  }
  return rocks.length ? rocks.map(({ radius, ...prop }) => prop) : null;
}

function tryLayout(name, level, rules, rng) {
  const centralMeadow = name === 'party-meadow' && rng() < 0.5;
  for (let attempt = 0; attempt < 48; attempt++) {
    const groups = grazingGroups(name, level, rng, centralMeadow);
    const sheep = placeSheep(name, groups, rules, rng);
    if (!sheep) continue;
    const props = rockLayout(name, level, groups, sheep, rules, rng);
    if (props) return { ...level, sheep, props };
  }
  return null;
}

// The level seed continues to drive terrain and behaviour independently of
// this session's layout seed. Only formal challenges get new spawn positions.
export function createChallengeLayout(name, level, layoutSeed) {
  if (!Object.hasOwn(CAMPAIGN, name) || !Number.isInteger(layoutSeed)) return level;
  const rules = layoutRules(level);
  // A known deterministic stream gives the same validated fallback if an
  // exceptionally unlucky seed exhausts the bounded placement attempts.
  return tryLayout(name, level, rules, createRandom(layoutSeed)) ??
    tryLayout(name, level, rules, createRandom(0)) ?? level;
}
