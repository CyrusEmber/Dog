import { Vector3 } from 'three';
import { clamp } from '../core/math.js';
import { FIELD_BOUNDS } from '../world/field.js';
import { triggerBarkJump } from './sheep-animation.js';
import { bodyReach } from './animal-contact.js';
import { getDogs } from './dogs.js';
import { barrierPathAllows, groundBarrierFilter, worldBarriers } from '../world/barrier-contact.js';

const YIELD_DIST  = 8;
const FLEE_DIST   = 11;
const FLEE_SPEED  = 6;
const YIELD_SPEED = 2;
const ARRIVAL_RADIUS = 0.05;
const EDGE_MARGIN = 0.55;
const WALK_BRAKE_TIME = 0.8;
const NEIGHBOR_LOOKAHEAD = [0, 0.4];
const TIMID_YIELD_DIST = 10;
const ALERT_DIST = 12;
const ALERT_RELEASE_DIST = 12.6;
const ALERT_ENTRY_ADVANCE = 0.4;
const ALERT_SUSTAIN_ADVANCE = 0.04;
const ALERT_HOLD = 0.85;
const FOODIE_MEAL = [5, 9];

export function createSheepBehavior(rng, personality) {
  const behavior = {
    rng,
    walkSpeed: 0,
    timeLeft: personality === 'foodie' ? rng.range(...FOODIE_MEAL) : rng.range(0.8, 7),
    target: null
  };
  if (personality === 'timid') {
    behavior.alert = { dogPosition: null, advance: 0, hold: 0, resumeState: null };
  }
  return behavior;
}

function startRoaming(sheep, delay = 0) {
  sheep.state = 'roam';
  sheep.behavior.target = null;
  sheep.behavior.timeLeft = delay;
}

function sheepSpacing(sheep, other, heading, dx, dz) {
  const towardNeighbor = Math.atan2(dx, dz);
  const { x, z } = other.velocity;
  const neighborHeading = Math.hypot(x, z) > 0.1 ? Math.atan2(x, z) : other.model.rotation.y;
  return bodyReach(sheep.model.userData.footprint, towardNeighbor - heading) +
    bodyReach(other.model.userData.footprint, towardNeighbor + Math.PI - neighborHeading) + 0.02;
}

function separatedFromSheep(sheep, point, flock) {
  const heading = Math.atan2(point.x - sheep.position.x, point.z - sheep.position.z);
  for (const other of flock) {
    if (other === sheep || other.state === 'penned') continue;
    const dx = other.position.x - point.x;
    const dz = other.position.z - point.z;
    const distance = Math.hypot(dx, dz);
    if (distance >= sheepSpacing(sheep, other, heading, dx, dz)) continue;
    const currentDistance = Math.hypot(sheep.position.x - other.position.x, sheep.position.z - other.position.z);
    if (distance <= currentDistance) return false;
  }
  return true;
}

function clearanceAhead(sheep, directionX, directionZ, flock) {
  const heading = Math.atan2(directionX, directionZ);
  let clearance = Infinity;
  for (const other of flock) {
    if (other === sheep || other.state === 'penned') continue;
    const dx = other.position.x - sheep.position.x;
    const dz = other.position.z - sheep.position.z;
    for (const ahead of NEIGHBOR_LOOKAHEAD) {
      const x = dx + other.velocity.x * ahead;
      const z = dz + other.velocity.z * ahead;
      const forward = x * directionX + z * directionZ;
      if (forward <= 0) continue;
      const sideways = x * directionZ - z * directionX;
      const radius = sheepSpacing(sheep, other, heading, x, z) + 0.08;
      if (Math.abs(sideways) >= radius) continue;
      const nearEdge = forward - Math.sqrt(radius * radius - sideways * sideways);
      clearance = Math.min(clearance, Math.max(0, nearEdge));
    }
  }
  return clearance;
}

function chooseGrazePoint(sheep, context) {
  const { rng } = sheep.behavior;
  const foodie = sheep.personality === 'foodie';
  const minDistance = foodie ? 1 : 1.5;
  const maxDistance = foodie ? 2.5 : 4;
  const bounds = context.terrain?.bounds ?? FIELD_BOUNDS;
  const minX = bounds.minX + EDGE_MARGIN;
  const maxX = bounds.maxX - EDGE_MARGIN;
  const minZ = bounds.minZ + EDGE_MARGIN;
  const maxZ = bounds.maxZ - EDGE_MARGIN;
  const startX = clamp(sheep.position.x, minX, maxX);
  const startZ = clamp(sheep.position.z, minZ, maxZ);
  const target = new Vector3();
  let bareTarget = null;
  const barriers = worldBarriers(context);
  const vertical = groundBarrierFilter(context.terrain, sheep.model.userData.footprint.height);
  for (let attempt = 0; attempt < 12; attempt++) {
    const direction = rng.range(0, 2 * Math.PI);
    const distance = rng.range(minDistance, maxDistance);
    target.set(
      startX + Math.cos(direction) * distance,
      0,
      startZ + Math.sin(direction) * distance
    );
    if (target.x < minX || target.x > maxX || target.z < minZ || target.z > maxZ) continue;
    if (context.pen?.blocksRoaming?.(sheep.position, target)) continue;
    if (!separatedFromSheep(sheep, target, context.sheep.list)) continue;
    const dx = target.x - sheep.position.x;
    const dz = target.z - sheep.position.z;
    const reach = Math.hypot(dx, dz);
    if (reach <= ARRIVAL_RADIUS || clearanceAhead(sheep, dx / reach, dz / reach, context.sheep.list) < 0.2) continue;
    if (barriers?.length) {
      const yaw = Math.atan2(dx, dz);
      if (!barrierPathAllows(barriers, sheep.position.x, sheep.position.z,
        dx, dz, sheep.model.userData.contactBody, yaw, vertical)) continue;
    }
    if (!context.terrain?.cover?.isCovered(target.x, target.z)) return target;
    bareTarget ??= target.clone();
  }
  return bareTarget;
}

function updateNaturalActivity(sheep, context, dt) {
  const { behavior, position, velocity } = sheep;
  behavior.timeLeft -= dt;
  if (sheep.state === 'settle' && behavior.timeLeft <= 0) {
    if (context.terrain?.cover?.isCovered(position.x, position.z)) {
      startRoaming(sheep, behavior.rng.range(0.5, 1));
    } else {
      sheep.state = 'graze';
      behavior.timeLeft = sheep.personality === 'foodie' ? behavior.rng.range(...FOODIE_MEAL) : behavior.rng.range(3, 7);
    }
  }
  if (sheep.state === 'graze' &&
      (behavior.timeLeft <= 0 || context.terrain?.cover?.isCovered(position.x, position.z))) {
    startRoaming(sheep);
  }
  if (sheep.state !== 'roam') return;

  if (!behavior.target && behavior.timeLeft <= 0) {
    behavior.target = chooseGrazePoint(sheep, context);
    if (behavior.target) {
      behavior.walkSpeed = behavior.rng.range(0.5, 1);
      behavior.timeLeft = behavior.rng.range(0.3, 0.45);
    } else {
      behavior.timeLeft = behavior.rng.range(0.5, 1);
    }
  }
  if (!behavior.target || behavior.timeLeft > 0) return;

  const dx = behavior.target.x - position.x;
  const dz = behavior.target.z - position.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= ARRIVAL_RADIUS) {
    velocity.set(0, 0, 0);
    sheep.state = 'settle';
    behavior.target = null;
    behavior.timeLeft = behavior.rng.range(0.3, 0.6);
    return;
  }

  const directionX = dx / distance;
  const directionZ = dz / distance;
  const clearance = clearanceAhead(sheep, directionX, directionZ, context.sheep.list);
  const speed = Math.hypot(velocity.x, velocity.z);
  if (clearance < 0.2 && speed < 0.07) {
    velocity.set(0, 0, 0);
    startRoaming(sheep, behavior.rng.range(0.4, 0.9));
    return;
  }
  const arrivalSpeed = behavior.walkSpeed * clamp(distance / 0.6, 0.08, 1);
  const preferredSpeed = Math.min(arrivalSpeed, Math.max(0, clearance - 0.08) / WALK_BRAKE_TIME);
  const speedChange = behavior.walkSpeed * dt / 0.5;
  const nextSpeed = Math.min(distance / dt, speed + clamp(preferredSpeed - speed, -speedChange, speedChange));
  velocity.set(directionX * nextSpeed, 0, directionZ * nextSpeed);
  const next = new Vector3().copy(position).addScaledVector(velocity, dt);
  if (!separatedFromSheep(sheep, next, context.sheep.list) ||
      context.pen?.blocksRoaming?.(position, next)) {
    velocity.set(0, 0, 0);
    startRoaming(sheep, behavior.rng.range(0.4, 0.9));
  }
}

function recoverFromDog(sheep, context, dt) {
  const { position, velocity } = sheep;
  const speed = Math.hypot(velocity.x, velocity.z);
  const nextSpeed = Math.max(0, speed - 9 * dt);
  if (nextSpeed > 0) {
    velocity.multiplyScalar(nextSpeed / speed);
    const next = new Vector3().copy(position).addScaledVector(velocity, dt);
    const bounds = context.terrain?.bounds ?? FIELD_BOUNDS;
    if (next.x >= bounds.minX && next.x <= bounds.maxX &&
        next.z >= bounds.minZ && next.z <= bounds.maxZ &&
        !context.pen?.blocksRoaming?.(position, next)) return;
  }
  velocity.set(0, 0, 0);
  startRoaming(sheep, sheep.behavior.rng.range(0.3, 0.6));
}

function updateTimidAlert(sheep, dogPosition, distToDog, dt) {
  const { alert } = sheep.behavior;
  const canAlert = distToDog <= ALERT_RELEASE_DIST &&
    sheep.state !== 'yield' && sheep.state !== 'flee' && sheep.state !== 'recover';
  // Compare both dog positions against the sheep's current position. Its own grazing walk cannot trigger alert.
  if (canAlert && alert.dogPosition) {
    const alerted = sheep.state === 'alert';
    alert.advance += sheep.position.distanceTo(alert.dogPosition) - distToDog;
    // While alerted, keep retreat in the tally so the dog must close beyond its last approach to extend the hold.
    if (!alerted) alert.advance = Math.max(0, alert.advance);
    alert.hold = Math.max(0, alert.hold - dt);
    const requiredAdvance = alerted ? ALERT_SUSTAIN_ADVANCE : ALERT_ENTRY_ADVANCE;
    if (distToDog <= ALERT_DIST && alert.advance >= requiredAdvance) {
      alert.advance = 0;
      alert.hold = ALERT_HOLD;
      if (!alerted) {
        alert.resumeState = sheep.state;
        sheep.state = 'alert';
      }
    }
  } else {
    alert.advance = 0;
    alert.hold = 0;
  }
  alert.dogPosition ??= new Vector3();
  alert.dogPosition.copy(dogPosition);
  if (sheep.state === 'alert' && alert.hold === 0) {
    sheep.state = alert.resumeState;
    alert.advance = 0;
  }
}

export function initSheepBarkListener(context) {
  context.events.on('dog:bark', ({ pos }) => {
    if (!context.sheep.active) return;
    for (const sheep of context.sheep.list) {
      if (sheep.state === 'penned') continue;
      if (sheep.position.distanceTo(pos) <= FLEE_DIST) {
        sheep.state = 'flee';
        sheep.fleeTimer = 1.5;
        triggerBarkJump(sheep);
      }
    }
  });
}

function steerAroundProps(sheep, context) {
  const props = context.props?.colliders;
  const { position, velocity, model, id } = sheep;
  const speed = Math.hypot(velocity.x, velocity.z);
  if (!props?.length || speed < 0.1) return;
  const heading = Math.atan2(velocity.x, velocity.z);
  const distance = Math.min(1.4, speed * 0.55);
  const vertical = groundBarrierFilter(context.terrain, model.userData.footprint.height);
  const { contactBody } = model.userData;
  const clear = (barriers, yaw) => {
    const dx = Math.sin(yaw) * distance;
    const dz = Math.cos(yaw) * distance;
    return barrierPathAllows(barriers, position.x, position.z, dx, dz, contactBody, yaw, vertical);
  };
  if (clear(props, heading)) return;
  const side = id % 2 === 0 ? 1 : -1;
  const barriers = worldBarriers(context);
  for (const offset of [0.40, 0.75, 1.1, 1.45, 1.75]) {
    for (const sign of [side, -side]) {
      const angle = heading + sign * offset;
      if (clear(barriers, angle)) {
        velocity.set(Math.sin(angle) * speed, 0, Math.cos(angle) * speed);
        return;
      }
    }
  }
}

export function updateSheepAI(sheep, context, dt, gatePressure = false, waitAtGate = false) {
  if (dt <= 0) return;
  const { position, velocity, behavior } = sheep;
  const dogs = getDogs(context);
  const carryingDog = dogs.some(candidate => candidate.ridingSheep === sheep);
  let dog = null;
  let distToDog = Infinity;
  for (const candidate of dogs) {
    if (candidate.ridingSheep === sheep) continue;
    const distance = position.distanceTo(candidate.position);
    if (distance < distToDog) {
      dog = candidate;
      distToDog = distance;
    }
  }
  const yieldDistance = behavior.alert ? TIMID_YIELD_DIST : YIELD_DIST;

  if (sheep.state === 'flee') {
    sheep.fleeTimer -= dt;
    if (sheep.fleeTimer <= 0) sheep.state = 'recover';
  } else if (sheep.state === 'yield' && distToDog > yieldDistance + 2) {
    sheep.state = 'recover';
  }
  if (sheep.state !== 'flee' && (distToDog <= yieldDistance || gatePressure)) sheep.state = 'yield';
  if (behavior.alert) updateTimidAlert(sheep, dog.position, distToDog, dt);

  if (sheep.state === 'yield' || sheep.state === 'flee') {
    const speed = sheep.state === 'flee' ? FLEE_SPEED : YIELD_SPEED;
    if (carryingDog) {
      // 背上的叫声仍惊动这只羊，但骑手相对羊的偏移不能变成回头追逐的逃跑方向。
      const heading = sheep.model.rotation.y;
      velocity.set(Math.sin(heading) * speed, 0, Math.cos(heading) * speed);
    } else {
      if (dog) velocity.subVectors(position, dog.position).normalize().multiplyScalar(speed);
      else velocity.set(0, 0, 0);
      if (gatePressure && distToDog > YIELD_DIST) {
        const [x, z] = context.pen.forward;
        velocity.set(x * speed, 0, z * speed);
      }
      if (waitAtGate) {
        const [x, z] = context.pen.forward;
        const [sideOffset] = context.pen.layout.toLocal(position.x, position.z);
        const side = Math.sign(sideOffset) * 0.35;
        velocity.set(-x * 0.85 + z * side, 0, -z * 0.85 - x * side);
        sheep.gateHeading = context.pen.layout.yaw;
      } else {
        sheep.gateHeading = context.pen?.guideDriven?.(position, velocity);
      }
    }
    if (!waitAtGate) steerAroundProps(sheep, context);
  } else if (sheep.state === 'recover') {
    recoverFromDog(sheep, context, dt);
  } else if (sheep.state === 'alert') {
    velocity.set(0, 0, 0);
  } else {
    updateNaturalActivity(sheep, context, dt);
  }

  position.x += velocity.x * dt;
  position.z += velocity.z * dt;
  if (context.terrain) position.y = context.terrain.getHeightAt(position.x, position.z);
}
