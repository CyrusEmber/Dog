import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPropPreset, getPropGroundFootprint, getPropShape, getPropSupportElevation, makePropParts
} from '../src/world/prop-layout.js';
import { getLevel, parseLevel } from '../src/game/level-loader.js';

test('the editable default has two groups while custom levels preserve their prop field', () => {
  const { props } = getLevel('default');
  assert.equal(new Set(props.map(prop => prop.id)).size, props.length);
  assert.equal(props.filter(prop => prop.group === 'default-rock-cluster').length, 6);
  assert.equal(props.filter(prop => prop.group === 'default-hay-stack').length, 3);
  assert.equal(getLevel('test').props, undefined);
  assert.deepEqual(parseLevel('{"props":[]}').props, []);
  const legacy = ['tree', 'rock', 'hay'].map(type => ({ type, pos: [0, 2], size: 0.6, yaw: 0.4 }));
  assert.deepEqual(parseLevel(JSON.stringify({ props: legacy })).props, legacy);
  assert.deepEqual(parseLevel(JSON.stringify({ props })).props, props);
  assert.equal(createPropPreset('rock-cluster', [0, 0]).length, 3);
});

test('each rock has the requested exposed scale and shares its rendered height and rotated shape', () => {
  const sizes = {
    'rock-small': [0.15, 0.4], 'rock-medium': [0.7, 1.2], 'rock-large': [2.5, 3.2]
  };
  for (const [type, [low, high]] of Object.entries(sizes)) {
    const [prop] = createPropPreset(type, [3, -4], Math.PI / 2);
    const ground = 1.2;
    const shape = getPropShape(prop, ground);
    const peak = shape.top - ground;
    assert.ok(peak >= low && peak <= high);
    assert.ok(shape.bottom < ground);
    const [[, geometry]] = makePropParts(prop, ground);
    geometry.computeBoundingBox();
    assert.ok(Math.abs(geometry.boundingBox.max.y - shape.top) < 1e-6);
    assert.ok(Math.abs(geometry.boundingBox.min.y - shape.bottom) < 1e-6);
    const xs = shape.footprint.map(([x]) => x);
    const zs = shape.footprint.map(([, z]) => z);
    assert.ok(Math.abs(geometry.boundingBox.min.x - Math.min(...xs)) < 1e-6);
    assert.ok(Math.abs(geometry.boundingBox.max.z - Math.max(...zs)) < 1e-6);
    assert.ok(shape.surfaceAt(...prop.pos) > ground);
    assert.equal(shape.surfaceAt(30, 30), null);
    if (type === 'rock-large') {
      const width = Math.max(...zs) - Math.min(...zs);
      assert.ok(width >= 4 && width <= 5);
    }
  }
});

test('hay stack presets sit on their intended bales, and only ground pieces cut away grass', () => {
  const height = (x, z) => x * 0.11 + z * 0.03;
  for (const pieces of [1, 2, 3]) {
    const presetId = 'hay-' + pieces;
    const stack = createPropPreset(presetId, [6, -8], 0.4, presetId, height);
    assert.equal(stack.length, pieces);
    const groundBales = pieces < 2 ? stack : stack.slice(0, -1);
    for (const bale of groundBales) {
      assert.ok(getPropGroundFootprint(bale, height(...bale.pos), height).length > 0);
      const body = getPropShape(bale);
      assert.ok(Math.abs(body.radiusX * 2 - 1.2) < 0.035);
    }
    if (pieces === 1) continue;
    const top = stack.at(-1);
    assert.equal(top.group, presetId);
    for (const support of groundBales) {
      const intersection = getPropSupportElevation(top, support, height) - top.elevation;
      assert.ok(intersection >= -0.013 && intersection <= 0.026, 'the top bale touches each support');
    }
    assert.deepEqual(getPropGroundFootprint(top, height(...top.pos), height), []);
  }
  const buriedRock = { type: 'rock-small', pos: [0, 0], elevation: -1 };
  assert.deepEqual(getPropGroundFootprint(buriedRock), []);
});
