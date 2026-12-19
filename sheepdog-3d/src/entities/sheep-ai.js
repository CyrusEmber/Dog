import { Vector3 } from 'three';
import { clamp } from '../core/math.js';
import { FIELD_BOUNDS } from '../world/field.js';
import { triggerBarkJump } from './sheep-animation.js';
import { bodyReach } from './animal-contact.js';
import { companion, senseDogs, steerFromBark, steerStraggler, yieldPace } from './sheep-driving.js';
import { reactionTime, updateResponse } from './sheep-response.js';
import { barkProfile } from './bark.js';
import { barrierPathAllows, groundBarrierFilter, worldBarriers } from '../world/barrier-contact.js';

const FLEE_SPEED  = 7;
const YIELD_SPEED = 5;
const WALK_SPEED = 4;
const WALK_ACCELERATION = 8;
const WALK_DECELERATION = 5;
const CLOSE_DOG_DISTANCE = 2;
const ARRIVAL_RADIUS = 0.05;
const EDGE_MARGIN = 0.55;
const WALK_BRAKE_TIME = 0.8;
const NEIGHBOR_LOOKAHEAD = [0, 0.4];
const ALERT_DIST = 12;
const ALERT_RELEASE_DIST = 12.6;
const ALERT_ENTRY_ADVANCE = 0.4;
const ALERT_SUSTAIN_ADVANCE = 0.04;
const ALERT_HOLD = 0.85;
const FOODIE_MEAL = [5, 9];
const DRIVEN_ACCELERATION = 24;
const DRIVEN_TURN_RATE = 12;
const YIELD_TURN_RATE = 5;
const YIELD_TURN_CLEARANCE_SQ = 2.2 ** 2;
const NEARBY_FLOCK_DISTANCE_SQ = 6 ** 2;

export function createSheepBehavior(rng, personality) {
  const behavior = {
    rng,
    stress: 0,
    signal: 0,
    response: null,
    vigilance: 0,
    bark: null,
    startle: 0,
    barkPush: 0,
    barkDelay: 0,
    mealAlert: 0,
    mischief: 7,
    follow: null,
    drivenHeading: null,
    drivenTime: 0,
    obstruction: null,
    bend: 0,
    standOff: 0,
    lookBack: 0,
    glance: 0,
    timeLeft: personality === 'foodie' ? rng.range(...FOODIE_MEAL) : rng.range(0, 2),
    target: null
  };
  if (personality === 'timid') {
    behavior.alert = { dog: null, dogPosition: new Vector3(), advance: 0, hold: 0, resumeState: null };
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
  const neighborHeading = Math.hypot(x, z) > 0.1 ? Math.atan2(x, z) : other.heading ?? other.model.rotation.y;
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

function canWalkTo(sheep, context, target) {
  const { position, model } = sheep;
  if (context.pen?.blocksRoaming?.(position, target) || !separatedFromSheep(sheep, target, context.sheep.list)) return false;
  const dx = target.x - position.x;
  const dz = target.z - position.z;
  const reach = Math.hypot(dx, dz);
  if (reach <= ARRIVAL_RADIUS || clearanceAhead(sheep, dx / reach, dz / reach, context.sheep.list) < 0.2) return false;
  const barriers = worldBarriers(context);
  const vertical = groundBarrierFilter(context.terrain, model.userData.footprint.height);
  return barrierPathAllows(barriers, position.x, position.z, dx, dz,
    model.userData.contactBody, Math.atan2(dx, dz), vertical);
}

function chooseGrazePoint(sheep, context, nearest) {
  const { rng } = sheep.behavior;
  const foodie = sheep.personality === 'foodie';
  const patch = context.tutorial?.grazingPatch;
  const minDistance = patch ? patch.radius * .4 : foodie ? 1 : 1.5;
  const maxDistance = patch?.radius ?? (foodie ? 2.5 : 4);
  const bounds = context.terrain?.bounds ?? FIELD_BOUNDS;
  const minX = bounds.minX + EDGE_MARGIN;
  const maxX = bounds.maxX - EDGE_MARGIN;
  const minZ = bounds.minZ + EDGE_MARGIN;
  const maxZ = bounds.maxZ - EDGE_MARGIN;
  const startX = patch?.x ?? clamp(sheep.position.x, minX, maxX);
  const startZ = patch?.z ?? clamp(sheep.position.z, minZ, maxZ);
  const target = new Vector3();
  if (foodie && !patch) {
    const nearbyFood = context.party?.food.find(([x, z]) =>
      Math.hypot(x - startX, z - startZ) <= 6);
    if (nearbyFood) {
      target.set(nearbyFood[0], 0, nearbyFood[1]);
      if (canWalkTo(sheep, context, target)) return target;
    }
  }
  let bareTarget = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const canRejoin = attempt === 0 && nearest?.distanceSq > (sheep.sizeClass === 'lamb' ? 3.5 : 4.5) ** 2;
    const direction = canRejoin
      ? Math.atan2(nearest.other.position.z - startZ, nearest.other.position.x - startX)
      : rng.range(0, 2 * Math.PI);
    const distance = rng.range(minDistance, maxDistance);
    target.set(
      startX + Math.cos(direction) * distance,
      0,
      startZ + Math.sin(direction) * distance
    );
    if (target.x < minX || target.x > maxX || target.z < minZ || target.z > maxZ) continue;
    if (!canWalkTo(sheep, context, target)) continue;
    if (!context.terrain?.cover?.isCovered(target.x, target.z)) return target;
    bareTarget ??= target.clone();
  }
  return bareTarget;
}

function tryFollow(sheep, context, neighbors, dt) {
  const { behavior, position } = sheep;
  if (sheep.state !== 'graze') return;
  if (!behavior.follow) {
    const starters = neighbors.filter(({ other, distanceSq }) =>
      distanceSq <= NEARBY_FLOCK_DISTANCE_SQ && other.state === 'roam' && other.startedWalking);
    const lamb = sheep.sizeClass === 'lamb';
    const leader = lamb ? companion(sheep, starters) :
      starters.find(({ other }) => other.personality === 'leader') ?? starters[0];
    if (leader) behavior.follow = { id: leader.other.id, delay: behavior.rng.range(0.22, 0.44) * (lamb ? .65 : 1) };
    return;
  }
  behavior.follow.delay -= dt;
  if (behavior.follow.delay > 0) return;
  const leader = neighbors.find(({ other, distanceSq }) =>
    other.id === behavior.follow.id && distanceSq <= NEARBY_FLOCK_DISTANCE_SQ &&
    other.state === 'roam' && other.velocity.lengthSq() > 0.01);
  behavior.follow = null;
  if (!leader) return;
  const target = leader.other.velocity.clone().setLength(2.4).add(position);
  const bounds = context.terrain?.bounds ?? FIELD_BOUNDS;
  if (target.x < bounds.minX + EDGE_MARGIN || target.x > bounds.maxX - EDGE_MARGIN ||
      target.z < bounds.minZ + EDGE_MARGIN || target.z > bounds.maxZ - EDGE_MARGIN ||
      !canWalkTo(sheep, context, target)) return;
  startRoaming(sheep);
  behavior.target = target;
}

function updateNaturalActivity(sheep, context, neighbors, dt) {
  const { behavior, position, velocity } = sheep;
  tryFollow(sheep, context, neighbors, dt);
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
  if (sheep.state !== 'roam') {
    velocity.set(0, 0, 0);
    return;
  }

  if (!behavior.target && behavior.timeLeft <= 0) {
    behavior.target = chooseGrazePoint(sheep, context, companion(sheep, neighbors));
    if (behavior.target) {
      behavior.timeLeft = behavior.rng.range(0.3, 0.45);
    } else {
      behavior.timeLeft = behavior.rng.range(0.5, 1);
    }
  }
  if (!behavior.target || behavior.timeLeft > 0) {
    velocity.set(0, 0, 0);
    return;
  }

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
  const arrivalSpeed = clamp((distance - ARRIVAL_RADIUS) / 0.5, 0.1, WALK_SPEED);
  const preferredSpeed = Math.min(arrivalSpeed, Math.max(0, clearance - 0.08) / WALK_BRAKE_TIME);
  const speedChange = clamp(preferredSpeed - speed, -WALK_DECELERATION * dt, WALK_ACCELERATION * dt);
  const nextSpeed = Math.min(distance / dt, speed + speedChange);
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
  if (sheep.behavior.lookBack > 0) {
    sheep.behavior.lookBack -= dt;
    return;
  }
  startRoaming(sheep, sheep.behavior.rng.range(0.3, 0.6));
}

function updateTimidAlert(sheep, dog, distToDog, dt) {
  const { alert } = sheep.behavior;
  const canAlert = distToDog <= ALERT_RELEASE_DIST &&
    sheep.state !== 'yield' && sheep.state !== 'flee' && sheep.state !== 'recover';
  // Compare both dog positions against the sheep's current position. Its own grazing walk cannot trigger alert.
  if (canAlert && dog === alert.dog) {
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
  alert.dog = dog;
  if (dog) alert.dogPosition.copy(dog.position);
  if (sheep.state === 'alert' && alert.hold === 0) {
    sheep.state = alert.resumeState;
    alert.advance = 0;
  }
}

function beginFlee(sheep, context) {
  sheep.state = 'flee';
  sheep.fleeTimer = sheep.behavior.bark.flight;
  sheep.behavior.startle = sheep.behavior.barkPush = 0;
  sheep.behavior.stress = 1;
  if (sheep.behavior.barkDelay <= 0) triggerBarkJump(sheep);
  context.events.emit('sheep:startled', { id: sheep.id, dogId: sheep.behavior.bark.dogId });
}

export function initSheepBarkListener(context) {
  context.events.on('dog:bark', ({ pos, ridingSheepId, dogId, stage }) => {
    if (!context.sheep.active) return;
    const { range } = barkProfile(stage);
    for (const sheep of context.sheep.list) {
      // A fresh beat can reach new sheep without restarting an existing jump.
      if (sheep.state === 'penned' || sheep.state === 'flee' || sheep.behavior.barkDelay > 0) continue;
      const distance = sheep.position.distanceTo(pos);
      if (distance > range) continue;
      const behavior = sheep.behavior;
      const fromBack = ridingSheepId === sheep.id;
      behavior.bark = { position: pos.clone(), fromBack, dogId, age: 0, flight: 1.5 };
      context.events.emit('sheep:heard-bark', { id: sheep.id, dogId, stage });
      // Beyond the normal avoidance radius, let the sheep lift its head
      // and brace before springing away. The hit still registers immediately.
      if (!context.party && !fromBack && stage >= 2) {
        behavior.barkDelay = reactionTime(sheep) * clamp((distance - 8) / 6, 0, 1);
      }
      if (!context.party && !fromBack && stage === 2) behavior.bark.flight = .85;
      if (!context.party && !fromBack && stage < 2) {
        // Short cues guide the sheep. Repeated close calls can still spook it.
        behavior.bark.flight = .9;
        behavior.startle += (stage === 0 ? .32 : .5) + .24 * (1 - distance / range);
        const threshold = sheep.personality === 'timid' ? .72 : sheep.personality === 'foodie' ? 1.2 : 1;
        if (behavior.startle < threshold - .16 * behavior.stress) {
          behavior.barkPush = stage === 0 ? .26 : .46;
          continue;
        }
      }
      if (context.party) {
        behavior.startle += 0.8 * (1 - distance / range);
        const threshold = sheep.personality === 'timid' ? 0.65 : sheep.personality === 'foodie' ? 1.15 : 1;
        if (behavior.startle < threshold) {
          behavior.barkPush = 0.38;
          continue;
        }
        behavior.startle = 0;
        behavior.barkPush = 0;
        if (sheep.personality === 'timid') {
          behavior.barkDelay = 0.3;
          sheep.state = 'alert';
          continue;
        }
      }
      beginFlee(sheep, context);
    }
  });
}

function steerAroundProps(sheep, context, velocity, isolated) {
  // Leave room for a dog to make contact or jump onto a sheep before a
  // sheep pinned against the perimeter searches along the fence.
  const props = isolated && sheep.behavior.drivenTime > 1 ? worldBarriers(context) : context.props?.colliders;
  const { position, model, id } = sheep;
  const speed = Math.hypot(velocity.x, velocity.z);
  if (!props?.length || speed < 0.1) return;
  const heading = Math.atan2(velocity.x, velocity.z);
  const distance = Math.min(isolated ? 1.9 : 1.4, speed * 0.55);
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

// Track actual displacement after contact resolution. A running animation,
// contact jitter or a blocked pivot should not restart the timer.
function tryUnstick(sheep, context, desired, dt) {
  const { behavior, position, model } = sheep;
  const speed = desired.length();
  if (speed < .45 || behavior.bark?.fromBack) {
    behavior.obstruction = null;
    return false;
  }
  const mark = behavior.obstruction ??= {
    x: position.x, z: position.z, time: 0, retry: .4, heading: null
  };
  const moved = Math.hypot(position.x - mark.x, position.z - mark.z);
  if (moved > (mark.heading === null ? .15 : .85)) {
    mark.x = position.x;
    mark.z = position.z;
    mark.time = 0;
    mark.retry = .4;
    mark.heading = null;
  }
  mark.time += dt;
  if (mark.time >= mark.retry) {
    const barriers = worldBarriers(context);
    const { contactBody, footprint } = model.userData;
    const vertical = groundBarrierFilter(context.terrain, footprint.height);
    // Check space with the current torso orientation. A sheep pressed
    // against a post may be able to step sideways before it can turn.
    const heading = Math.atan2(desired.x, desired.z);
    const freeAhead = barrierPathAllows(barriers, position.x, position.z,
      Math.sin(heading) * .25, Math.cos(heading) * .25, contactBody, model.rotation.y, vertical);
    // Give pivots and flock contact time to settle. A clear straight
    // step can still fail when the shoulder cannot rotate past a rock.
    if (mark.heading === null && freeAhead && mark.time < .9) {
      mark.retry = .9;
      return false;
    }
    const side = (sheep.id % 2 ? -1 : 1) * (mark.time >= 1.5 ? -1 : 1);
    const angles = mark.time < .9 ? [.8, 1.25, Math.PI / 2] :
      mark.time < 1.5 ? [2.15, 2.65, Math.PI] : [1.25, Math.PI / 2, 2.15, .65, Math.PI];
    mark.heading = null;
    mark.retry = mark.time < .9 ? .9 : mark.time < 1.5 ? 1.5 : mark.time + .55;
    for (const offset of angles) {
      for (const sign of [side, -side]) {
        const yaw = heading + sign * offset;
        const x = Math.sin(yaw), z = Math.cos(yaw);
        if (!barrierPathAllows(barriers, position.x, position.z, x * .85, z * .85,
          contactBody, model.rotation.y, vertical)) continue;
        if (clearanceAhead(sheep, x, z, context.sheep.list) < .5) continue;
        mark.heading = yaw;
        break;
      }
      if (mark.heading !== null) break;
    }
  }
  if (mark.heading === null) return false;
  sheep.gateHeading = null;
  desired.set(Math.sin(mark.heading), 0, Math.cos(mark.heading)).multiplyScalar(Math.min(speed, 2.6));
  return true;
}

function steerDriven(sheep, desired, dt, queueTurn, closeYield) {
  const { velocity, behavior } = sheep;
  const currentSpeed = Math.hypot(velocity.x, velocity.z);
  const desiredSpeed = Math.hypot(desired.x, desired.z);
  const standing = currentSpeed < 0.05;
  // A collision can clip the motion sideways without changing the direction the sheep is trying to go.
  const currentHeading = closeYield && standing ? sheep.model.rotation.y :
    behavior.drivenHeading ?? Math.atan2(velocity.x, velocity.z);
  const targetHeading = desiredSpeed > 0.001 ? Math.atan2(desired.x, desired.z) : currentHeading;
  const turn = Math.atan2(Math.sin(targetHeading - currentHeading), Math.cos(targetHeading - currentHeading));
  const turnStep = (closeYield ? YIELD_TURN_RATE : DRIVEN_TURN_RATE) * dt * sheep.build.agility;
  const heading = queueTurn || (standing && !closeYield) ? targetHeading :
    currentHeading + clamp(turn, -turnStep, turnStep);
  behavior.drivenHeading = heading;
  if (closeYield && standing && Math.abs(turn) > Math.PI / 3) {
    sheep.pivotHeading = heading;
    velocity.set(0, 0, 0);
    return;
  }

  const facing = Math.cos(heading - sheep.model.rotation.y);
  const starting = currentSpeed < 1 && !queueTurn && !closeYield;
  // Turn the shoulders before accelerating. Leave a small initial weight
  // transfer so a rail blocking the turn cannot pin a stationary animal.
  const turnFactor = closeYield ? Math.max(0, Math.cos(turn)) :
    starting ? clamp(.08 + (facing + .3) * 1.25, .08, 1) : 1;
  const targetSpeed = desiredSpeed * turnFactor;
  const braking = !queueTurn && !closeYield && currentSpeed > 1 && Math.abs(turn) > .9;
  const startFactor = sheep.barkJump > 0 ? Math.max(.70, turnFactor) : turnFactor;
  const step = DRIVEN_ACCELERATION * dt * sheep.build.agility * (starting ? startFactor : 1);
  const speed = currentSpeed + clamp((braking ? targetSpeed * .48 : targetSpeed) - currentSpeed, -step, step);
  if (starting && desiredSpeed > .1 && facing < .4) {
    const yaw = sheep.model.rotation.y;
    const delta = Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw));
    sheep.pivotHeading = yaw + clamp(delta, -turnStep, turnStep);
  }
  velocity.set(Math.sin(heading) * speed, 0, Math.cos(heading) * speed);
}

function steerWithFlock(sheep, neighbors, desired, speed) {
  const offset = new Vector3();
  const alignment = new Vector3();
  const separation = new Vector3();
  const heading = Math.atan2(desired.x, desired.z);
  let weightSum = 0;
  for (const { other, distanceSq } of neighbors) {
    if (distanceSq > 10 ** 2) break;
    if (other.team !== sheep.team) continue;
    const dx = other.position.x - sheep.position.x;
    const dz = other.position.z - sheep.position.z;
    const adult = sheep.sizeClass === 'lamb' && other.sizeClass !== 'lamb';
    const weight = (other.personality === 'leader' ? 2 : 1) * (adult ? 2 : 1);
    offset.x += dx * weight;
    offset.z += dz * weight;
    alignment.addScaledVector(other.velocity, weight);
    weightSum += weight;
    const distance = Math.sqrt(distanceSq);
    const spacing = sheepSpacing(sheep, other, heading, dx, dz);
    if (distance > 0 && distance < spacing) {
      const push = 1.8 * (spacing - distance) / distance;
      separation.x -= dx * push;
      separation.z -= dz * push;
    }
  }
  if (!weightSum) return;
  offset.divideScalar(weightSum);
  // Close gaps sideways under pressure, without pulling a front sheep
  // backward into the dog. Separation always protects the last body width.
  const stress = sheep.behavior.stress;
  const side = offset.x * Math.cos(heading) - offset.z * Math.sin(heading);
  const gather = (.26 + stress * .54) * (sheep.sizeClass === 'lamb' ? 1.22 : 1);
  offset.multiplyScalar(.05 + stress * .06);
  offset.x += Math.cos(heading) * side * gather;
  offset.z -= Math.sin(heading) * side * gather;
  offset.clampLength(0, speed * (.32 + .23 * stress));
  desired.add(offset).add(separation.clampLength(0, speed * 0.3))
    .addScaledVector(alignment, 0.08 / weightSum).clampLength(0, speed);
}

export function updateSheepAI(sheep, context, dt, neighbors, gatePressure, waitAtGate) {
  if (dt <= 0) return;
  const { position, velocity, behavior } = sheep;
  const barkEnding = behavior.barkPush > 0 && behavior.barkPush <= dt;
  behavior.startle = Math.max(0, behavior.startle - dt * (context.party ? .15 : .42));
  behavior.barkPush = Math.max(0, behavior.barkPush - dt);
  // A timid party sheep freezes in place while its original cue ages.
  // In classic play the flight clock starts with the delayed spring.
  if (behavior.bark && (context.party || behavior.barkDelay <= dt)) behavior.bark.age += dt;
  if (behavior.barkDelay > 0) {
    behavior.barkDelay = Math.max(0, behavior.barkDelay - dt);
    if (behavior.barkDelay > 0) {
      behavior.vigilance = 1;
      behavior.signal = 0;
      behavior.response = null;
      velocity.setLength(context.party ? 0 : Math.max(0, velocity.length() - 18 * dt));
      position.addScaledVector(velocity, dt);
      return;
    }
    if (sheep.state === 'flee') triggerBarkJump(sheep);
    else beginFlee(sheep, context);
  }
  const sense = senseDogs(sheep, context);
  const { away: desired, dog, distance: distToDog, radius: yieldDistance } = sense;
  // When the dog holds just outside the pressure radius, look back briefly
  // before resuming activity instead of standing in the exit margin forever.
  behavior.standOff = sheep.state === 'yield' && !gatePressure && distToDog > yieldDistance
    ? behavior.standOff + dt : 0;
  if (sheep.state === 'flee') {
    sheep.fleeTimer -= dt;
    if (sheep.fleeTimer <= 0) {
      sheep.state = 'recover';
      behavior.bark = null;
    }
  } else if (sheep.state === 'yield' && behavior.barkPush === 0 &&
    (distToDog > yieldDistance + (barkEnding ? 0 : 2) || behavior.standOff > .55)) {
    sheep.state = 'recover';
  }
  if (barkEnding) behavior.bark = null;
  let nearDog = distToDog <= yieldDistance;
  if (context.party && sheep.personality === 'foodie' && sheep.state === 'graze' && distToDog > 2 && !behavior.barkPush) {
    behavior.mealAlert = nearDog ? behavior.mealAlert + dt : 0;
    nearDog &&= behavior.mealAlert >= 0.5;
  } else behavior.mealAlert = 0;
  if (sheep.state !== 'flee' && (nearDog || gatePressure || behavior.barkPush > 0)) sheep.state = 'yield';
  const pen = context.pen?.forSheep?.(sheep) ?? context.pen;
  const atGate = pen?.inGateTraffic?.(position);
  const response = updateResponse(sheep, neighbors, context, sense, atGate || gatePressure, dt);
  if (response) sheep.state = 'yield';
  if (behavior.alert) updateTimidAlert(sheep, dog, distToDog, dt);
  if (sheep.state !== 'graze') behavior.follow = null;
  if (sheep.state !== 'yield' && sheep.state !== 'flee') {
    behavior.drivenHeading = null;
    behavior.obstruction = null;
    behavior.drivenTime = behavior.bend = 0;
  }
  const watching = context.tutorial?.watching &&
    (sheep.state === 'graze' || sheep.state === 'roam' || sheep.state === 'settle');
  if (watching) behavior.vigilance = 1;
  const focus = behavior.response?.delay > 0 ? behavior.response.focus : dog?.position;
  if (focus && !response && (watching || behavior.standOff > 0 || sheep.state === 'alert' || sheep.state === 'recover' ||
      (behavior.vigilance > .1 && sheep.state === 'graze'))) {
    const angle = Math.atan2(focus.x - position.x, focus.z - position.z) - sheep.model.rotation.y;
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    // Keep looking over the same shoulder while the dog crosses directly behind.
    if (Math.abs(turn) < Math.PI - .2 || behavior.glance === 0) behavior.glance = clamp(turn, -.72, .72);
    if (watching) {
      // Turn the shoulders only as far as the neck can't reach.
      const step = YIELD_TURN_RATE * dt;
      sheep.pivotHeading = sheep.model.rotation.y + clamp(turn - behavior.glance, -step, step);
    }
  } else behavior.glance = 0;

  if (sheep.state === 'yield' || sheep.state === 'flee') {
    behavior.drivenTime += dt;
    behavior.lookBack = .24;
    const isolated = (neighbors[0]?.distanceSq ?? Infinity) > NEARBY_FLOCK_DISTANCE_SQ;
    const speed = response ? Math.min(WALK_SPEED, 1 + response.strength * 4) :
      sheep.state === 'flee' ? FLEE_SPEED : YIELD_SPEED;
    const reactingToBark = sheep.state === 'flee' || behavior.barkPush > 0;
    if (response) {
      desired.copy(response.heading).multiplyScalar(speed);
    } else if (reactingToBark) {
      if (behavior.bark) (context.roundStats ?? context.party)?.pressure(sheep.id, behavior.bark.dogId);
      steerFromBark(sheep, sense, speed);
    } else if (gatePressure && distToDog > yieldDistance) {
      const [x, z] = pen.forward;
      desired.set(x * speed, 0, z * speed);
    } else {
      const watch = isolated && !gatePressure && !behavior.alert && behavior.drivenTime < .12 &&
        distToDog > yieldDistance - 1.6 && sense.approach < 3 && velocity.lengthSq() < .01;
      const pace = gatePressure || behavior.alert ? 1 : isolated ? yieldPace(sense)
        : clamp((yieldDistance - distToDog + .5) / 4.5, .15, 1);
      desired.multiplyScalar(watch ? 0 : speed * pace);
    }
    const gateTraffic = gatePressure || (pen?.inGateApproach?.(position) &&
      desired.x * pen.forward[0] + desired.z * pen.forward[1] > 0.3);
    const hasTurnRoom = (neighbors[0]?.distanceSq ?? Infinity) > YIELD_TURN_CLEARANCE_SQ;
    const closeYield = !reactingToBark && !gateTraffic && !atGate && distToDog <= CLOSE_DOG_DISTANCE && hasTurnRoom;
    if (waitAtGate) {
      behavior.obstruction = null;
      const [x, z] = pen.forward;
      const [sideOffset] = pen.layout.toLocal(position.x, position.z);
      const side = Math.sign(sideOffset) * 0.35;
      desired.set(-x * 0.85 + z * side, 0, -z * 0.85 - x * side);
      sheep.gateHeading = pen.layout.yaw;
    } else {
      if (!gateTraffic && desired.lengthSq() > 0 && !behavior.bark?.fromBack) {
        if (!isolated) steerWithFlock(sheep, neighbors, desired, speed);
        else if (!response && !atGate && !closeYield) steerStraggler(sheep, neighbors, desired, sense, dt);
      }
      sheep.gateHeading = pen?.guideDriven?.(position, desired, sheep.model.userData.contactBody);
      steerAroundProps(sheep, context, desired, isolated && !gateTraffic && !atGate && dog?.onGround !== false);
    }
    const escaping = !waitAtGate && dog?.onGround !== false && tryUnstick(sheep, context, desired, dt);
    steerDriven(sheep, desired, dt, escaping || waitAtGate || (gateTraffic && atGate), closeYield && !escaping);
  } else if (sheep.state === 'recover') {
    recoverFromDog(sheep, context, dt);
  } else if (watching || sheep.state === 'alert' ||
      (behavior.vigilance > .1 && sheep.state === 'graze' && !behavior.follow)) {
    velocity.set(0, 0, 0);
  } else {
    if (context.party?.phase === 2 && sheep.personality === 'mischievous' && sheep.state === 'graze') {
      behavior.mischief -= dt;
      if (behavior.mischief <= 0) {
        startRoaming(sheep);
        triggerBarkJump(sheep);
        behavior.mischief = behavior.rng.range(8, 15);
      }
    }
    updateNaturalActivity(sheep, context, neighbors, dt);
  }

  position.x += velocity.x * dt;
  position.z += velocity.z * dt;
}
