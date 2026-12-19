import { Vector3 } from 'three';
import { clamp } from '../core/math.js';
import { getDogs } from './dogs.js';
import { sheepYieldDistance } from './sheep-personalities.js';

// Steering changes with build. All sheep still share the same speed limits.
const builds = {
  large:  { agility: .84, rejoin: 15 },
  medium: { agility: 1,   rejoin: 15 },
  small:  { agility: 1.1, rejoin: 15 },
  lamb:   { agility: 1.16, rejoin: 22 }
};

export function sheepBuild(sizeClass) {
  return builds[sizeClass] ?? builds.medium;
}

export function companion(sheep, neighbors) {
  let nearest;
  for (const entry of neighbors) {
    if (entry.distanceSq > sheep.build.rejoin ** 2) break;
    if (entry.other.team !== sheep.team) continue;
    nearest ??= entry;
    if (sheep.sizeClass !== 'lamb' || entry.other.sizeClass !== 'lamb') return entry;
  }
  return nearest;
}

export function senseDogs(sheep, context) {
  const radius = sheepYieldDistance(sheep.personality);
  const away = new Vector3();
  let dog, distance = Infinity, pressure = 0, approach = 0;
  for (const candidate of getDogs(context)) {
    if (candidate.ridingSheep === sheep) continue;
    const range = sheep.position.distanceTo(candidate.position);
    const dx = sheep.position.x - candidate.position.x;
    const dz = sheep.position.z - candidate.position.z;
    const planar = Math.hypot(dx, dz);
    if (range < distance) {
      dog = candidate;
      distance = range;
      const v = dog.velocity;
      approach = v && planar ? (v.x * dx + v.z * dz) / planar : 0;
    }
    if (range >= radius) continue;
    const weight = (1 - range / radius) ** 2;
    (context.roundStats ?? context.party)?.pressure(sheep.id, candidate.id);
    pressure = Math.max(pressure, weight);
    if (planar > 0) {
      away.x += dx / planar * weight;
      away.z += dz / planar * weight;
    }
  }
  // Near-equal opposing pressures must not make a sheep oscillate.
  if (away.length() <= pressure * .2) away.set(0, 0, 0);
  else away.normalize();
  return { away, dog, distance, pressure, approach, radius };
}

export function yieldPace(sense) {
  // Speed depends on both distance and whether the dog is closing in or receding.
  const proximity = clamp((sense.radius - sense.distance + .5) / 4.5, 0, 1);
  const closing = clamp(sense.approach / 9, -1, 1);
  return clamp(proximity + closing * .46 * (1 - proximity * .7), .12, 1);
}

// First react to the sound, then steer away from the dogs as they move.
// A remote sound can still initiate flight beyond the normal pressure radius.
export function steerFromBark(sheep, sense, speed) {
  const { behavior, position, model } = sheep;
  const bark = behavior.bark;
  const desired = sense.away;
  if (bark?.fromBack) {
    const yaw = model.rotation.y;
    return desired.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
  }
  if (!bark) {
    if (sense.dog) desired.subVectors(position, sense.dog.position).setY(0);
    return desired.setLength(speed);
  }
  const { x, z } = bark.position;
  const initial = new Vector3(position.x - x, 0, position.z - z).normalize();
  const response = behavior.barkPush > 0 ? .18 : .48;
  const live = clamp((bark.age - response * .25) / (response * .75), 0, 1);
  // A dog on the other side must not turn a short cue back at the caller.
  if (desired.lengthSq() > 0 && (behavior.barkPush === 0 || desired.dot(initial) > 0)) {
    initial.lerp(desired, live);
  }
  return desired.copy(initial).setLength(speed);
}

// A small, continuous deviation while passing a dog. Prefer a reachable
// companion's side, but never reverse course through the dog to get there.
export function steerStraggler(sheep, neighbors, desired, sense, dt) {
  const { behavior, position, build } = sheep;
  const neighbor = companion(sheep, neighbors);
  const x = desired.x, z = desired.z;
  const speed = Math.hypot(x, z);
  const side = (sheep.behaviorSeed & 1) ? 1 : -1;
  const surge = clamp(sense.approach / 9, 0, 1);
  const phase = clamp((behavior.drivenTime - .25) / 2.2, 0, 1);
  // If the dog is rapidly overtaking the sheep there is no time for a
  // wide detour. A direct chase stays catchable, a flank still turns it.
  const room = clamp((sense.distance - 2 - Math.max(0, sense.approach - speed) * 1.2) / 1.8, 0, 1);
  let bend = side * (.055 + .035 * surge) * Math.sin(phase * Math.PI) * room;
  if (neighbor) {
    const dx = neighbor.other.position.x - position.x;
    const dz = neighbor.other.position.z - position.z;
    const length = speed * Math.sqrt(neighbor.distanceSq);
    const lateral = (dx * z - dz * x) / length;
    const forward = (dx * x + dz * z) / length;
    // A blocked route back to the flock calls for a wider detour.
    bend = forward < -.72 ? side * .36 : lateral * (sheep.sizeClass === 'lamb' ? .64 : .38);
  }
  behavior.bend += (bend * build.agility - behavior.bend) * (1 - Math.exp(-4 * dt));
  desired.set(x + z * behavior.bend, 0, z - x * behavior.bend).setLength(speed);
}
