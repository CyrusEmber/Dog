import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRandom } from '../src/core/random.js';
import { transformProps } from '../src/editor-props.js';
import { createPropPreset, getPropPreviewFootprint, getPropShape, layoutPropPreset } from '../src/world/prop-layout.js';
import { createTerrainHeights } from '../src/world/terrain-heights.js';

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `Expected ${actual} near ${expected}`);
}

test('group translation and rotation keep the pieces fixed relative to one another on sloping ground', () => {
  const { getHeightAt: ground } = createTerrainHeights(createRandom(123).fork());
  const pieces = [
    { type: 'hay', pos: [5, -9], elevation: -0.12, id: 'base', group: 'stack' },
    { type: 'hay', pos: [6, -9], elevation: 1.13, yaw: 0.04, id: 'top', group: 'stack' }
  ];
  const from = [5.5, -9];
  const to = [20, 6];
  const [base, top] = transformProps(pieces, from, to, 90, ground);
  close(base.pos[0], 20);
  close(base.pos[1], 6.5);
  close(top.pos[0], 20);
  close(top.pos[1], 5.5);
  close(top.yaw, Math.PI / 2 + pieces[1].yaw);
  for (const [index, piece] of [base, top].entries()) {
    const before = pieces[index];
    assert.equal(piece.id, before.id);
    assert.equal(piece.group, before.group);
    close(
      ground(...piece.pos) + piece.elevation - (ground(...before.pos) + before.elevation),
      ground(...to) - ground(...from)
    );
  }
  assert.equal(pieces[0].elevation, -0.12);
  const [single] = transformProps([pieces[0]], pieces[0].pos, to, 0, ground);
  assert.deepEqual(single.pos, to);
  assert.equal(single.elevation, pieces[0].elevation);
  const scatter = [
    { type: 'rock-large', pos: [5, -9] },
    { type: 'rock-medium', pos: [6, -9], elevation: -0.2 }
  ];
  const grounded = transformProps(scatter, from, to, 0, ground);
  assert.deepEqual(grounded.map(prop => prop.elevation), [undefined, -0.2]);
});

test('terrain shared with the editor retains existing seed heights, clamping and random stream', () => {
  const rng = createRandom(123);
  const { getHeightAt } = createTerrainHeights(rng.fork());
  const referenceRng = createRandom(123);
  referenceRng.fork();
  assert.equal(rng(), referenceRng());
  close(getHeightAt(-48, -31), -0.41499996185302734);
  close(getHeightAt(-25.21, 10.04), 0.3972909333229066);
  close(getHeightAt(0, 0), 0);
  close(getHeightAt(40, -20), 0);
  close(getHeightAt(50, 50), getHeightAt(48, 31));
  const secondSeed = createTerrainHeights(createRandom(19).fork());
  close(secondSeed.getHeightAt(-25.21, 10.04), 0.6145125779151916);
});

test('moving a group at the elevation limit keeps saved offsets valid and preserves relative height', () => {
  const ground = x => x ** 2;
  const members = [
    { type: 'hay', pos: [-1, 0], elevation: 36 },
    { type: 'hay', pos: [1, 0], elevation: 35 }
  ];
  const moved = transformProps(members, [0, 0], [1, 0], 0, ground);
  assert.deepEqual(moved.map(prop => prop.pos), [[0, 0], [2, 0]]);
  assert.deepEqual(moved.map(prop => prop.elevation), [36, 31]);
  assert.equal(ground(moved[0].pos[0]) + moved[0].elevation - (ground(moved[1].pos[0]) + moved[1].elevation), 1);
});

test('stack preview keeps the placed footprints and samples only the base centers for lateral correction', () => {
  const ground = (x, z) => x * 0.13 + z * 0.05;
  for (const [preset, heightSamples] of [['hay-2', 0], ['hay-3', 2]]) {
    let calls = 0;
    const preview = layoutPropPreset(preset, [4, -7], 0.42, 'stack', (x, z) => {
      calls++;
      return ground(x, z);
    });
    const placed = createPropPreset(preset, [4, -7], 0.42, 'stack', ground);
    assert.equal(calls, heightSamples);
    assert.deepEqual(preview, placed.map(({ elevation, ...prop }) => prop));
    assert.ok(placed.at(-1).elevation > 0.8);
    for (const [i, prop] of preview.entries()) {
      assert.deepEqual(getPropPreviewFootprint(prop), getPropShape(placed[i]).footprint);
    }
  }
});

test('a rotated tree preview matches the full canopy projection', () => {
  const tree = { type: 'tree', pos: [12.5, -11.5], size: 1.4, yaw: 0.48 };
  assert.deepEqual(getPropPreviewFootprint(tree), getPropShape(tree).footprint);
});
