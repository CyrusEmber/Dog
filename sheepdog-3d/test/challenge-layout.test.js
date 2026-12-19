import assert from 'node:assert/strict';
import { test } from 'node:test';
import { campaignNames, LESSONS } from '../src/game/campaign.js';
import { createChallengeLayout } from '../src/game/challenge-layout.js';
import { getLevel, parseLevel } from '../src/game/level-loader.js';
import { sheepYieldDistance } from '../src/entities/sheep-personalities.js';
import { createLevelPenLayouts, createStoneWallLayout, keepSpawnInsideStoneWall } from '../src/world/enclosure-layout.js';
import { getFieldBounds } from '../src/world/field.js';
import { getPropCollider, getPropPreviewFootprint } from '../src/world/prop-layout.js';
import { BODY_WIDTH_VARIATION, GATE_POST_WIDTH, sheepContactBody } from '../src/world/sheep-size.js';

const distance = ([x, z], [otherX, otherZ]) => Math.hypot(x - otherX, z - otherZ);
const body = sheepContactBody(1.15, 1 + BODY_WIDTH_VARIATION);
const reach = Math.max(body.side, body.front);
const rockRadius = prop => Math.max(...getPropPreviewFootprint(prop).map(vertex => distance(vertex, prop.pos)));
const terrainGroups = ['shortcut', 'split', 'detour', 'channel', 'bend', 'flank'];

function segmentDistance([x, z], { x1, z1, x2, z2 }) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared ? Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / lengthSquared)) : 0;
  return Math.hypot(x - x1 - t * dx, z - z1 - t * dz);
}

function groupsOf(sheep) {
  let groups = [];
  for (const entry of sheep) {
    const touching = groups.filter(group => group.some(other => distance(entry.pos, other.pos) < 6));
    groups = groups.filter(group => !touching.includes(group));
    groups.push([entry, ...touching.flat()]);
  }
  return groups.sort((a, b) => b.length - a.length);
}

test('only the five formal challenges receive repeatable, varied layouts', () => {
  for (const name of [...Object.keys(LESSONS), 'default', 'pasture-c', 'test', 'local:party-meadow']) {
    const level = getLevel(name) ?? { sheep: [] };
    for (const tier of ['a', 'b', 'c']) assert.equal(createChallengeLayout(name, level, 12, tier), level);
  }
  for (const name of campaignNames) {
    const level = getLevel(name);
    const original = structuredClone(level);
    const signatures = new Set();
    const props = new Set();
    const seeds = [...Array.from({ length: 128 }, (_, seed) => seed), 0xffffffff, -1, 2 ** 31];
    for (const seed of seeds) {
      const layout = createChallengeLayout(name, level, seed, 'c');
      assert.notEqual(layout, level);
      assert.deepEqual(layout, createChallengeLayout(name, level, seed, 'c'));
      assert.deepEqual(parseLevel(JSON.stringify(layout)), layout);
      assert.deepEqual({ ...layout, sheep: original.sheep, props: original.props }, original);
      assert.deepEqual(layout.sheep.map(({ pos, ...entry }) => entry), original.sheep.map(({ pos, ...entry }) => entry));
      signatures.add(JSON.stringify(layout.sheep.map(entry => entry.pos)));
      props.add(JSON.stringify(layout.props));
      for (const [tier, groupCount] of [['a', 2], ['b', 4]]) {
        const smaller = createChallengeLayout(name, level, seed, tier);
        assert.deepEqual(smaller.sheep, layout.sheep, `${name} seed ${seed}: sheep moved between tiers`);
        const expected = layout.props.filter(prop => terrainGroups.slice(0, groupCount).includes(prop.group));
        assert.deepEqual(smaller.props, expected);
        assert.deepEqual(smaller.props, layout.props.slice(0, expected.length));
        assert.deepEqual(parseLevel(JSON.stringify(smaller)), smaller);
        if (tier === 'b') assert.deepEqual(createChallengeLayout(name, level, seed), smaller);
      }
    }
    assert.deepEqual(level, original);
    // -1 and 0xffffffff intentionally normalize to the same unsigned seed.
    assert.equal(signatures.size, seeds.length - 1, `${name} should never collapse to a fixed fallback`);
    assert.equal(props.size, seeds.length - 1);
  }
});

test('groups and actual rock footprints leave sheep, starting dogs, gates and shore clear', () => {
  const meadowCounts = new Set();
  let centralMeadows = 0;
  for (const name of campaignNames) {
    const original = getLevel(name);
    for (let seed = 0; seed < 128; seed++) {
      const layout = createChallengeLayout(name, original, seed, 'c');
      const bounds = getFieldBounds(layout);
      const pens = createLevelPenLayouts(layout, bounds);
      const rocks = layout.props.map(prop => ({ ...prop, radius: rockRadius(prop) }));
      const food = [...(layout.food ?? []), ...(layout.chaosFood ?? [])];
      const groups = groupsOf(layout.sheep);
      const dogs = Array.from({ length: 4 }, (_, i) => [layout.dogStart[0] + i * 2.7, layout.dogStart[1]]);
      assert.deepEqual([...new Set(rocks.map(rock => rock.group))], terrainGroups);
      for (const group of terrainGroups) {
        const count = rocks.filter(rock => rock.group === group).length;
        assert.ok(count >= 3 && count <= 4, `${name} seed ${seed}: ${group} has ${count} rocks`);
      }
      const heights = group => rocks.filter(rock => rock.group === group).map(rock => getPropCollider(rock).top);
      assert.ok(heights('shortcut').every(top => top < 1.5), 'dog can jump over the low shortcut rocks');
      assert.ok(heights('split').some(top => top > 1.5), 'split rocks obstruct a normal dog jump');
      if (name === 'party-meadow') {
        assert.ok(groups.length <= 2 && groups[0].length >= 9);
        assert.ok(layout.sheep.every(({ pos }) => Math.abs(pos[0]) <= 24));
        meadowCounts.add(groups.length);
        const centerX = groups[0].reduce((sum, { pos }) => sum + pos[0], 0) / groups[0].length;
        if (Math.abs(centerX) < 10) centralMeadows++;
      }
      if (name === 'party-colors') {
        assert.deepEqual(groups.map(group => group.length), [10, 10]);
        assert.ok(groups.every(group => group.every(entry => entry.team === group[0].team)));
        assert.ok(layout.sheep.every(entry => entry.team === 'red' ? entry.pos[0] < 0 : entry.pos[0] > 0));
      }
      for (const [i, sheep] of layout.sheep.entries()) {
        const { pos, personality, team, sizeClass } = sheep;
        assert.deepEqual(keepSpawnInsideStoneWall(pos, bounds, reach + 3), pos);
        assert.ok(dogs.every(dog => distance(pos, dog) > sheepYieldDistance(personality)));
        assert.ok(layout.sheep.slice(i + 1).every(other => distance(pos, other.pos) >= reach * 2 + 0.2));
        assert.ok(rocks.every(rock => distance(pos, rock.pos) >= rock.radius + 1.75));
        assert.ok(food.every(point => distance(pos, point) > 2));
        if (sizeClass === 'lamb') assert.ok(layout.sheep.some(other =>
          other.team === team && other.sizeClass !== 'lamb' && distance(pos, other.pos) <= 4.2));
        for (const pen of pens) {
          const [x, z] = pen.toLocal(...pos);
          assert.ok(Math.abs(x) >= pen.width / 2 + 2.7 + reach || z <= -8 - reach || z >= reach);
          assert.ok(Math.abs(x) >= pen.halfWidth + reach || z <= -reach || z >= pen.depth + reach);
          assert.ok(pen.segments.every(segment => segmentDistance(pos, segment) > reach + 0.5));
        }
        if (layout.river) assert.ok(pos[1] >= layout.river.z + layout.river.width / 2 + reach + 1);
      }
      for (const [i, rock] of rocks.entries()) {
        assert.ok(['rock-small', 'rock-medium', 'rock-crag'].includes(rock.type));
        assert.deepEqual(keepSpawnInsideStoneWall(rock.pos, bounds, rock.radius + 3), rock.pos);
        assert.ok(rocks.slice(i + 1).every(other => other.group === rock.group ||
          distance(rock.pos, other.pos) >= rock.radius + other.radius + 3));
        assert.ok(dogs.every(dog => distance(dog, rock.pos) >= rock.radius + 2));
        assert.ok(food.every(point => distance(point, rock.pos) >= rock.radius + 2));
        for (const pen of pens) {
          const [x, z] = pen.toLocal(...rock.pos);
          assert.ok(Math.abs(x) >= pen.width / 2 + 2.7 + rock.radius || z <= -7.5 - rock.radius || z >= rock.radius);
          assert.ok(Math.abs(x) >= pen.halfWidth + rock.radius || z <= -rock.radius || z >= pen.depth + rock.radius);
          assert.ok(pen.segments.every(segment => segmentDistance(rock.pos, segment) >= rock.radius + 2.5 + segment.thickness / 2));
        }
        if (layout.river) {
          assert.ok(rock.pos[1] >= layout.river.z + layout.river.width / 2 + rock.radius + 2.8);
          assert.ok(Math.abs(rock.pos[0] - layout.river.bridgeX) >= layout.river.bridgeWidth / 2 + 3 + rock.radius ||
            rock.pos[1] >= layout.river.z + 15 + rock.radius);
        }
      }
    }
  }
  assert.deepEqual(meadowCounts, new Set([1, 2]));
  assert.ok(centralMeadows >= 40 && centralMeadows <= 88, 'meadow alternates central and lateral grazing groups');
});

test('rock footprints interrupt a direct approach or an outside flank in each challenge', () => {
  // Intersect the actual rotated hull edges, not enclosing circles.
  const side = ([ax, az], [bx, bz], [x, z]) => (bx - ax) * (z - az) - (bz - az) * (x - ax);
  function crosses(a, b, hull) {
    return hull.some((p, i) => {
      const q = hull[(i + 1) % hull.length];
      return side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0;
    });
  }
  for (const name of campaignNames) {
    const level = getLevel(name);
    let affected = 0;
    for (let seed = 0; seed < 128; seed++) {
      const { dogStart, sheep, props } = createChallengeLayout(name, level, seed);
      const flock = groupsOf(sheep).find(group => group.includes(sheep[0]));
      const [x, z] = [0, 1].map(i => flock.reduce((sum, s) => sum + s.pos[i], 0) / flock.length);
      const flank = [x + Math.sign(x) * 6, z + 4];
      if (props.some(prop => {
        const hull = getPropPreviewFootprint(prop);
        return crosses(dogStart, [x, z], hull) || crosses(dogStart, flank, hull);
      })) affected++;
    }
    assert.ok(affected >= 0.9 * 128, `${name}: only ${affected}/128 layouts affect the dog approach`);
  }
});

function reachableCells(layout, pen) {
  const bounds = getFieldBounds(layout);
  const pens = createLevelPenLayouts(layout, bounds);
  const rocks = layout.props.map(prop => ({ pos: prop.pos, radius: rockRadius(prop) }));
  const barriers = [...createStoneWallLayout(bounds).segments, ...pens.flatMap(pen => [
    ...pen.segments,
    ...pen.posts.filter(post => post.gate).map(({ x, z }) => ({ x1: x, x2: x, z1: z, z2: z, thickness: GATE_POST_WIDTH }))
  ])];
  if (layout.river) {
    const { z, width, bridgeX, bridgeWidth } = layout.river;
    barriers.push(...[[bounds.minX, bridgeX - bridgeWidth / 2 - width / 2],
      [bridgeX + bridgeWidth / 2 + width / 2, bounds.maxX]].map(([x1, x2]) =>
      ({ x1, x2, z1: z, z2: z, thickness: width })));
  }
  const walkable = pos => pos[0] > bounds.minX && pos[0] < bounds.maxX &&
    pos[1] > bounds.minZ && pos[1] < bounds.maxZ &&
    barriers.every(segment => segmentDistance(pos, segment) >= reach + segment.thickness / 2) &&
    rocks.every(rock => distance(pos, rock.pos) >= reach + rock.radius);
  const follows = (from, to) => [0, 0.25, 0.5, 0.75, 1].every(t =>
    walkable(from.map((value, axis) => value + (to[axis] - value) * t)));
  const start = pen.toWorld(0, 2).map(Math.round);
  const seen = new Set([start.join(',')]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i];
    for (const next of [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]) {
      const key = next.join(',');
      if (seen.has(key) || !follows(queue[i], next)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  return pos => {
    const [x, z] = pos.map(Math.floor);
    return [[x, z], [x + 1, z], [x, z + 1], [x + 1, z + 1]].some(point =>
      seen.has(point.join(',')) && follows(pos, point));
  };
}

test('largest sheep has a physical route from every start into its assigned pen', () => {
  for (const name of campaignNames) {
    for (const seed of [0, 13, 42, 97, 0xffffffff]) {
      const layout = createChallengeLayout(name, getLevel(name), seed, 'c');
      const pens = createLevelPenLayouts(layout, getFieldBounds(layout));
      for (const pen of pens) {
        const reachesPen = reachableCells(layout, pen);
        for (const sheep of layout.sheep.filter(entry => entry.team === pen.team)) {
          assert.ok(reachesPen(sheep.pos), `${name} seed ${seed}: ${sheep.pos} cannot reach its pen`);
        }
      }
    }
  }
});
