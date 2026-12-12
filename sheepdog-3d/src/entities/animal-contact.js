import { FIELD_BOUNDS } from '../world/field.js';
import { lerp } from '../core/math.js';
import { barrierAllows, bodyReach, contact, groundBarrierFilter, limitBarrierTurn, overlapsProp, propBarrierShape, resolveBarrierMotion, worldBarriers } from '../world/barrier-contact.js';
import { getDogs } from './dogs.js';
export { bodyReach } from '../world/barrier-contact.js';

const DOG_FOOTPRINT = { side: 0.29, front: 0.62, back: 0.62 };
const DOG_HEIGHT = 1.14;
const CONTACT_STEP = 0.10;
const TURN_ROOM_RADIUS = Math.max(DOG_FOOTPRINT.side, DOG_FOOTPRINT.front, DOG_FOOTPRINT.back) + CONTACT_STEP;
const TURN_ROOM = { side: TURN_ROOM_RADIUS, front: TURN_ROOM_RADIUS, back: TURN_ROOM_RADIUS };
// A live flock can give the dog a little room to move while still blocking most of its input.
const BACK_OUT_BLOCKED_RATIO = 0.35;
const BACK_OUT_GAIN_RATIO = 0.15;
const PUSH_SPEED = 2;
const SLIDE_SPEED = 4;
const PROP_STEP_HEIGHT = 0.12;
const EPSILON = 0.00001;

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

export function sheepBackHeight(sheep) {
  const { position, model } = sheep;
  const { footprint, body } = model.userData;
  return position.y + footprint.height + body.position.y * model.scale.y;
}

export function findAimedSheepBack(context, position, directionX, directionZ, speed) {
  let nearest = 2.40 + speed * 0.12;
  let target = null;
  for (const sheep of context.sheep?.list ?? []) {
    const dx = sheep.position.x - position.x;
    const dz = sheep.position.z - position.z;
    const forward = dx * directionX + dz * directionZ;
    const side = dx * directionZ - dz * directionX;
    if (forward <= 0.35 || forward >= nearest || Math.abs(side) > sheep.model.userData.back.side + 0.15) continue;
    nearest = forward;
    target = sheep;
  }
  return target;
}

function localBackPosition(sheep, x, z) {
  const dx = x - sheep.position.x;
  const dz = z - sheep.position.z;
  const c = Math.cos(sheep.model.rotation.y);
  const s = Math.sin(sheep.model.rotation.y);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

export function isAboveSheepBack(sheep, x, z) {
  const { side, length } = sheep.model.userData.back;
  const local = localBackPosition(sheep, x, z);
  return (local.x / side) ** 2 + (local.z / length) ** 2 <= 1;
}

export function sheepBackSurface(sheep, x, z) {
  const local = localBackPosition(sheep, x, z);
  const { position, model } = sheep;
  const { back, body } = model.userData;
  return position.y + body.position.y * model.scale.y + back.sample(local.x, local.z);
}

export function findSheepBack(context, position, previousFeet, nextFeet) {
  let best = null;
  let height = -Infinity;
  for (const sheep of context.sheep?.list ?? []) {
    const top = sheepBackHeight(sheep);
    if (top <= height || previousFeet < top - EPSILON || nextFeet > top ||
        !isAboveSheepBack(sheep, position.x, position.z)) continue;
    best = sheep;
    height = top;
  }
  return best;
}

function dogBodyContact(sheep, position, yaw) {
  return contact(DOG_FOOTPRINT, yaw, sheep.model.userData.contactBody, sheep.model.rotation.y,
    sheep.position.x - position.x, sheep.position.z - position.z);
}

export function overlapsSheepBody(sheep, position, yaw) {
  return dogBodyContact(sheep, position, yaw).gap < -EPSILON;
}

export function deflectDogFromSheep(context, position, yaw, previousFeet, nextFeet, dt) {
  const blockers = (context.sheep?.list ?? []).filter(sheep =>
    nextFeet < sheepBackHeight(sheep) && nextFeet + DOG_HEIGHT > sheep.position.y);
  const overlap = blockers.map(sheep => ({ sheep, ...dogBodyContact(sheep, position, yaw) }))
    .filter(hit => hit.gap < -EPSILON);
  if (!overlap.some(({ sheep }) => previousFeet >= sheepBackHeight(sheep) - EPSILON)) return true;

  const candidate = { x: position.x, z: position.z };
  let cleared = false;
  function moveIfClear(dx, dz) {
    candidate.x = position.x + dx;
    candidate.z = position.z + dz;
    if (blockers.some(sheep => overlapsSheepBody(sheep, candidate, yaw))) return false;
    const distance = Math.hypot(dx, dz);
    const fraction = Math.min(1, SLIDE_SPEED * dt / distance);
    const x = position.x + dx * fraction;
    const z = position.z + dz * fraction;
    const vertical = prop => propBarrierShape(prop, previousFeet, previousFeet + DOG_HEIGHT);
    if (!barrierAllows(worldBarriers(context), position.x, position.z, x, z, DOG_FOOTPRINT, yaw, yaw, vertical)) return false;
    position.x = x;
    position.z = z;
    cleared = fraction === 1;
    return true;
  }
  // 边沿可顺法线滑落。夹在两只羊之间时，候选落点必须同时避开所有羊。
  for (const { gap, nx, nz } of overlap) {
    if (moveIfClear((gap - EPSILON) * nx, (gap - EPSILON) * nz)) return cleared;
  }
  for (let radius = 0.05; radius <= 2; radius += 0.05) {
    for (let i = 0; i < 16; i++) {
      const angle = yaw + Math.PI + Math.PI * i / 8;
      if (moveIfClear(radius * Math.sin(angle), radius * Math.cos(angle))) return cleared;
    }
  }
  return false;
}

function canPushSheep(context, sheep, offsetX, offsetZ, torsoOnly = false) {
  const x = sheep.position.x + offsetX;
  const z = sheep.position.z + offsetZ;
  const { footprint, contactBody } = sheep.model.userData;
  const shape = torsoOnly ? contactBody : footprint;
  const heading = sheep.model.rotation.y;
  const vertical = groundBarrierFilter(context.terrain, footprint.height);
  if (!barrierAllows(worldBarriers(context), sheep.position.x, sheep.position.z, x, z,
    contactBody, heading, heading, vertical)) return false;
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
    const neighborShape = torsoOnly ? neighbor.model.userData.contactBody : neighbor.model.userData.footprint;
    const neighborHeading = neighbor.model.rotation.y;
    const nextGap = contact(shape, heading, neighborShape, neighborHeading, nextX, nextZ).gap;
    if (nextGap >= -EPSILON) continue;
    if (!movingApart(dx, dz, nextX, nextZ) ||
        nextGap <= contact(shape, heading, neighborShape, neighborHeading, dx, dz).gap) return false;
  }
  return true;
}

function canPassSheep(sheep, dog, yaw, x, z, nextYaw, pushX = 0, pushZ = 0) {
  const dx = sheep.position.x - dog.x;
  const dz = sheep.position.z - dog.z;
  const nextX = sheep.position.x + pushX - x;
  const nextZ = sheep.position.z + pushZ - z;
  const { contactBody } = sheep.model.userData;
  const heading = sheep.model.rotation.y;
  const nextGap = contact(DOG_FOOTPRINT, nextYaw, contactBody, heading, nextX, nextZ).gap;
  if (nextGap >= -EPSILON) return true;
  const previousGap = contact(DOG_FOOTPRINT, yaw, contactBody, heading, dx, dz).gap;
  if (dx === nextX && dz === nextZ) return nextGap > previousGap;
  return previousGap < 0 && movingApart(dx, dz, nextX, nextZ) && nextGap >= previousGap;
}

export function moveDogNearSheep(context, position, velocity, yaw, targetYaw, height, nextY, onGround, dt, riding, support) {
  const flock = context.sheep?.list ?? [];
  const barriers = worldBarriers(context);
  const startX = position.x;
  const startZ = position.z;
  if ((!flock.length && !barriers?.length) || !(dt > 0)) {
    position.x += velocity.x * dt;
    position.z += velocity.z * dt;
    return targetYaw;
  }

  const x = velocity.x * dt;
  const z = velocity.z * dt;
  const distance = Math.hypot(x, z);
  const steps = Math.max(1, Math.ceil(distance / CONTACT_STEP));
  const stepDistance = distance / steps;
  const turn = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
  const heightAt = (px, pz) => context.terrain?.getHeightAt(px, pz) ?? 0;
  const canBackOut = onGround && !riding && turn !== 0 && distance > EPSILON;
  const descending = !onGround && nextY <= position.y;
  const previousFeet = position.y - height;
  const clearsHeight = (sheep, feet) => {
    const top = sheepBackHeight(sheep);
    return sheep === riding || feet >= top - EPSILON || feet + DOG_HEIGHT <= sheep.position.y ||
      (descending && previousFeet >= top - EPSILON);
  };
  const feetAt = (px, pz, amount) => {
    if (riding) return previousFeet;
    const ground = heightAt(px, pz);
    if (onGround) return support ? Math.max(previousFeet, ground) : ground;
    return Math.max(ground, lerp(position.y, nextY, amount) - height);
  };
  const solveStep = (from, heading, desiredHeading, at, pushedLeft) => {
    let dx = x / steps;
    let dz = z / steps;
    let plannedPush;
    let turnBlockers;
    let wrongEntries;
    const vertical = (prop, px, pz) => {
      const feet = feetAt(px, pz, at);
      if (feet + DOG_HEIGHT <= prop.bottom + EPSILON || feet >= prop.top - EPSILON ||
          (descending && previousFeet >= prop.top - EPSILON)) return false;
      const slice = propBarrierShape(prop, feet, feet + DOG_HEIGHT);
      if (onGround && prop !== support) return slice;
      const top = localPropRoof(prop, px, pz, desiredHeading);
      if (prop === support) return top > feet + PROP_STEP_HEIGHT ? slice : false;
      return Math.max(feet, descending ? previousFeet : feet) < (top ?? prop.top) - EPSILON ? slice : false;
    };
    const leavingBarrier = !context.props?.colliders?.length && canBackOut && desiredHeading !== heading && barriers?.length &&
      !barrierAllows(barriers, from.x, from.z, from.x, from.z, TURN_ROOM, heading, heading, vertical) &&
      barrierAllows(barriers, from.x, from.z, from.x + dx, from.z + dz, TURN_ROOM, heading, heading, vertical);
    if (context.props?.colliders?.length || leavingBarrier) {
      desiredHeading = limitBarrierTurn(barriers, from, DOG_FOOTPRINT, heading, desiredHeading, vertical);
    }
    const wallPosition = resolveBarrierMotion(barriers, from.x, from.z, dx, dz,
      DOG_FOOTPRINT, desiredHeading, heading, vertical);
    dx = wallPosition.x - from.x;
    dz = wallPosition.z - from.z;
    for (const sheep of flock) {
      if (clearsHeight(sheep, feetAt(from.x + dx, from.z + dz, at)) ||
          canPassSheep(sheep, from, heading, from.x + dx, from.z + dz, desiredHeading)) continue;
      const toX = sheep.position.x - from.x;
      const toZ = sheep.position.z - from.z;
      const ahead = toX * Math.sin(heading) + toZ * Math.cos(heading) > 0;
      // Beside a sheep, defer the turn only if the input leads more away from it than across it.
      const movingOut = -(toX * x + toZ * z) >= Math.abs(toX * z - toZ * x) - EPSILON;
      if (canBackOut && desiredHeading !== heading && (ahead || movingOut) &&
          dogBodyContact(sheep, from, heading).gap <= CONTACT_STEP) {
        (turnBlockers ??= []).push(sheep);
      }
      const { gap, nx, nz } = contact(DOG_FOOTPRINT, desiredHeading, sheep.model.userData.contactBody,
        sheep.model.rotation.y, toX, toZ);
      const inward = dx * nx + dz * nz;
      const room = Math.max(0, gap);
      const blocked = Math.max(0, inward - room);
      if (blocked <= EPSILON) continue;
      let pushed = 0;
      if (!plannedPush && sheep.state !== 'penned' && context.sheep.active && pushedLeft > 0) {
        const request = Math.min(blocked, pushedLeft);
        const fraction = freeFraction(amount => canPushSheep(context, sheep,
          nx * request * amount, nz * request * amount));
        pushed = request * fraction;
        // The dog can occupy only the space the sheep is allowed to clear.
        const wrongEntry = context.pen?.wrongEntry?.(sheep, sheep.position,
          { x: sheep.position.x + nx * pushed, z: sheep.position.z + nz * pushed });
        if (wrongEntry) {
          pushed *= wrongEntry.fraction;
          (wrongEntries ??= []).push({ sheep, nx, nz, reach: room + pushed, wrongEntry });
        }
        if (pushed > EPSILON) {
          plannedPush = { sheep, nx, nz, room, distance: pushed };
        } else pushed = 0;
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
      const px = from.x + dx * amount;
      const pz = from.z + dz * amount;
      const nextHeading = lerp(heading, desiredHeading, amount);
      if (!barrierAllows(barriers, from.x, from.z, px, pz, DOG_FOOTPRINT, nextHeading, heading, vertical)) return false;
      const feet = feetAt(px, pz, at);
      const push = pushForMotion(amount);
      return flock.every(sheep => {
        if (clearsHeight(sheep, feet)) return true;
        if (sheep === plannedPush?.sheep) return canPassSheep(sheep, from, heading, px, pz,
          nextHeading, plannedPush.nx * push, plannedPush.nz * push);
        return canPassSheep(sheep, from, heading, px, pz, nextHeading);
      });
    });
    return { dx: dx * fraction, dz: dz * fraction, heading: lerp(heading, desiredHeading, fraction),
      turnBlockers, plannedPush, push: pushForMotion(fraction), wrongEntries };
  };
  const tryRetreat = () => {
    const retreat = { x: startX, z: startZ };
    const vertical = (prop, px, pz) => {
      const feet = feetAt(px, pz, 1);
      return propBarrierShape(prop, feet, feet + DOG_HEIGHT);
    };
    // Keep movement and turning coupled next to a gate, wall or prop that needs both for passage.
    const hasTurnRoom = () => barrierAllows(barriers, retreat.x, retreat.z, retreat.x, retreat.z, TURN_ROOM, yaw, yaw, vertical);
    if (!hasTurnRoom()) return null;
    for (let step = 1; step <= steps; step++) {
      const slide = solveStep(retreat, yaw, yaw, step / steps, 0);
      retreat.x += slide.dx;
      retreat.z += slide.dz;
      if (!hasTurnRoom()) return null;
    }
    return retreat;
  };

  const pushBudget = PUSH_SPEED * dt;
  let pushedLeft = pushBudget;
  let heading = yaw;
  for (let step = 1; step <= steps; step++) {
    const combined = solveStep(position, heading, yaw + turn * step / steps, step / steps, pushedLeft);
    if (combined.turnBlockers && pushedLeft === pushBudget &&
        (combined.dx * x + combined.dz * z) / distance <= stepDistance * BACK_OUT_BLOCKED_RATIO) {
      const retreat = tryRetreat();
      if (retreat) {
        const progress = ((retreat.x - position.x - combined.dx) * x +
          (retreat.z - position.z - combined.dz) * z) / distance;
        // Compare against the progress the combined route could still make this frame.
        if (progress > (steps - step + BACK_OUT_GAIN_RATIO) * stepDistance + EPSILON &&
            combined.turnBlockers.some(({ position: sheep }) =>
              movingApart(sheep.x - startX, sheep.z - startZ, sheep.x - retreat.x, sheep.z - retreat.z))) {
          position.x = retreat.x;
          position.z = retreat.z;
          heading = yaw;
          break;
        }
      }
    }
    position.x += combined.dx;
    position.z += combined.dz;
    heading = combined.heading;
    const { push, plannedPush } = combined;
    if (push > EPSILON) {
      const { sheep, nx, nz } = plannedPush;
      context.sheep.moveContact(sheep, sheep.position.x + nx * push, sheep.position.z + nz * push);
      pushedLeft -= push;
    }
    for (const { sheep, nx, nz, reach, wrongEntry } of combined.wrongEntries ?? []) {
      if (combined.dx * nx + combined.dz * nz >= reach - EPSILON &&
          wrongEntry.reachedGate(sheep.position.x, sheep.position.z)) context.sheep.rejectWrongEntry(sheep);
    }
  }
  velocity.x = (position.x - startX) / dt;
  velocity.z = (position.z - startZ) / dt;
  return heading;
}

export function keepRiderClearOfBarrier(context, position, start, oldYaw, yaw, feet) {
  const barriers = worldBarriers(context);
  const vertical = prop => propBarrierShape(prop, feet, feet + DOG_HEIGHT);
  const moved = resolveBarrierMotion(barriers, start.x, start.z,
    position.x - start.x, position.z - start.z, DOG_FOOTPRINT, oldYaw, oldYaw, vertical);
  position.x = moved.x;
  position.z = moved.z;
  return limitBarrierTurn(barriers, position, DOG_FOOTPRINT, oldYaw, yaw, vertical);
}

export function limitInsideSheepStep(context, sheep, dx, dz) {
  return freeFraction(amount => canPushSheep(context, sheep, dx * amount, dz * amount, true));
}

export function limitSheepTurn(context, sheep, oldYaw, nextYaw) {
  const { contactBody } = sheep.model.userData;
  const fraction = freeFraction(amount => {
    const yaw = lerp(oldYaw, nextYaw, amount);
    return context.sheep.list.every(neighbor => {
      if (neighbor === sheep) return true;
      const dx = neighbor.position.x - sheep.position.x;
      const dz = neighbor.position.z - sheep.position.z;
      const shape = neighbor.model.userData.contactBody;
      const heading = neighbor.model.rotation.y;
      const nextGap = contact(contactBody, yaw, shape, heading, dx, dz).gap;
      return nextGap >= -EPSILON || nextGap >= contact(contactBody, oldYaw, shape, heading, dx, dz).gap;
    });
  });
  return lerp(oldYaw, nextYaw, fraction);
}

// Clip the proposed ground step before it is shared with another sheep.
export function clipSheepStep(context, barriers, sheep, dx, dz) {
  const start = sheep.prevPosition;
  const { contactBody, footprint } = sheep.model.userData;
  const heading = sheep.model.rotation.y;
  if (barriers?.length && (dx || dz)) {
    const moved = resolveBarrierMotion(barriers, start.x, start.z, dx, dz, contactBody,
      heading, heading, groundBarrierFilter(context.terrain, footprint.height));
    dx = moved.x - start.x;
    dz = moved.z - start.z;
  }
  const reach = Math.max(contactBody.side, contactBody.front, contactBody.back) + DOG_FOOTPRINT.front;
  for (const dog of getDogs(context)) {
    if (!dx && !dz) break;
    if (dog.feetY === undefined || dog.ridingSheep === sheep ||
        dog.feetY >= sheepBackHeight(sheep) - EPSILON || dog.feetY + DOG_HEIGHT <= start.y) continue;
    const priorX = dog.position.x - start.x;
    const priorZ = dog.position.z - start.z;
    if (Math.abs(priorX) > reach + Math.abs(dx) || Math.abs(priorZ) > reach + Math.abs(dz)) continue;
    const priorGap = contact(contactBody, heading, DOG_FOOTPRINT, dog.yaw, priorX, priorZ).gap;
    const fraction = freeFraction(amount => {
      const nx = priorX - dx * amount;
      const nz = priorZ - dz * amount;
      const gap = contact(contactBody, heading, DOG_FOOTPRINT, dog.yaw, nx, nz).gap;
      return gap >= -EPSILON || (priorGap < 0 && gap >= priorGap && movingApart(priorX, priorZ, nx, nz));
    });
    dx *= fraction;
    dz *= fraction;
  }
  const wrongEntry = context.pen?.wrongEntry?.(sheep, start, { x: start.x + dx, z: start.z + dz });
  if (wrongEntry) return { dx: dx * wrongEntry.fraction, dz: dz * wrongEntry.fraction, wrongEntry };
  return { dx, dz };
}

function localPropRoof(prop, x, z, yaw) {
  if (!prop.surfaceAt) return prop.top;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let roof = prop.surfaceAt(x, z) ?? -Infinity;
  for (const side of [-0.16, 0.16]) {
    for (const length of [-0.43, 0.43]) {
      roof = Math.max(roof, prop.surfaceAt(x + side * c + length * s, z - side * s + length * c) ?? -Infinity);
    }
  }
  return Number.isFinite(roof) ? roof : null;
}

export function dogObstacleSupport(context, x, z, yaw, previousFeet, terrainY, standingOn) {
  let height = terrainY;
  let support = null;
  for (const prop of context.props?.colliders ?? []) {
    if (prop.top <= height || previousFeet < prop.bottom - EPSILON ||
        !overlapsProp(prop, x, z, DOG_FOOTPRINT, yaw)) continue;
    const roof = localPropRoof(prop, x, z, yaw);
    const climb = prop === standingOn ? PROP_STEP_HEIGHT : EPSILON;
    if (roof != null && roof > height && previousFeet >= roof - climb) {
      height = roof;
      support = prop;
    }
  }
  return { height, prop: support };
}

export function dogObstacleCeiling(context, x, z, yaw, previousFeet, nextFeet) {
  let ceiling = nextFeet;
  for (const prop of context.props?.colliders ?? []) {
    const clearance = prop.bottom - DOG_HEIGHT;
    if (ceiling <= clearance || previousFeet >= prop.top || !overlapsProp(prop, x, z, DOG_FOOTPRINT, yaw)) continue;
    if (!prop.footprintBetween) {
      if (previousFeet <= clearance + EPSILON) ceiling = clearance;
      continue;
    }
    const hits = feet => overlapsProp(prop, x, z, DOG_FOOTPRINT, yaw,
      propBarrierShape(prop, previousFeet, feet + DOG_HEIGHT));
    if (!hits(ceiling) || hits(previousFeet)) continue;
    let low = previousFeet;
    let high = ceiling;
    for (let step = 0; step < 8; step++) {
      const mid = (low + high) / 2;
      if (hits(mid)) high = mid;
      else low = mid;
    }
    ceiling = low;
  }
  return ceiling;
}

export function clearObstacleSpawns(context) {
  if (!context.props?.colliders?.length) return;
  const barriers = worldBarriers(context);
  const { terrain } = context;
  function move(position, feetOffset, footprint, yaw, height) {
    const { x, z } = position;
    const vertical = groundBarrierFilter(terrain, height);
    if (barrierAllows(context.props.colliders, x, z, x, z, footprint, yaw, yaw, vertical)) return false;
    const { minX, maxX, minZ, maxZ } = terrain.bounds;
    for (let distance = 0.25; distance <= 8; distance += 0.25) {
      for (let i = 0; i < 16; i++) {
        const angle = i * Math.PI / 8;
        const dx = Math.sin(angle) * distance;
        const dz = Math.cos(angle) * distance;
        const px = x + dx;
        const pz = z + dz;
        if (px < minX || px > maxX || pz < minZ || pz > maxZ ||
            context.pen?.blocksRoaming?.(position, { x: px, z: pz }) ||
            !barrierAllows(barriers, px, pz, px, pz, footprint, yaw, yaw, vertical)) continue;
        const fenced = resolveBarrierMotion(context.pen?.barriers, x, z, dx, dz, footprint, yaw);
        if (Math.hypot(fenced.x - px, fenced.z - pz) > 0.01) continue;
        position.set(px, terrain.getHeightAt(px, pz) + feetOffset, pz);
        return true;
      }
    }
    return false;
  }
  for (const dog of getDogs(context)) {
    if (dog.feetY !== undefined) move(dog.position, dog.position.y - dog.feetY, DOG_FOOTPRINT, dog.yaw, DOG_HEIGHT);
  }
  for (const sheep of context.sheep?.list ?? []) {
    const { contactBody, footprint } = sheep.model.userData;
    if (move(sheep.position, 0, contactBody, sheep.model.rotation.y, footprint.height)) {
      sheep.prevPosition.copy(sheep.position);
    }
  }
}

export function separateDogs(context, touching) {
  const dogs = getDogs(context);
  const close = new Set();
  for (let i = 0; i < dogs.length; i++) {
    const first = dogs[i];
    for (const second of dogs.slice(i + 1)) {
      const dx = second.position.x - first.position.x;
      const dz = second.position.z - first.position.z;
      const distance = Math.hypot(dx, dz);
      if (distance >= 0.7 || Math.abs(first.feetY - second.feetY) >= DOG_HEIGHT || first.ridingSheep || second.ridingSheep) continue;
      const key = [first.id, second.id].sort().join(':');
      close.add(key);
      if (!touching.has(key)) context.events.emit('dog:contact', { ids: [first.id, second.id] });
      const step = (0.7 - distance) * 0.5;
      const nx = distance ? dx / distance : 1;
      const nz = distance ? dz / distance : 0;
      for (const [sign, dog] of [[-1, first], [1, second]]) {
        if (dog.remote) continue;
        const p = dog.position;
        const vertical = prop => propBarrierShape(prop, dog.feetY, dog.feetY + DOG_HEIGHT);
        const next = resolveBarrierMotion(worldBarriers(context), p.x, p.z, sign * nx * step, sign * nz * step,
          DOG_FOOTPRINT, dog.yaw, dog.yaw, vertical);
        p.x = next.x;
        p.z = next.z;
      }
    }
  }
  return close;
}
