import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Color, Raycaster, Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createRandom } from '../src/core/random.js';
import { overlapsSheepBody, sheepBackHeight, sheepBackSurface } from '../src/entities/animal-contact.js';
import { HIP_HEIGHT } from '../src/entities/dog.js';
import { initializeSheepAnimation, triggerBarkJump, updateSheepAnimation } from '../src/entities/sheep-animation.js';
import { createSheepModel, HOOF_HEIGHT } from '../src/entities/sheep-model.js';
import { createTestDog, getDogLimbs } from '../test-fixtures/dog.js';
import { installDocument } from './game-harness.js';

installDocument();

const LARGE_SCALES = [1.75, 2.0125];
const SCALES = [0.68, 1.495, ...LARGE_SCALES];
const FRAME_TIMES = [1 / 60, 0.05];
const IDLE = { moveX: 0, moveY: 0, jump: false, sprint: false, bark: false, camYaw: 0 };

function createSheep(scale) {
  const model = createSheepModel({ scale, woolColor: new Color(0xffffff) });
  return { model, position: model.position, velocity: new Vector3(), state: 'penned', behavior: {} };
}

function assertClose(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `${label}: expected ${expected}, got ${actual}`);
}

test('the dog can jump onto sheep of different sizes on level and sloping ground, ride, and step off', () => {
  for (const scale of SCALES) {
    for (const dt of FRAME_TIMES) {
      for (const grade of [-0.12, 0, 0.12]) {
        const terrain = { getHeightAt: (_, z) => z * grade };
        const scene = new Scene();
        const sheep = createSheep(scale);
        scene.add(sheep.model);
        const dog = createTestDog({ scene, events: createEventBus(), terrain, sheep: { list: [sheep] } });
        const startZ = -Math.max(2.1, sheep.model.userData.contactBody.back + 0.72);
        dog.position.set(0, terrain.getHeightAt(0, startZ) + HIP_HEIGHT, startZ);
        for (let frame = 0; frame < 1.2 / dt && !dog.ridingSheep; frame++) {
          dog.update(dt, { ...IDLE, moveY: -1, jump: frame === 0 });
        }
        assert.equal(dog.ridingSheep, sheep, `jump missed at scale ${scale}, frame time ${dt}, grade ${grade}`);
        for (let frame = 0; frame < 0.25 / dt; frame++) dog.update(dt, IDLE);
        assert.equal(dog.ridingSheep, sheep, 'the dog stepped off after releasing movement');
        assertClose(dog.feetY, sheepBackHeight(sheep), 'landed at the sheep’s back height');
        if (grade === 0) {
          scene.updateMatrixWorld(true);
          const wool = sheep.model.userData.body.children.find(child => child.userData.isFur);
          const shell = wool.children.findLast(child => child.material.opacity > child.material.alphaTest);
          const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
          for (const { paw } of getDogLimbs(dog)) {
            const center = paw.getWorldPosition(new Vector3());
            ray.ray.origin.set(center.x, dog.feetY + 1, center.z);
            const fleece = ray.intersectObject(shell)[0];
            assert.ok(fleece, 'no visible fleece under the planted paw');
            const sole = new Box3().setFromObject(paw, true).min.y;
            assert.ok(Math.abs(sole - fleece.point.y) < 0.065, 'the planted paw floated above or sank into the wool');
          }
        }

        const offset = dog.position.clone().sub(sheep.position);
        sheep.model.rotation.y = 0.4;
        sheep.position.set(0.35, terrain.getHeightAt(0.35, 0.7), 0.7);
        dog.syncRide();
        const carried = offset.applyAxisAngle(new Vector3(0, 1, 0), 0.4).add(sheep.position);
        assertClose(dog.position.distanceTo(carried), 0, 'carried position after a turn');

        for (let frame = 0; frame < 1 / dt && dog.ridingSheep; frame++) dog.update(dt, { ...IDLE, moveX: 1 });
        assert.equal(dog.ridingSheep, null, 'the dog did not reach the back’s edge');
        dog.velocity.set(0, 0, 0);
        for (let frame = 0; frame < 2 / dt && !dog.onGround; frame++) dog.update(dt, IDLE);
        assert.ok(dog.onGround, 'the dog did not return to the ground');
        assert.equal(overlapsSheepBody(sheep, dog.position, dog.group.rotation.y), false);
        assertClose(dog.feetY, terrain.getHeightAt(dog.position.x, dog.position.z), 'grounded feet');
      }
    }
  }
});

test('walking and sprinting jumps can land on the smallest sheep downhill', () => {
  const terrain = { getHeightAt: (_, z) => -0.12 * z };
  for (const dt of FRAME_TIMES) {
    for (const sprint of [false, true]) {
      const scene = new Scene();
      const sheep = createSheep(SCALES[0]);
      const dog = createTestDog({ scene, events: createEventBus(), terrain, sheep: { list: [sheep] } });
      const intent = { ...IDLE, moveY: -1, sprint };
      dog.position.set(0, terrain.getHeightAt(0, -5) + HIP_HEIGHT, -5);
      for (let frame = 0; frame < 1 / dt && dog.position.z < -2.1; frame++) dog.update(dt, intent);
      assertClose(dog.speed, sprint ? 9 : 5, 'approach speed');
      for (let frame = 0; frame < 1 / dt && !dog.ridingSheep; frame++) {
        dog.update(dt, { ...intent, jump: frame === 0 });
      }
      assert.equal(dog.ridingSheep, sheep, `downhill jump missed at frame time ${dt}, sprint ${sprint}`);
    }
  }
});

test('a sprinting dog can jump onto a large sheep and jump down to the meadow', () => {
  const terrain = { getHeightAt: () => 0 };
  for (const scale of LARGE_SCALES) {
    for (const dt of FRAME_TIMES) {
      const scene = new Scene();
      const sheep = createSheep(scale);
      const dog = createTestDog({ scene, events: createEventBus(), terrain, sheep: { list: [sheep] } });
      const approach = { ...IDLE, moveY: -1, sprint: true };
      dog.position.set(0, HIP_HEIGHT, -5);
      for (let frame = 0; frame < 1 / dt && dog.position.z < -2.7; frame++) dog.update(dt, approach);
      assertClose(dog.speed, 9, 'approach speed');
      for (let frame = 0; frame < 1.2 / dt && !dog.ridingSheep; frame++) {
        dog.update(dt, { ...approach, jump: frame === 0 });
      }
      assert.equal(dog.ridingSheep, sheep);
      for (let frame = 0; frame < 0.25 / dt; frame++) dog.update(dt, IDLE);
      assert.equal(dog.ridingSheep, sheep);
      dog.update(dt, { ...IDLE, moveX: 1, jump: true });
      assert.equal(dog.ridingSheep, null);
      assert.ok(dog.feetY > sheepBackHeight(sheep));
      for (let frame = 0; frame < 2 / dt && !dog.onGround; frame++) dog.update(dt, { ...IDLE, moveX: 1 });
      assert.ok(dog.onGround);
      assert.equal(overlapsSheepBody(sheep, dog.position, dog.group.rotation.y), false);
      assertClose(dog.feetY, 0, 'ground height after dismount');
    }
  }
});

test('the sheep back and rider rise along with the model during a startled hop', () => {
  const terrain = { getHeightAt: () => 0 };
  for (const scale of SCALES) {
    const scene = new Scene();
    const sheep = createSheep(scale);
    scene.add(sheep.model);
    const dog = createTestDog({ scene, events: createEventBus(), terrain, sheep: { list: [sheep] } });
    dog.update(1 / 60, { ...IDLE, jump: true });
    dog.position.set(0, sheepBackHeight(sheep) + HIP_HEIGHT + 1, 0);
    dog.velocity.set(0, -1, 0);
    for (let frame = 0; frame < 60 && !dog.ridingSheep; frame++) dog.update(1 / 60, IDLE);
    assert.equal(dog.ridingSheep, sheep);

    const sampledHeight = sheepBackSurface(sheep, 0, 0);
    const restY = dog.feetY;
    triggerBarkJump(sheep);
    updateSheepAnimation(sheep, terrain, 0.075);
    dog.syncRide();
    const modelTop = new Box3().setFromObject(sheep.model, true).max.y;
    assertClose(dog.feetY, modelTop, 'the rider’s vertical support follows the wool');
    assertClose(sheepBackSurface(sheep, 0, 0) - sampledHeight, dog.feetY - restY, 'sampled surface follows the wool');
    for (let frame = 0; frame < 6; frame++) {
      updateSheepAnimation(sheep, terrain, 1 / 60);
      dog.syncRide();
    }
    assertClose(dog.feetY, restY, 'the rider returns to the resting height');
  }
});

test('sheep of different sizes reach the grass and plant their hooves on a slope', () => {
  const terrain = { getHeightAt: (_, z) => 0.12 * z };
  const world = new Vector3();
  for (const scale of SCALES) {
    for (const dt of FRAME_TIMES) {
      const sheep = createSheep(scale);
      const { mouth, legs } = sheep.model.userData;
      sheep.state = 'graze';
      initializeSheepAnimation(sheep, createRandom(15), terrain);
      let bites = 0;
      for (let frame = 0; frame < 2 / dt; frame++) {
        if (!updateSheepAnimation(sheep, terrain, dt)) continue;
        mouth.getWorldPosition(world);
        const clearance = world.y - terrain.getHeightAt(world.x, world.z);
        assert.ok(clearance > 0.05 && clearance < 0.22, `mouth clearance at scale ${scale}: ${clearance}`);
        bites++;
      }
      assert.ok(bites >= 2);

      sheep.state = 'roam';
      sheep.velocity.z = 4;
      for (let frame = 0; frame < 1 / dt; frame++) {
        sheep.position.z += sheep.velocity.z * dt;
        sheep.position.y = terrain.getHeightAt(sheep.position.x, sheep.position.z);
        updateSheepAnimation(sheep, terrain, dt);
        let stance = 0;
        for (const { hoof, step } of legs) {
          if (step.mode !== 'stance') continue;
          hoof.getWorldPosition(world);
          assertClose(world.y - HOOF_HEIGHT * scale, terrain.getHeightAt(world.x, world.z), 'planted hoof');
          stance++;
        }
        assert.equal(stance, 2);
      }
    }
  }
});

test('sheep reach the grass when facing up and down a steep grade', () => {
  const world = new Vector3();
  for (const scale of SCALES) {
    for (const dt of FRAME_TIMES) {
      for (const grade of [-0.24, 0.24]) {
        const terrain = { getHeightAt: (_, z) => grade * z };
        const sheep = createSheep(scale);
        const rng = createRandom(15);
        rng.range = () => 0;
        sheep.state = 'graze';
        initializeSheepAnimation(sheep, rng, terrain);
        let bites = 0;
        for (let frame = 0; frame < 2 / dt; frame++) {
          if (!updateSheepAnimation(sheep, terrain, dt)) continue;
          sheep.model.userData.mouth.getWorldPosition(world);
          const clearance = world.y - terrain.getHeightAt(world.x, world.z);
          assert.ok(clearance > 0.05 && clearance < 0.22,
            `mouth clearance at scale ${scale}, frame time ${dt}, grade ${grade}: ${clearance}`);
          bites++;
        }
        assert.ok(bites >= 2);
      }
    }
  }
});
