import { clipSheepStep } from './animal-contact.js';
import { contact } from '../world/barrier-contact.js';

const STEP_SPEED = 1.9;
const STEP_BRAKING = 6.5;
const EPSILON = 0.00001;

// Plans are measured from the same starting positions for the entire substep.
export function resolveFlockContact(context, flock, barriers, dt, waiting) {
  const pairs = [];
  let longestStep = 0;
  for (const sheep of flock) {
    const carry = sheep.contactStep;
    const speed = carry.length();
    if (speed) carry.multiplyScalar(Math.max(0, 1 - STEP_BRAKING * dt / speed));
    const plan = sheep.plannedStep;
    const clipped = clipSheepStep(context, barriers, sheep, plan.x + carry.x * dt, plan.z + carry.z * dt);
    plan.set(clipped.dx, 0, clipped.dz);
    longestStep = Math.max(longestStep, plan.length());
    sheep.touchingSheep = false;
  }

  // Include both approaching bodies and the step a neighbouring sheep can impart.
  const sweep = Math.max(0.10, 2 * (longestStep + STEP_SPEED * dt));
  for (let i = 0; i < flock.length; i++) {
    const a = flock[i];
    for (let j = i + 1; j < flock.length; j++) {
      const b = flock[j];
      const x = b.position.x - a.position.x;
      const z = b.position.z - a.position.z;
      const shapeA = a.model.userData.contactBody;
      const shapeB = b.model.userData.contactBody;
      const margin = Math.max(shapeA.side, shapeA.front, shapeA.back) +
        Math.max(shapeB.side, shapeB.front, shapeB.back) + sweep;
      if (Math.abs(x) > margin || Math.abs(z) > margin) continue;
      const hit = contact(shapeA, a.model.rotation.y, shapeB, b.model.rotation.y, x, z, sweep);
      if (hit.gap > sweep) continue;
      a.touchingSheep = b.touchingSheep = true;
      pairs.push({ a, b, ...hit });
    }
  }

  function change(sheep, x, z) {
    const plan = sheep.plannedStep;
    const result = clipSheepStep(context, barriers, sheep, plan.x + x, plan.z + z);
    plan.set(result.dx, 0, result.dz);
  }

  function sideRoom(sheep, driver, dx, dz) {
    let fraction = 1;
    for (const pair of pairs) {
      if (pair.a !== sheep && pair.b !== sheep) continue;
      const sign = pair.a === sheep ? 1 : -1;
      const neighbor = sign === 1 ? pair.b : pair.a;
      if (neighbor === driver) continue;
      const toward = sign * (dx * pair.nx + dz * pair.nz);
      if (toward <= EPSILON) continue;
      const current = sign * ((sheep.plannedStep.x - neighbor.plannedStep.x) * pair.nx +
        (sheep.plannedStep.z - neighbor.plannedStep.z) * pair.nz);
      fraction = Math.min(fraction, Math.max(0, Math.max(0, pair.gap) - current) / toward);
    }
    return fraction;
  }

  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const { a, b, nx, nz, gap } of pairs) {
      const approach = a.plannedStep.x * nx + a.plannedStep.z * nz;
      const ahead = b.plannedStep.x * nx + b.plannedStep.z * nz;
      const blocked = approach - ahead - Math.max(0, gap);
      if (blocked <= EPSILON) continue;
      changed = true;

      // Two sheep meeting head-on each give up their own share of the closing speed.
      if (approach > EPSILON && ahead < -EPSILON) {
        const brake = blocked * approach / (approach - ahead);
        change(a, -nx * brake, -nz * brake);
        change(b, nx * (blocked - brake), nz * (blocked - brake));
        continue;
      }
      const sign = approach + ahead >= 0 ? 1 : -1;
      const driver = sign === 1 ? a : b;
      const other = sign === 1 ? b : a;
      const x = nx * sign;
      const z = nz * sign;
      const plan = other.plannedStep;
      const oldX = plan.x;
      const oldZ = plan.z;
      if (other.state !== 'penned' && !waiting?.has(other) && context.sheep.active) {
        const give = Math.min(blocked * 0.5, STEP_SPEED * dt);
        change(other, x * give, z * give);
        // A sheep pinned straight against a rail can still step along it.
        if (pass === 0 && Math.hypot(plan.x - oldX, plan.z - oldZ) < give * 0.2) {
          const side = other.contactSide || (other.id % 2 ? 1 : -1);
          for (const turn of [side, -side]) {
            const alt = clipSheepStep(context, barriers, other, oldX + z * turn * give, oldZ - x * turn * give);
            const dx = alt.dx - oldX;
            const dz = alt.dz - oldZ;
            const free = sideRoom(other, driver, dx, dz);
            if ((dx * z - dz * x) * turn * free < give * 0.5) continue;
            plan.set(oldX + dx * free, 0, oldZ + dz * free);
            other.contactSide = turn;
            break;
          }
        }
        const movedX = plan.x - oldX;
        const movedZ = plan.z - oldZ;
        const distance = Math.hypot(movedX, movedZ);
        if (distance > EPSILON) {
          const response = Math.min(STEP_SPEED, (approach - ahead) * 0.5 / dt);
          if (response > other.contactStep.length()) {
            other.contactStep.set(movedX * response / distance, 0, movedZ * response / distance);
          }
        }
      }
      const received = (plan.x - oldX) * x + (plan.z - oldZ) * z;
      const brake = Math.max(0, blocked - received);
      change(driver, -x * brake, -z * brake);
    }
    if (!changed) break;
  }
}
