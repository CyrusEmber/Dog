import assert from 'node:assert/strict';
import test from 'node:test';
import { Box3, Color, Vector3 } from 'three';
import { createSheepModel } from '../src/entities/sheep-model.js';
import { resetSheepAnimation, updateSheepAnimation } from '../src/entities/sheep-animation.js';
import { installDocument, removeDocument } from './game-harness.js';

const terrain = { getHeightAt: () => 0 };
const dt = 1 / 120;

test.before(installDocument);
test.after(removeDocument);

function createSheep(scale = 1) {
  const model = createSheepModel({ scale, woolColor: new Color(0xffffff) });
  return { model, position: model.position, velocity: new Vector3(), state: 'roam', behavior: {} };
}

function advance(sheep, remote = false, stepTime = dt, ridden = false) {
  sheep.position.addScaledVector(sheep.velocity, stepTime);
  return updateSheepAnimation(sheep, terrain, stepTime, undefined, undefined, remote, ridden);
}

function swingLegs(sheep) {
  return sheep.model.userData.legs.map(({ step }) => step.mode === 'swing');
}

test('lamb instances share geometry but alert ears, running tails and knees move independently', () => {
  const sheep = createSheep();
  const other = createSheep().model.userData;
  const { ears, tail, legs, wool, head, mouth } = sheep.model.userData;
  assert.equal(wool.geometry, other.wool.geometry);
  assert.notEqual(wool.material, other.wool.material);
  assert.equal(mouth.parent, head);
  assert.ok(legs.every(({ hip, knee }) => knee.parent === hip));
  sheep.state = 'alert';
  for (let i = 0; i < 30; i++) advance(sheep);
  assert.ok(ears[0].rotation.z > .3 && ears[1].rotation.z < -.3);
  sheep.state = 'flee';
  sheep.velocity.z = 6;
  for (let i = 0; i < 30; i++) advance(sheep, true);
  assert.ok(tail.rotation.x > .25);
  assert.ok([...other.ears, other.tail].every(part => part.quaternion.angleTo(other.body.quaternion) === 0));
  resetSheepAnimation(sheep);
  assert.ok([...ears, tail].every(part => part.rotation.x === 0 && part.rotation.z === 0));
});

test('walking lifts each hind hoof before its fore hoof and keeps three hooves down', () => {
  const sheep = createSheep();
  sheep.velocity.z = 1;
  const steps = [];
  let last = -1;
  for (let i = 0; i < 120; i++) {
    advance(sheep);
    const swing = swingLegs(sheep);
    assert.ok(swing.filter(Boolean).length <= 1);
    const next = swing.indexOf(true);
    if (next >= 0 && next !== last) steps.push(next);
    last = next;
  }
  assert.deepEqual(steps.slice(0, 4), [3, 1, 2, 0]);
});

test('the trot supports opposite pairs while the run alternates forequarters and hindquarters', () => {
  const sheep = createSheep();
  sheep.velocity.z = 4;
  for (let i = 0; i < 120; i++) {
    advance(sheep);
    const [frontLeft, frontRight, hindLeft, hindRight] = swingLegs(sheep);
    assert.equal(frontLeft, hindRight);
    assert.equal(frontRight, hindLeft);
    assert.notEqual(frontLeft, frontRight);
  }

  sheep.velocity.z = 7;
  let foreSwing = false, hindSwing = false;
  for (let i = 0; i < 120; i++) {
    advance(sheep);
    const [frontLeft, frontRight, hindLeft, hindRight] = swingLegs(sheep);
    assert.equal(frontLeft, !hindLeft);
    assert.equal(frontRight, !hindRight);
    foreSwing ||= frontLeft && frontRight;
    hindSwing ||= hindLeft && hindRight;
  }
  assert.ok(foreSwing && hindSwing);
});

test('stride grows with the sheep while contact correction preserves its directional supporting hoof', () => {
  const cadence = scale => {
    const sheep = createSheep(scale);
    sheep.velocity.z = 4;
    let starts = 0;
    let swung = false;
    for (let i = 0; i < 240; i++) {
      advance(sheep);
      const [swing] = swingLegs(sheep);
      if (swing && !swung) starts++;
      swung = swing;
    }
    return starts;
  };
  assert.ok(cadence(.65) > cadence(1.1) + 3);

  for (const side of [-1, 1]) {
    const sheep = createSheep();
    sheep.velocity.x = side;
    sheep.contactStep = new Vector3(side, 0, 0);
    advance(sheep);
    const swing = swingLegs(sheep);
    assert.equal(swing[side > 0 ? 1 : 0], true);
    const supportingHoof = sheep.model.userData.legs[side > 0 ? 0 : 1].hoof;
    const minY = new Box3().setFromObject(supportingHoof, true).min.y;
    assert.ok(Math.abs(minY) < 1e-6);
    assert.equal(sheep.model.rotation.y, 0);
  }
});

test('remote turns and braking show body weight while reset clears the pose', () => {
  const sheep = createSheep();
  const { model } = sheep;
  const { body, legs } = model.userData;
  sheep.velocity.z = 4;
  for (let i = 0; i < 16; i++) advance(sheep, true);
  for (let i = 0; i < 16; i++) {
    const yaw = model.rotation.y + .03;
    model.rotation.y = yaw;
    sheep.velocity.z -= .12;
    advance(sheep, true);
    assert.equal(model.rotation.y, yaw);
  }
  assert.ok(body.rotation.z < -.02, 'the moving sheep leans into the turn');
  assert.ok(body.rotation.x > .015, 'the braking sheep dips its shoulders');
  resetSheepAnimation(sheep);
  assert.deepEqual(body.rotation.toArray().slice(0, 3), [0, 0, 0]);
  assert.ok(legs.every(({ step }) => step.mode === 'reset'));
});

test('a small remote lamb still plants every hoof while running at the frame limit', () => {
  const sheep = createSheep(.42);
  const { legs } = sheep.model.userData;
  const planted = new Set();
  sheep.velocity.z = 7;
  for (let frame = 0; frame < 40; frame++) {
    advance(sheep, true, .05);
    for (const { hip, step } of legs) {
      if (step.mode === 'stance') planted.add(step);
      assert.ok(hip.scale.x < 1.6, 'the stance held too long and stretched the leg');
    }
  }
  assert.equal(planted.size, 4);
});

test('acceleration at the frame limit does not leave a hoof pinned through a gait change', () => {
  const sheep = createSheep(.42);
  const { legs } = sheep.model.userData;
  const stepTime = .05;
  for (let frame = 0; frame < 50; frame++) {
    sheep.velocity.z = Math.min(7, frame * stepTime * 4);
    advance(sheep, true, stepTime);
    for (const [i, { hip }] of legs.entries()) {
      assert.ok(hip.scale.x < 1.6, `leg ${i} stretched at frame ${frame}: ${hip.scale.x}`);
    }
  }
});

test('mounting clears turn and braking tilt immediately while retaining the contact response', () => {
  const sheep = createSheep();
  const { body } = sheep.model.userData;
  sheep.velocity.z = 5;
  advance(sheep, true);
  for (let frame = 0; frame < 12; frame++) {
    sheep.velocity.z -= .08;
    sheep.model.rotation.y += .03;
    advance(sheep, true);
  }
  assert.ok(body.rotation.x > .01 && body.rotation.z < -.01);

  for (let frame = 0; frame < 6; frame++) {
    sheep.velocity.z -= .08;
    sheep.model.rotation.y += .03;
    advance(sheep, true, dt, true);
    assert.equal(body.rotation.x, 0);
    assert.equal(body.rotation.z, 0);
  }
  sheep.contactStep = new Vector3(1, 0, 0);
  advance(sheep, true, dt, true);
  assert.ok(body.rotation.z < 0);
  assert.equal(body.rotation.x, 0);
});

test('vigilance interrupts a bite, raises the head and releases it back to grass', () => {
  const sheep = createSheep();
  sheep.state = 'graze';
  const { head, mouth } = sheep.model.userData;
  const position = new Vector3();
  for (let i = 0; i < 120; i++) advance(sheep);
  const grazedHeight = mouth.getWorldPosition(position).y;
  sheep.behavior.vigilance = .7;
  sheep.behavior.glance = .44;
  for (let i = 0; i < 120; i++) assert.equal(advance(sheep), false);
  assert.ok(head.rotation.x < -.16);
  assert.ok(head.rotation.y > .40);
  assert.ok(mouth.getWorldPosition(position).y > grazedHeight + .5);

  sheep.behavior.vigilance = .08;
  sheep.behavior.glance = 0;
  let bitGrass = false;
  for (let i = 0; i < 120; i++) bitGrass = advance(sheep) || bitGrass;
  assert.ok(bitGrass);
});
