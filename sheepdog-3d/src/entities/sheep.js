import * as THREE from 'three';
import { createSheepModel, generateBodyWidth, generateVariant } from './sheep-model.js';
import { createSheepBehavior, updateSheepAI } from './sheep-ai.js';
import { initializeSheepAnimation, resetSheepAnimation, updateSheepAnimation } from './sheep-animation.js';
import { createRandom } from '../core/random.js';
import { normalizeSheepPersonality } from './sheep-personalities.js';
import { worldBarriers } from '../world/barrier-contact.js';
import { limitSheepTurn, limitInsideSheepStep } from './animal-contact.js';
import { resolveFlockContact } from './sheep-contact.js';
import { registerMaterial } from '../weather/weather.js';
import { getDogs } from './dogs.js';

const DEFAULT_SPAWN = [
  { pos: [10, 10], personality: 'normal' },
  { pos: [12, 10], personality: 'normal' },
  { pos: [14, 10], personality: 'normal' },
  { pos: [10, 15], personality: 'normal' },
  { pos: [12, 15], personality: 'normal' },
  { pos: [14, 15], personality: 'normal' },
  { pos: [20, 10], personality: 'normal' },
  { pos: [22, 10], personality: 'normal' },
  { pos: [20, 15], personality: 'normal' },
  { pos: [22, 15], personality: 'normal' },
  { pos: [30, 10], personality: 'normal' },
  { pos: [30, 15], personality: 'normal' }
];

export function createSheepManager(context, spawnList) {
  const { scene } = context;
  const list = [];
  const mouthPosition = new THREE.Vector3();
  let nextParkingSlot = 0;

  function spawn(pos, personality) {
    personality = normalizeSheepPersonality(personality);
    const rng     = context.rng.fork();
    const variant = generateVariant(rng);
    // 先保留旧的行为和动画分流，再抽取新增的体型变化。
    const behaviorRng = rng.fork();
    const animationRng = rng.fork();
    const model = createSheepModel({ ...variant, bodyWidth: generateBodyWidth(rng.fork()) });

    const initY = context.terrain
      ? context.terrain.getHeightAt(pos[0], pos[1])
      : 0;
    model.position.set(pos[0], initY, pos[1]);
    scene.add(model);
    
    if (model.userData.materials) {
      for (const mat of model.userData.materials) {
        registerMaterial(mat);
      }
    }

    const sheep = {
      id:           list.length,
      model,
      position:     model.position,
      velocity:     new THREE.Vector3(),
      plannedStep:  new THREE.Vector3(),
      contactStep:  new THREE.Vector3(),
      contactVelocity: new THREE.Vector3(),
      state:        'graze',
      behavior:     createSheepBehavior(behaviorRng, personality),
      behaviorSeed: behaviorRng.seed,
      animationSeed: animationRng.seed,
      personality,
      fleeTimer:    0,
      prevPosition: model.position.clone()
    };
    initializeSheepAnimation(sheep, animationRng, context.terrain);
    list.push(sheep);
    return sheep;
  }

  for (const { pos, personality } of (spawnList || DEFAULT_SPAWN)) spawn(pos, personality);

  function checkPen(sheep) {
    if (!context.pen?.hasCrossed(sheep.position, sheep.prevPosition)) return;
    sheep.state = 'penned';
    sheep.velocity.set(0, 0, 0);
    sheep.contactVelocity.set(0, 0, 0);
    sheep.penRoute = context.pen.routeInside?.(sheep.position, nextParkingSlot++);
    context.events.emit('sheep:penned', { id: sheep.id });
  }

  function movePennedSheep(sheep, dt) {
    const route = sheep.penRoute;
    if (!route?.length) return;
    // 越过入口缓冲深度后直接去各自的空位，避免两只羊在同一条中间线上互相找路。
    if (route.length > 1 && context.pen.layout.toLocal(sheep.position.x, sheep.position.z)[1] >= 2.2) {
      route.shift();
    }
    const [x, z] = route[0];
    const dx = x - sheep.position.x;
    const dz = z - sheep.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.14) {
      route.shift();
      sheep.velocity.set(0, 0, 0);
      return;
    }
    const step = Math.min(2.15 * dt, distance) / distance;
    let moveX = dx * step;
    let moveZ = dz * step;
    let room = limitInsideSheepStep(context, sheep, moveX, moveZ);
    if (room < 0.25) {
      // Choose a way around a parked neighbour. The flock solver decides how far
      // both sheep can actually move once their intended steps are available.
      for (const angle of [0.55, -0.55, 0.95, -0.95, Math.PI / 2, -Math.PI / 2]) {
        const nx = (dx * Math.cos(angle) - dz * Math.sin(angle)) * step;
        const nz = (dx * Math.sin(angle) + dz * Math.cos(angle)) * step;
        const free = limitInsideSheepStep(context, sheep, nx, nz);
        if (free <= room) continue;
        room = free;
        moveX = nx;
        moveZ = nz;
        if (room >= 0.75) break;
      }
    }
    sheep.motionHeading = Math.atan2(moveX, moveZ);
    sheep.position.x += moveX;
    sheep.position.z += moveZ;
  }

  function captureSpawn() {
    for (const sheep of list) sheep.spawnPosition = sheep.position.clone();
  }

  function reset() {
    nextParkingSlot = 0;
    for (const sheep of list) {
      sheep.position.copy(sheep.spawnPosition);
      sheep.prevPosition.copy(sheep.spawnPosition);
      sheep.velocity.set(0, 0, 0);
      sheep.plannedStep.set(0, 0, 0);
      sheep.contactStep.set(0, 0, 0);
      sheep.contactVelocity.set(0, 0, 0);
      sheep.touchingSheep = false;
      delete sheep.contactSide;
      sheep.state = 'graze';
      sheep.fleeTimer = 0;
      delete sheep.penRoute;
      sheep.behavior = createSheepBehavior(createRandom(sheep.behaviorSeed), sheep.personality);
      resetSheepAnimation(sheep);
      initializeSheepAnimation(sheep, createRandom(sheep.animationSeed), context.terrain);
    }
  }

  return {
    list,
    spawn,
    captureSpawn,
    reset,
    moveContact(sheep, x, z) {
      sheep.prevPosition.copy(sheep.position);
      sheep.position.set(x, context.terrain?.getHeightAt(x, z) ?? sheep.position.y, z);
      checkPen(sheep);
    },
    get active() {
      return (context.flow?.state ?? 'playing') === 'playing';
    },

    update(dt) {
      if (!(dt > 0)) return;
      const { terrain } = context;
      const dogs = getDogs(context);
      const barriers = worldBarriers(context);
      const grazing = terrain?.grazing;
      const ordered = list.slice().sort((a, b) => a.id - b.id);
      const steps = Math.ceil(dt * 60);
      const stepTime = dt / steps;
      for (let n = 0; n < steps; n++) {
        const playing = this.active;
        const pressure = playing ? context.pen?.gatePressure?.(ordered, dogs) : null;
        for (const sheep of ordered) {
          sheep.prevPosition.copy(sheep.position);
          sheep.motionHeading = null;
          sheep.gateHeading = null;
          if (sheep.state === 'penned') {
            sheep.contactStep.set(0, 0, 0);
            movePennedSheep(sheep, stepTime);
          } else if (playing) {
            // Recovery and roaming carry over only the sheep's own speed.
            if (sheep.state === 'graze' || sheep.state === 'settle' ||
                (sheep.state === 'roam' && !sheep.behavior.target)) sheep.velocity.set(0, 0, 0);
            else sheep.velocity.sub(sheep.contactVelocity);
            updateSheepAI(sheep, context, stepTime, pressure?.pressed.has(sheep), pressure?.waiting.has(sheep));
            if (Math.hypot(sheep.velocity.x, sheep.velocity.z) > 0.1) {
              sheep.motionHeading = Math.atan2(sheep.velocity.x, sheep.velocity.z);
            }
          } else {
            sheep.contactStep.set(0, 0, 0);
          }
          sheep.plannedStep.subVectors(sheep.position, sheep.prevPosition);
          sheep.position.copy(sheep.prevPosition);
        }

        resolveFlockContact(context, ordered, barriers, stepTime, pressure?.waiting);
        for (const sheep of ordered) {
          sheep.position.add(sheep.plannedStep);
          sheep.position.y = terrain?.getHeightAt(sheep.position.x, sheep.position.z) ?? sheep.prevPosition.y;
        }
        for (const sheep of ordered) {
          if (!playing && sheep.state !== 'penned') continue;
          sheep.velocity.copy(sheep.plannedStep).multiplyScalar(1 / stepTime);
          if (sheep.state === 'roam' && sheep.motionHeading !== null &&
              sheep.velocity.distanceToSquared(sheep.contactVelocity) < 0.0009) {
            sheep.behavior.target = null;
            sheep.behavior.timeLeft = sheep.behavior.rng.range(0.4, 0.9);
          }
          if (sheep.state !== 'penned') checkPen(sheep);
          const limitTurn = sheep.touchingSheep
            ? (oldYaw, nextYaw) => limitSheepTurn(context, sheep, oldYaw, nextYaw)
            : null;
          const bite = updateSheepAnimation(sheep, terrain, stepTime, barriers, limitTurn);
          if (bite && grazing && playing) {
            sheep.model.userData.mouth.getWorldPosition(mouthPosition);
            grazing.bite(mouthPosition.x, mouthPosition.z);
          }
        }
      }
      grazing?.flush();
      for (const dog of dogs) dog.syncRide?.();
    }
  };
}
