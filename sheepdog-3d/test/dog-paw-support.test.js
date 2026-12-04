import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createDog } from '../src/entities/dog.js';
import { getPropCollider } from '../src/world/prop-layout.js';

const PAW_HEIGHT = 0.085 * 0.8;

async function dropDog(colliders, x, z, dt) {
  const input = { move: { x: 0, y: 0 }, sprint: false, down: () => false, pressed: () => true };
  const context = {
    scene: new Scene(), events: createEventBus(), input,
    terrain: { getHeightAt: () => 0 }, props: { colliders }
  };
  const dog = await createDog(context);
  dog.update(dt);
  input.pressed = () => false;
  dog.position.set(x, 4.4, z);
  dog.velocity.set(0, -1, 0);
  const names = ['FL', 'FR', 'BL', 'BR'];
  const hips = names.map(name => dog.group.getObjectByName('Leg_' + name));
  for (let time = 0; time < 1.5; time += dt) {
    dog.update(dt);
    for (const hip of hips) assert.ok(hip.scale.y <= 2 + 1e-6, 'a leg stretched past its reach');
  }
  assert.ok(dog.onGround, 'the dog never landed');
  const paws = names.map(name => dog.group.getObjectByName('Paw_' + name)).map((paw, index) => ({
    center: paw.getWorldPosition(new Vector3()),
    sole: paw.getWorldPosition(new Vector3()).y - PAW_HEIGHT,
    reach: hips[index].scale.y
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
      assert.ok(paws.some(({ center, sole }) => {
        const surface = rock.surfaceAt(center.x, center.z);
        return surface != null && Math.abs(sole - surface) < 0.025;
      }), 'at least one supporting paw belongs on the actual rock surface');
    }
  }
});

test('reachable lower rocks support paws beside the main rock', async () => {
  const rock = getPropCollider({ type: 'rock-large', pos: [0, 0] });
  const lower = getPropCollider({ type: 'rock-small', pos: [0, 1.72], elevation: 1.89 });
  const { feet, paws } = await dropDog([rock, lower], 0, 1.2, 1 / 60);
  assert.ok(feet > lower.top);
  for (const { center, sole } of paws.slice(0, 2)) {
    const surface = lower.surfaceAt(center.x, center.z);
    assert.ok(surface != null && Math.abs(sole - surface) < 0.025, 'the paw missed the reachable lower surface');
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
