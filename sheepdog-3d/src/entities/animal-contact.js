import { FIELD_BOUNDS } from '../world/field.js';
import { lerp } from '../core/math.js';

const DOG_FOOTPRINT = { side: 0.30, front: 1.02, back: 0.60 };
const DOG_HEIGHT = 1.14;
const CONTACT_STEP = 0.10;
const PUSH_SPEED = 2;
const EPSILON = 0.00001;

export function bodyReach(footprint, angle) {
  const forward = Math.cos(angle);
  return Math.hypot(Math.sin(angle) * footprint.side,
    forward * (forward >= 0 ? footprint.front : footprint.back));
}

function separation(first, firstYaw, second, secondYaw, dx, dz) {
  const angle = Math.atan2(dx, dz);
  return Math.hypot(dx, dz) -
    bodyReach(first, angle - firstYaw) - bodyReach(second, angle + Math.PI - secondYaw);
}

function movingApart(dx, dz, nextX, nextZ) {
  return nextX ** 2 + nextZ ** 2 > dx ** 2 + dz ** 2 + EPSILON ** 2;
}

function freeFraction(canMove) {
  if (canMove(1)) return 1;
  let nearest = 0;
  let blocked = 1;
  for (let i = 0; i < 9; i++) {
    const middle = (nearest + blocked) / 2;
    if (canMove(middle)) nearest = middle;
    else blocked = middle;
  }
  return nearest;
}

function sheepTop(sheep) {
  const { footprint, body } = sheep.model.userData;
  return sheep.position.y + footprint.height + body.position.y;
}

export function sheepSupportHeight(context, position, yaw, previousFeet, nextFeet) {
  let support = -Infinity;
  for (const sheep of context.sheep?.list ?? []) {
    const top = sheepTop(sheep);
    if (previousFeet < top - EPSILON || nextFeet > top) continue;
    if (separation(DOG_FOOTPRINT, yaw, sheep.model.userData.footprint, sheep.model.rotation.y,
      sheep.position.x - position.x, sheep.position.z - position.z) < 0) {
      support = Math.max(support, top);
    }
  }
  return support;
}

function canPushSheep(context, sheep, offsetX, offsetZ) {
  const x = sheep.position.x + offsetX;
  const z = sheep.position.z + offsetZ;
  const { footprint } = sheep.model.userData;
  const heading = sheep.model.rotation.y;
  const bounds = context.terrain?.bounds ?? FIELD_BOUNDS;
  const left = bounds.minX + bodyReach(footprint, -Math.PI / 2 - heading);
  const right = bounds.maxX - bodyReach(footprint, Math.PI / 2 - heading);
  const near = bounds.minZ + bodyReach(footprint, Math.PI - heading);
  const far = bounds.maxZ - bodyReach(footprint, -heading);
  if (x < Math.min(left, sheep.position.x) || x > Math.max(right, sheep.position.x) ||
      z < Math.min(near, sheep.position.z) || z > Math.max(far, sheep.position.z)) return false;
  for (const neighbor of context.sheep.list) {
    if (neighbor === sheep) continue;
    const dx = neighbor.position.x - sheep.position.x;
    const dz = neighbor.position.z - sheep.position.z;
    const nextX = neighbor.position.x - x;
    const nextZ = neighbor.position.z - z;
    if (movingApart(dx, dz, nextX, nextZ)) continue;
    if (separation(footprint, heading, neighbor.model.userData.footprint,
      neighbor.model.rotation.y, nextX, nextZ) < -EPSILON) return false;
  }
  return true;
}

function canPassSheep(sheep, dog, yaw, x, z, nextYaw, pushX = 0, pushZ = 0) {
  const dx = sheep.position.x - dog.x;
  const dz = sheep.position.z - dog.z;
  const nextX = sheep.position.x + pushX - x;
  const nextZ = sheep.position.z + pushZ - z;
  const { footprint } = sheep.model.userData;
  const heading = sheep.model.rotation.y;
  const nextGap = separation(DOG_FOOTPRINT, nextYaw, footprint, heading, nextX, nextZ);
  if (nextGap >= -EPSILON) return true;
  const previousGap = separation(DOG_FOOTPRINT, yaw, footprint, heading, dx, dz);
  return previousGap < 0 && movingApart(dx, dz, nextX, nextZ) && nextGap >= previousGap;
}

export function moveDogNearSheep(context, position, velocity, yaw, targetYaw, height, nextY, onGround, dt) {
  const flock = context.sheep?.list;
  const startX = position.x;
  const startZ = position.z;
  if (!flock?.length || !(dt > 0)) {
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
    return targetYaw;
  }

  const x = velocity.x * dt;
  const z = velocity.z * dt;
  const steps = Math.max(1, Math.ceil(Math.hypot(x, z) / CONTACT_STEP));
  const turn = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
  const heightAt = (px, pz) => context.terrain?.getHeightAt(px, pz) ?? 0;
  const descending = !onGround && nextY <= position.y;
  const previousFeet = position.y - height;
  const clearsHeight = (sheep, feet) => {
    const top = sheepTop(sheep);
    return feet >= top - EPSILON || feet + DOG_HEIGHT <= sheep.position.y ||
      (descending && previousFeet >= top - EPSILON);
  };
  let pushedLeft = PUSH_SPEED * dt;
  let heading = yaw;
  for (let step = 1; step <= steps; step++) {
    let dx = x / steps;
    let dz = z / steps;
    let plannedPush;
    const desiredHeading = yaw + turn * step / steps;
    const feetAt = (px, pz) => onGround ? heightAt(px, pz) :
      Math.max(heightAt(px, pz), lerp(position.y, nextY, step / steps) - height);
    for (const sheep of flock) {
      if (clearsHeight(sheep, feetAt(position.x + dx, position.z + dz)) ||
          canPassSheep(sheep, position, heading, position.x + dx, position.z + dz, desiredHeading)) continue;
      const toX = sheep.position.x - position.x;
      const toZ = sheep.position.z - position.z;
      const distance = Math.hypot(toX, toZ);
      if (distance < EPSILON) continue;
      const nx = toX / distance;
      const nz = toZ / distance;
      const inward = dx * nx + dz * nz;
      const gap = separation(DOG_FOOTPRINT, desiredHeading, sheep.model.userData.footprint,
        sheep.model.rotation.y, toX, toZ);
      const room = Math.max(0, gap);
      const blocked = Math.max(0, inward - room);
      if (blocked <= EPSILON) continue;
      let pushed = 0;
      if (!plannedPush && sheep.state !== 'penned' && context.sheep.active && pushedLeft > 0) {
        const request = Math.min(blocked, pushedLeft);
        const fraction = freeFraction(amount => canPushSheep(context, sheep,
          nx * request * amount, nz * request * amount));
        if (request * fraction > EPSILON) {
          pushed = request * fraction;
          plannedPush = { sheep, nx, nz, room, distance: pushed };
        }
      }
      dx -= (blocked - pushed) * nx;
      dz -= (blocked - pushed) * nz;
    }

    // 多只羊同时挡住时，用最后一轮检查限制位置和朝向，避免切向滑进另一只。
    const pushForMotion = amount => {
      if (!plannedPush) return 0;
      const { nx, nz, room, distance } = plannedPush;
      return Math.min(distance, Math.max(0, (dx * nx + dz * nz) * amount - room));
    };
    const fraction = freeFraction(amount => {
      const px = position.x + dx * amount;
      const pz = position.z + dz * amount;
      const nextHeading = lerp(heading, desiredHeading, amount);
      const feet = feetAt(px, pz);
      const push = pushForMotion(amount);
      return flock.every(sheep => {
        if (clearsHeight(sheep, feet)) return true;
        if (sheep === plannedPush?.sheep) return canPassSheep(sheep, position, heading, px, pz,
          nextHeading, plannedPush.nx * push, plannedPush.nz * push);
        return canPassSheep(sheep, position, heading, px, pz, nextHeading);
      });
    });
    position.x += dx * fraction;
    position.z += dz * fraction;
    heading = lerp(heading, desiredHeading, fraction);
    const push = pushForMotion(fraction);
    if (push > EPSILON) {
      const { sheep, nx, nz } = plannedPush;
      context.sheep.moveContact(sheep, sheep.position.x + nx * push, sheep.position.z + nz * push);
      pushedLeft -= push;
    }
  }
  velocity.x = (position.x - startX) / dt;
  velocity.z = (position.z - startZ) / dt;
  return heading;
}

export function keepSheepClearOfDog(context, sheep, start, dt) {
  const { dog } = context;
  if (dog?.feetY === undefined || dog.feetY >= sheepTop(sheep) - EPSILON ||
      dog.feetY + DOG_HEIGHT <= sheep.position.y || !(dt > 0)) return;
  const dx = sheep.position.x - start.x;
  const dz = sheep.position.z - start.z;
  if (dx === 0 && dz === 0) return;
  const heading = sheep.model.rotation.y;
  const { footprint } = sheep.model.userData;
  const priorX = dog.position.x - start.x;
  const priorZ = dog.position.z - start.z;
  const priorGap = separation(footprint, heading, DOG_FOOTPRINT, dog.yaw, priorX, priorZ);
  sheep.position.copy(start);
  const fraction = freeFraction(amount => {
    if (priorGap < CONTACT_STEP && !canPushSheep(context, sheep, dx * amount, dz * amount)) return false;
    const nx = priorX - dx * amount;
    const nz = priorZ - dz * amount;
    const gap = separation(footprint, heading, DOG_FOOTPRINT, dog.yaw, nx, nz);
    return gap >= -EPSILON || (priorGap < 0 && gap >= priorGap && movingApart(priorX, priorZ, nx, nz));
  });
  sheep.position.x = start.x + dx * fraction;
  sheep.position.z = start.z + dz * fraction;
  sheep.position.y = context.terrain?.getHeightAt(sheep.position.x, sheep.position.z) ?? start.y;
  if (fraction < 1) {
    sheep.velocity.x *= fraction;
    sheep.velocity.z *= fraction;
  }
}
