import * as THREE from 'three';
import { createSheepModel, generateBodyWidth, generateVariant } from './sheep-model.js';
import { createSheepBehavior, updateSheepAI } from './sheep-ai.js';
import { initializeSheepAnimation, resetSheepAnimation, updateSheepAnimation } from './sheep-animation.js';
import { createRandom } from '../core/random.js';
import { normalizeSheepPersonality } from './sheep-personalities.js';
import { worldBarriers } from '../world/barrier-contact.js';
import { keepSheepClearOfBarrier, keepSheepClearOfDog, limitSheepTurn, limitInsideSheepStep } from './animal-contact.js';
import { registerMaterial } from '../weather/weather.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { getDogs } from './dogs.js';
import { nearestSheep, snapshotFlock } from './sheep-flock.js';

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

export function createSheepManager(context, spawnList, spawnRandom = []) {
  const { scene } = context;
  const list = [];
  const mouthPosition = new THREE.Vector3();
  const neighbors = [];
  const parkingSlots = new Map();
  const teamMarkers = new Map();

  function spawn(pos, personality, team) {
    personality = normalizeSheepPersonality(personality);
    const rng     = spawnRandom[list.length] ?? context.rng.fork();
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
    if (team) {
      if (!teamMarkers.has(team)) {
        const material = createWeatherMaterial('fabric', { baseColor: team === 'red' ? 0xe83527 : 0x297dff });
        registerMaterial(material);
        teamMarkers.set(team, material);
      }
      const marker = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.065, 8, 16), teamMarkers.get(team));
      marker.rotation.x = Math.PI / 2;
      marker.position.y = model.userData.footprint.height + 0.1;
      model.add(marker);
    }
    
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
      state:        'graze',
      behavior:     createSheepBehavior(behaviorRng, personality),
      behaviorSeed: behaviorRng.seed,
      animationSeed: animationRng.seed,
      personality,
      team,
      fleeTimer:    0,
      startedWalking: false,
      prevPosition: model.position.clone()
    };
    initializeSheepAnimation(sheep, animationRng, context.terrain);
    list.push(sheep);
    return sheep;
  }

  for (const { pos, personality, team } of (spawnList || DEFAULT_SPAWN)) spawn(pos, personality, team);

  function checkPen(sheep) {
    const pen = context.pen;
    const crossed = pen?.crossed
      ? pen.crossed(sheep.position, sheep.prevPosition)
      : pen?.hasCrossed(sheep.position, sheep.prevPosition) ? pen : null;
    if (!crossed) return;
    if (crossed.team && crossed.team !== sheep.team) {
      sheep.position.copy(sheep.prevPosition);
      sheep.velocity.set(0, 0, 0);
      if (!(sheep.wrongCooldown > 0)) context.events.emit('sheep:wrong-pen', { id: sheep.id });
      sheep.wrongCooldown = 0.6;
      return;
    }
    sheep.state = 'penned';
    sheep.velocity.set(0, 0, 0);
    const slot = parkingSlots.get(crossed) ?? 0;
    parkingSlots.set(crossed, slot + 1);
    sheep.penRoute = crossed.routeInside?.(sheep.position, slot);
    context.events.emit('sheep:penned', { id: sheep.id });
  }

  function movePennedSheep(sheep, dt) {
    const route = sheep.penRoute;
    if (!route?.length) return;
    // 越过入口缓冲深度后直接去各自的空位，避免两只羊在同一条中间线上互相找路。
    const pen = context.pen.forSheep?.(sheep) ?? context.pen;
    if (route.length > 1 && pen.layout.toLocal(sheep.position.x, sheep.position.z)[1] >= 2.2) {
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
      // 先等主方向腾空；贴住另一只羊时，尝试绕半步再回原目标。
      for (const angle of [0.55, -0.55, 0.95, -0.95]) {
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
    sheep.position.x += moveX * room;
    sheep.position.z += moveZ * room;
    sheep.position.y = context.terrain?.getHeightAt(sheep.position.x, sheep.position.z) ?? sheep.position.y;
    sheep.velocity.set(moveX * room / dt, 0, moveZ * room / dt);
  }

  function limitSheepStep(sheep, driven) {
    const { position, prevPosition } = sheep;
    const pen = context.pen?.forSheep?.(sheep) ?? context.pen;
    const atGate = pen?.inGateTraffic?.(prevPosition) || pen?.inGateTraffic?.(position);
    if (!driven && !atGate) return;
    let dx = position.x - prevPosition.x;
    let dz = position.z - prevPosition.z;
    if (dx === 0 && dz === 0) return;
    position.copy(prevPosition);
    let fraction = limitInsideSheepStep(context, sheep, dx, dz);
    const step = Math.hypot(dx, dz);
    const [forwardX, forwardZ] = atGate ? pen.forward : [dx / step, dz / step];
    const along = dx * forwardX + dz * forwardZ;
    if (driven && fraction < 0.25 && along > 0) {
      const heading = Math.atan2(forwardX, forwardZ);
      let best = along * fraction;
      const turns = atGate ? [0, -0.45, 0.45, -0.85, 0.85] : [-0.45, 0.45, -0.85, 0.85, -Math.PI / 2, Math.PI / 2];
      for (const turn of turns) {
        const sideX = Math.sin(heading + turn) * step;
        const sideZ = Math.cos(heading + turn) * step;
        const free = limitInsideSheepStep(context, sheep, sideX, sideZ);
        const progress = (sideX * forwardX + sideZ * forwardZ + (atGate ? 0 : step * 0.05)) * free;
        if (progress <= best) continue;
        best = progress;
        dx = sideX;
        dz = sideZ;
        fraction = free;
      }
    }
    position.x += dx * fraction;
    position.z += dz * fraction;
    position.y = context.terrain?.getHeightAt(position.x, position.z) ?? position.y;
  }

  function captureSpawn() {
    for (const sheep of list) sheep.spawnPosition = sheep.position.clone();
  }

  function reset() {
    parkingSlots.clear();
    neighbors.length = 0;
    for (const sheep of list) {
      sheep.position.copy(sheep.spawnPosition);
      sheep.prevPosition.copy(sheep.spawnPosition);
      sheep.velocity.set(0, 0, 0);
      sheep.state = 'graze';
      sheep.fleeTimer = 0;
      sheep.startedWalking = false;
      sheep.wrongCooldown = 0;
      delete sheep.penRoute;
      sheep.behavior = createSheepBehavior(createRandom(sheep.behaviorSeed), sheep.personality);
      resetSheepAnimation(sheep);
      initializeSheepAnimation(sheep, createRandom(sheep.animationSeed), context.terrain);
    }
  }

  return {
    list,
    neighbors,
    spawn,
    captureSpawn,
    reset,
    moveContact(sheep, x, z) {
      sheep.prevPosition.copy(sheep.position);
      sheep.position.set(x, context.terrain?.getHeightAt(x, z) ?? sheep.position.y, z);
      checkPen(sheep);
    },
    get active() {
      return (!context.network || context.network.host) && (context.flow?.state ?? 'playing') === 'playing';
    },

    presentRemote(dt) {
      const grazing = context.terrain?.grazing;
      for (const sheep of list) {
        const bite = updateSheepAnimation(sheep, context.terrain, dt, null, null, true);
        if (bite && grazing && context.flow.state === 'playing') {
          sheep.model.userData.mouth.getWorldPosition(mouthPosition);
          grazing.bite(mouthPosition.x, mouthPosition.z);
        }
      }
      grazing?.flush();
    },
    update(dt) {
      if (!(dt > 0)) return;
      const playing = this.active;
      const pressure = playing ? context.pen?.gatePressure?.(list, getDogs(context)) : null;
      const snapshot = playing ? snapshotFlock(list) : [];
      const terrain = context.terrain;
      const barriers = worldBarriers(context);
      const grazing = terrain?.grazing;
      for (const sheep of list) {
        if (!playing && sheep.state !== 'penned') continue;
        sheep.motionHeading = null;
        sheep.gateHeading = null;
        sheep.pivotHeading = null;
        if (sheep.state === 'penned') {
          sheep.prevPosition.copy(sheep.position);
          movePennedSheep(sheep, dt);
          keepSheepClearOfDog(context, sheep, sheep.prevPosition, dt);
        } else {
          if (sheep.wrongCooldown > 0) sheep.wrongCooldown -= dt;
          sheep.prevPosition.copy(sheep.position);
          const wasWalking = sheep.state === 'roam' && sheep.velocity.lengthSq() > 0.01;
          const nearby = nearestSheep(sheep, snapshot);
          neighbors[sheep.id] = nearby;
          updateSheepAI(sheep, context, dt, nearby, pressure?.pressed.has(sheep), pressure?.waiting.has(sheep));
          const driven = sheep.state === 'yield' || sheep.state === 'flee';
          const intendedSpeed = Math.hypot(sheep.velocity.x, sheep.velocity.z);
          if (barriers?.length) {
            if (intendedSpeed > 0.1) {
              sheep.motionHeading = Math.atan2(sheep.velocity.x, sheep.velocity.z);
            }
            keepSheepClearOfBarrier(terrain, barriers, sheep);
          }
          if (driven || barriers?.length) {
            limitSheepStep(sheep, driven);
            sheep.velocity.x = (sheep.position.x - sheep.prevPosition.x) / dt;
            sheep.velocity.z = (sheep.position.z - sheep.prevPosition.z) / dt;
            if (sheep.state === 'roam' && intendedSpeed > 0.1 && Math.hypot(sheep.velocity.x, sheep.velocity.z) < 0.03) {
              sheep.behavior.target = null;
              sheep.behavior.timeLeft = sheep.behavior.rng.range(0.4, 0.9);
            }
          }
          if (sheep.state !== 'yield' && sheep.state !== 'flee' &&
              context.pen?.blocksRoaming?.(sheep.prevPosition, sheep.position)) {
            sheep.position.copy(sheep.prevPosition);
            sheep.velocity.set(0, 0, 0);
          }
          keepSheepClearOfDog(context, sheep, sheep.prevPosition, dt);
          checkPen(sheep);
          sheep.startedWalking = !wasWalking && sheep.state === 'roam' && sheep.velocity.lengthSq() > 0.01;
        }
        const pen = context.pen?.forSheep?.(sheep) ?? context.pen;
        const contactTurn = sheep.state === 'yield' || sheep.state === 'flee' || pen?.inGateTraffic?.(sheep.position)
          ? (oldYaw, nextYaw) => limitSheepTurn(context, sheep, oldYaw, nextYaw)
          : null;
        const bite = updateSheepAnimation(sheep, terrain, dt, barriers, contactTurn);
        if (bite && grazing && playing) {
          sheep.model.userData.mouth.getWorldPosition(mouthPosition);
          grazing.bite(mouthPosition.x, mouthPosition.z);
        }
      }
      grazing?.flush();
      for (const dog of getDogs(context)) if (!dog.remote) dog.syncRide?.();
    }
  };
}
