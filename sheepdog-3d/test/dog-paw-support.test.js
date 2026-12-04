import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createTestDog, getDogLimbs } from '../test-fixtures/dog.js';
import { getPropCollider } from '../src/world/prop-layout.js';

function forEachPawVertex(paw, visit) {
  const point = new Vector3();
  paw.traverse(mesh => {
    if (!mesh.isMesh) return;
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld);
      visit(point);
    }
  });
}

function pawSurfaceGap(paw, prop) {
  let gap = Infinity;
  forEachPawVertex(paw, point => {
    const surface = prop.surfaceAt(point.x, point.z);
    if (surface != null) gap = Math.min(gap, point.y - surface);
  });
  return gap;
}

function pawSolidDepth(paw, prop) {
  let depth = 0;
  forEachPawVertex(paw, point => {
    const range = prop.heightRangeAt(point.x, point.z);
    if (range) depth = Math.max(depth, Math.min(point.y - range[0], range[1] - point.y));
  });
  return depth;
}

function dropDog(colliders, x, z, dt) {
  const input = { move: { x: 0, y: 0 }, sprint: false, down: () => false, pressed: () => true };
  const context = {
    scene: new Scene(), events: createEventBus(), input,
    terrain: { getHeightAt: () => 0 }, props: { colliders }
  };
  const dog = createTestDog(context);
  dog.update(dt);
  input.pressed = () => false;
  dog.position.set(x, 4.4, z);
  dog.velocity.set(0, -1, 0);
  const limbs = getDogLimbs(dog);
  for (let time = 0; time < 1.5; time += dt) {
    dog.update(dt);
    for (const { hip } of limbs) assert.ok(hip.scale.y <= 2 + 1e-6, 'a leg stretched past its reach');
  }
  assert.ok(dog.onGround, 'the dog never landed');
  dog.group.updateWorldMatrix(true, true);
  const paws = limbs.map(({ hip, paw }) => ({
    paw,
    sole: new Box3().setFromObject(paw, true).min.y,
    reach: hip.scale.y
  }));
  return { feet: dog.feetY, paws };
}

test('paws over both high rock edges tuck instead of dropping to distant ground', async () => {
  const rock = getPropCollider({ type: 'rock-large', pos: [0, 0] });
  for (const dt of [1 / 60, 0.05]) {
    for (const [x, z, firstPaw] of [[0, 1.2, 0], [1.6, -1.37, 2]]) {
      const { feet, paws } = await dropDog([rock], x, z, dt);
      assert.ok(feet > 2);
      for (const paw of paws.slice(firstPaw, firstPaw + 2)) {
        assert.ok(paw.reach <= 1.04);
        assert.ok(paw.sole > feet - 0.05);
      }
      const gaps = paws.map(({ paw }) => pawSurfaceGap(paw, rock));
      assert.ok(gaps.every(gap => gap > -0.025), 'a paw penetrated the rock');
      assert.ok(gaps.some(gap => gap < 0.025), 'at least one supporting paw belongs on the actual rock surface');
    }
  }
});

test('reachable lower rocks support paws beside the main rock', async () => {
  const rock = getPropCollider({ type: 'rock-large', pos: [0, 0] });
  const lower = getPropCollider({ type: 'rock-small', pos: [0, 1.72], elevation: 1.89 });
  const { feet, paws } = await dropDog([rock, lower], 0, 1.2, 1 / 60);
  assert.ok(feet > lower.top);
  for (const { paw } of paws.slice(0, 2)) {
    assert.ok(Math.abs(pawSurfaceGap(paw, lower)) < 0.025, 'the paw missed or penetrated the reachable lower surface');
    assert.ok(pawSurfaceGap(paw, rock) > -0.025, 'the paw penetrated the higher rock');
  }
});

test('paws retract clear of the solid outer face while landing on the rock edge', () => {
  const rock = getPropCollider({ type: 'rock-large', pos: [0, 0] });
  for (const dt of [1 / 60, 0.05]) {
    for (const [x, z] of [[2, -1.55], [1.8, -1.65], [1.6, -1.65], [2, -1.45]]) {
      const { feet, paws } = dropDog([rock], x, z, dt);
      assert.ok(feet > 0 && feet < rock.top, 'the dog did not stay on the low rock edge');
      assert.ok(paws[0].reach <= 1.04 && paws[0].sole > feet - 0.05 && paws[0].sole < feet + 0.3);
      for (const { paw } of paws) {
        assert.ok(pawSolidDepth(paw, rock) < 0.025, `${paw.name} entered the rock at (${x}, ${z})`);
      }
    }
  }
});

test('paws still plant on flat ground and beside a low rock within reach', async () => {
  const low = getPropCollider({ type: 'rock-small', pos: [0, 0] });
  for (const colliders of [[], [low]]) {
    const { feet, paws } = await dropDog(colliders, 0, 0, 1 / 60);
    assert.ok(colliders.length ? feet > 0.15 && feet <= low.top : Math.abs(feet) < 0.001);
    for (const { sole } of paws) assert.ok(Math.abs(sole) < 0.015);
  }
});
