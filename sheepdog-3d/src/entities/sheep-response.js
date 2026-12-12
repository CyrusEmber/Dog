import { Vector3 } from 'three';
import { clamp } from '../core/math.js';
import { barrierPathAllows, groundBarrierFilter, worldBarriers } from '../world/barrier-contact.js';

const NOTICE_DISTANCE = 7;
const MIN_SIGNAL = .18;

// Stable individual latency instead of another random draw every time the
// dog barks. A recent fright shortens the next reaction.
export function reactionTime(sheep) {
  const baseline = .13 + (sheep.behaviorSeed % 13) * .01;
  return baseline * (1 - .5 * sheep.behavior.stress) / sheep.build.agility;
}

// Work exclusively from last step's snapshot. A relay is weaker than its
// strongest source, so a pair cannot keep each other moving indefinitely.
function movingNeighbor(sheep, neighbors, context) {
  let source, strength = MIN_SIGNAL;
  for (const { other, distanceSq } of neighbors) {
    if (distanceSq > NOTICE_DISTANCE ** 2) break;
    if (other.team !== sheep.team || !other.signal || other.velocity.lengthSq() < .36) continue;
    const weight = other.signal * (.82 - Math.sqrt(distanceSq) * .075);
    if (weight <= strength) continue;
    const { position, model } = sheep;
    const barriers = worldBarriers(context);
    const dx = other.position.x - position.x, dz = other.position.z - position.z;
    if (barriers?.length && !barrierPathAllows(barriers, position.x, position.z, dx, dz,
      model.userData.contactBody, Math.atan2(dx, dz),
      groundBarrierFilter(context.terrain, model.userData.footprint.height))) continue;
    source = other;
    strength = weight;
  }
  return source && { source, strength };
}

export function updateResponse(sheep, neighbors, context, sense, gate, dt) {
  const b = sheep.behavior;
  const fleeing = sheep.state === 'flee';
  const driven = fleeing || b.barkPush > 0 || sense.pressure > 0;
  const together = neighbors.some(n => n.distanceSq < 4 ** 2 && n.other.team === sheep.team);
  // A brief approach outside the flight zone lifts the head. After a scare
  // the sheep notices a returning dog sooner, but a stationary dog lets it relax.
  const warning = sense.approach > .25 && sense.distance < sense.radius + 1.8 + b.stress * 2;
  const target = fleeing ? 1 : Math.max(sense.pressure, b.barkPush > 0 ? .45 : 0);
  b.stress = Math.max(target, b.stress - dt * (together ? .4 : .24));
  b.signal = 0;
  if (driven || gate) {
    b.response = null;
    if ((sense.pressure > 0 || b.bark) && !gate && !b.bark?.fromBack) {
      b.signal = fleeing ? 1 : b.barkPush > 0 ? .85 : clamp(.58 + b.stress, .58, .95);
    }
  } else {
    const cue = movingNeighbor(sheep, neighbors, context);
    if (cue) {
      const { source, strength } = cue;
      b.response ??= { delay: reactionTime(sheep), heading: new Vector3() };
      const r = b.response;
      r.focus = source.position;
      r.strength = strength;
      r.delay = Math.max(0, r.delay - dt);
      const speed = source.velocity.length();
      const blend = r.heading.lengthSq() ? 1 - Math.exp(-7 * dt) : 1;
      r.heading.multiplyScalar(1 - blend).addScaledVector(source.velocity, blend / speed);
      b.stress = Math.max(b.stress, strength * .65);
    } else if (b.response) {
      b.response.strength -= dt * 1.55;
      if (b.response.strength < MIN_SIGNAL || b.response.delay > 0) b.response = null;
    }
    if (b.response?.delay <= 0) b.signal = b.response.strength;
  }
  b.vigilance = driven || warning || b.response ? 1 : Math.max(0, b.vigilance - dt * 2.3);
  return b.response?.delay <= 0 ? b.response : null;
}
