import { Vector3 } from 'three';
import { clamp } from '../core/math.js';
import { FIELD_BOUNDS } from '../world/field.js';
import { triggerBarkJump } from './sheep-animation.js';

const YIELD_DIST  = 8;
const FLEE_DIST   = 11;
const FLEE_SPEED  = 6;
const YIELD_SPEED = 2;
const ARRIVAL_RADIUS = 0.05;
const SHEEP_SPACING = 0.9;
const EDGE_MARGIN = 0.55;

export function createSheepBehavior(rng) {
  return {
    rng,
    walkSpeed: 0,
    timeLeft: rng.range(0.8, 7),
    target: null
  };
}

function startRoaming(sheep, delay = 0) {
  sheep.state = 'roam';
  sheep.behavior.target = null;
  sheep.behavior.timeLeft = delay;
}

function separatedFromSheep(sheep, point, flock) {
  for (const other of flock) {
    if (other === sheep || other.state === 'penned') continue;
    const distance = Math.hypot(point.x - other.position.x, point.z - other.position.z);
    if (distance >= SHEEP_SPACING) continue;
    const currentDistance = Math.hypot(sheep.position.x - other.position.x, sheep.position.z - other.position.z);
    if (distance <= currentDistance) return false;
  }
  return true;
}

function chooseGrazePoint(sheep, context) {
  const { rng } = sheep.behavior;
  const bounds = context.terrain?.bounds ?? FIELD_BOUNDS;
  const minX = bounds.minX + EDGE_MARGIN;
  const maxX = bounds.maxX - EDGE_MARGIN;
  const minZ = bounds.minZ + EDGE_MARGIN;
  const maxZ = bounds.maxZ - EDGE_MARGIN;
  const startX = clamp(sheep.position.x, minX, maxX);
  const startZ = clamp(sheep.position.z, minZ, maxZ);
  const target = new Vector3();
  let bareTarget = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const direction = rng.range(0, 2 * Math.PI);
    const distance = rng.range(1.5, 4);
    target.set(
      startX + Math.cos(direction) * distance,
      0,
      startZ + Math.sin(direction) * distance
    );
    if (target.x < minX || target.x > maxX || target.z < minZ || target.z > maxZ) continue;
    if (context.pen?.blocksRoaming?.(sheep.position, target)) continue;
    if (!separatedFromSheep(sheep, target, context.sheep.list)) continue;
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
      behavior.timeLeft = behavior.rng.range(3, 7);
    }
  }
  if (sheep.state === 'graze' &&
      (behavior.timeLeft <= 0 || context.terrain?.cover?.isCovered(position.x, position.z))) {
    startRoaming(sheep, behavior.rng.range(0.25, 0.45));
  }
  if (sheep.state !== 'roam') return;

  if (!behavior.target && behavior.timeLeft <= 0) {
    behavior.target = chooseGrazePoint(sheep, context);
    if (behavior.target) behavior.walkSpeed = behavior.rng.range(0.5, 1);
    else behavior.timeLeft = behavior.rng.range(0.5, 1);
  }
  if (!behavior.target) return;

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

  const speed = Math.hypot(velocity.x, velocity.z);
  const preferredSpeed = behavior.walkSpeed * clamp(distance / 0.6, 0.08, 1);
  const speedChange = behavior.walkSpeed * dt / 0.5;
  const nextSpeed = Math.min(distance / dt, speed + clamp(preferredSpeed - speed, -speedChange, speedChange));
  velocity.set(dx / distance * nextSpeed, 0, dz / distance * nextSpeed);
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

export function updateSheepAI(sheep, context, dt) {
  if (dt <= 0) return;
  const { dog } = context;
  const { position, velocity } = sheep;
  const distToDog = position.distanceTo(dog.position);

  if (sheep.state === 'flee') {
    sheep.fleeTimer -= dt;
    if (sheep.fleeTimer <= 0) sheep.state = 'recover';
  } else if (sheep.state === 'yield' && distToDog > YIELD_DIST + 2) {
    sheep.state = 'recover';
  }
  if (sheep.state !== 'flee' && distToDog <= YIELD_DIST) sheep.state = 'yield';

  if (sheep.state === 'yield' || sheep.state === 'flee') {
    const speed = sheep.state === 'flee' ? FLEE_SPEED : YIELD_SPEED;
    velocity.subVectors(position, dog.position).normalize().multiplyScalar(speed);
  } else if (sheep.state === 'recover') {
    recoverFromDog(sheep, context, dt);
  } else {
    updateNaturalActivity(sheep, context, dt);
  }

  position.x += velocity.x * dt;
  position.z += velocity.z * dt;
  if (context.terrain) position.y = context.terrain.getHeightAt(position.x, position.z);
}
