import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import dogModelUrl from '../assets/models/dog-url.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';
import { clamp, damp, lerp, saturate } from '../core/math.js';
import { createFootstep, updateFootstep } from './footstep.js';
import { DEFAULT_VARIATION } from '../world/sheep-size.js';
import { BARK_CHARGE_TIME, BARK_COOLDOWN, BARK_INHALE_DELAY, BARK_MAX_STAGE, barkStageForHold } from './bark.js';
import {
  deflectDogFromSheep, dogObstacleCeiling, dogObstacleSupport, findAimedSheepBack, findSheepBack, isAboveSheepBack, keepRiderClearOfBarrier,
  moveDogNearSheep, overlapsSheepBody,
  sheepBackHeight, sheepBackSurface
} from './animal-contact.js';


const MOVE = {
  walk: 5,
  sprint: 9,
  accelGround: 34,
  decelGround: 26,
  accelAir: 9,
  gravity: 21,
  jumpApex: 1.50,
  coyote: 0.12,
  jumpBuffer: 0.13,
  turnRate: 12,
  stride: { walk: 1.12, sprint: 1.28 }
};

const JUMP_SPEED = Math.sqrt(2 * MOVE.gravity * MOVE.jumpApex);
const ORIGINAL_MIN_SHEEP_SCALE = 1 - DEFAULT_VARIATION;
const ORIGINAL_MAX_SHEEP_SCALE = 1 + DEFAULT_VARIATION;
export const HIP_HEIGHT = 0.7;
const LEG_LENGTH = 0.5;
const MAX_LEG_REACH = LEG_LENGTH * 2;
const LOWER_PAW_REACH = LEG_LENGTH * 1.6;
const PAW_STEP_HEIGHT = 0.12;
const PAW_TUCK_DEPTH = 0.005;
const PAW_RADIUS = 0.085;
const PAW_HEIGHT = PAW_RADIUS * 0.8;
const GROUND_SAMPLE = 0.08;
const BACK_SPEED = 1.7;
const BACK_STEP_OFF_TIME = 0.30;
const HEAD_Z = 0.6;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

function surfaceRise(surfaceAt, x, z, floor, dx, dz) {
  const ahead = surfaceAt(x + dx, z + dz);
  if (ahead != null) return ahead - floor;
  const behind = surfaceAt(x - dx, z - dz);
  return behind == null ? 0 : floor - behind;
}

function dampAngle(current, target, rate, dt) {
  const d = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return target - d * Math.exp(-rate * dt);
}

function readIntent(context) {
  const { input, dogCamera } = context;
  return {
    moveX: input.move.x,
    moveY: input.move.y,
    sprint: input.sprint,
    jump: input.pressed('jump'),
    bark: input.down('bark'),
    barkReleases: input.barkReleases,
    barkNow: input.barkNow,
    barkStart: input.barkStart,
    camYaw: dogCamera ? dogCamera.yaw : 0,
    camPitch: dogCamera ? dogCamera.pitch : 0
  };
}

function pawContactSamples(paw) {
  const points = [];
  const meshToPaw = new THREE.Matrix4();
  paw.updateWorldMatrix(true, true);
  const worldToPaw = paw.matrixWorld.clone().invert();
  paw.traverse(node => {
    if (!node.isMesh) return;
    const positions = node.geometry.attributes.position;
    meshToPaw.multiplyMatrices(worldToPaw, node.matrixWorld);
    for (let i = 0; i < positions.count; i++) {
      points.push(new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(meshToPaw));
    }
  });

  // 分格保留网格的上下边缘，用实际爪形采样石面，避免每帧遍历网格。
  const { min, max } = new THREE.Box3().setFromPoints(points);
  const bins = new Map();
  for (const point of points) {
    const x = Math.round(8 * (point.x - min.x) / (max.x - min.x || 1));
    const z = Math.round(10 * (point.z - min.z) / (max.z - min.z || 1));
    const key = x + z * 9;
    const bin = bins.get(key);
    if (!bin) bins.set(key, { bottom: point, top: point });
    else {
      if (point.y < bin.bottom.y) bin.bottom = point;
      if (point.y > bin.top.y) bin.top = point;
    }
  }
  return [...bins.values()].flatMap(({ bottom, top }) => bottom === top ? [bottom] : [bottom, top]);
}

export async function createDog(context) {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(dogModelUrl);
  return createDogFromModel(context, gltf.scene);
}

export function createDogFromModel(context, model) {
  const { scene } = context;

  const group = new THREE.Group();
  const dogModel = model.getObjectByName('Dog');
  const root = dogModel?.children.find(node => node.name === 'Root');
  let head, tail;
  const ears = [];

  // 映射材质：按 MODEL_SPEC 替换为天气材质
  const materials = {
    dark: createWeatherMaterial('fabric', { baseColor: 0x2a2832, roughness: 0.85 }),
    cream: createWeatherMaterial('fabric', { baseColor: 0xf7f4ee, roughness: 0.85 }),
    pink: createWeatherMaterial('fabric', { baseColor: 0xf4b5c8, roughness: 0.75 }),
    eye: createWeatherMaterial('fabric', { baseColor: 0x111111, roughness: 0.2 })
  };
  materials.cream.name = 'player-coat';

  Object.values(materials).forEach(registerMaterial);

  // 遍历模型，替换材质并映射节点
  model.traverse(obj => {
    if (obj.isMesh) {
      obj.castShadow = true;
      if (obj.material && obj.material.name) {
        const matName = obj.material.name.toLowerCase();
        if (materials[matName]) {
          let mat = materials[matName];
          // 有顶点色时 clone 材质，避免共享状态污染
          if (obj.geometry.attributes.color) {
            if (!mat.vertexColors) {
              mat = mat.clone();
              mat.vertexColors = true;
            }
          }
          obj.material = mat;
        }
      }
    }
    
    // 映射关键节点
    if (obj.name === 'Head') head = obj;
    else if (obj.name === 'Tail') tail = obj;
    else if (obj.name === 'Ear_L') ears.push({ pivot: obj, side: 1 });
    else if (obj.name === 'Ear_R') ears.push({ pivot: obj, side: -1 });
  });

  // 校验必需节点并确保自动更新矩阵
  if (!root) console.warn('[dog] Missing Root node');
  if (!head) console.warn('[dog] Missing Head node');
  if (!tail) console.warn('[dog] Missing Tail node');
  
  // 确保所有节点启用自动矩阵更新
  model.traverse(obj => {
    obj.matrixAutoUpdate = true;
  });

  // 匹配腿和爪，不依赖遍历顺序
  const legs = [];
  for (const suffix of ['BL', 'BR', 'FL', 'FR']) {
    const legName = `Leg_${suffix}`;
    const pawName = `Paw_${suffix}`;
    const hip = root?.children.find(node => node.name === legName);
    const paw = dogModel?.children.find(node => node.name === pawName);
    if (!hip || !paw) {
      console.warn(`[dog] Missing ${hip ? pawName : legName}`);
      continue;
    }

    const isRight = suffix[1] === 'R';
    const isFront = suffix[0] === 'F';
    legs.push({
      hip,
      paw,
      samples: pawContactSamples(paw),
      airAngle: isFront ? -0.55 : 0.5,
      phaseOffset: isRight === isFront ? 0.5 : 0,
      step: createFootstep()
    });
  }

  group.add(model);
  group.position.set(0, HIP_HEIGHT, 0);
  scene.add(group);

  const velocity = new THREE.Vector3();
  const lastPosition = group.position.clone();
  const contact = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const hipWorld = new THREE.Vector3();
  const airPaw = new THREE.Vector3();
  const pawPoint = new THREE.Vector3();
  const tuckedPosition = new THREE.Vector3();
  const legDirection = new THREE.Vector3();
  const pawParentToRoot = new THREE.Matrix4();
  const worldToPawParent = new THREE.Matrix4();
  const heightAt = (x, z) => context.terrain?.getHeightAt(x, z) ?? 0;
  let yaw = 0;
  let onGround = true;
  let coyoteLeft = 0;
  let bufferLeft = 0;
  let barkTime = 0;
  let barkNeedsRelease = false;
  let barkPressed = false;
  let barkPressedAt = 0;
  let inhaling = false;
  let barkClock = 0;
  let nextBarkAt = -Infinity;
  let inhalePose = 0;
  let barkDrive = 0;
  let barkPulse = 0;
  let phase = 0;
  let airBlend = 0;
  let squash = 0;
  let pitch = 0;
  let tailT = 0;
  let tailLift = 0.7;
  let planarSpeed = 0;
  let headRecentered = false;
  let ridingSheep = null;
  let jumpTarget = null;
  let departingSheep = null;
  let slidingOff = false;
  let stepOffLeft = 0;
  const rideOrigin = new THREE.Vector3();
  let rideYaw = 0;

  function tuckPaw(hip, paw, samples, airAngle, surfaces) {
    const tuckAmount = LEG_LENGTH - 0.045;
    const y = hip.position.y - Math.cos(airAngle) * tuckAmount;
    const forward = -Math.sin(airAngle) * tuckAmount;
    const outward = Math.sign(hip.position.x) * 0.16;
    let bestDepth = Infinity;
    paw.quaternion.identity();

    // 优先保留常规收腿姿势。遇到石壁时向髋部和身体外侧收回，不把爪抬到不可达的岩顶。
    for (const [dx, dz] of [[0, forward], [0, 0], [0, -forward / 2], [outward, 0], [outward, -forward / 2]]) {
      paw.position.set(hip.position.x + dx, y, hip.position.z + dz).applyMatrix4(root.matrix);
      let depth = 0;
      for (const point of samples) {
        pawPoint.copy(point).add(paw.position).applyMatrix4(dogModel.matrixWorld);
        for (const prop of surfaces) {
          if (pawPoint.y <= prop.bottom || pawPoint.y >= prop.top) continue;
          const span = Math.hypot(prop.radiusX, prop.radiusZ);
          if (Math.abs(pawPoint.x - prop.x) > span || Math.abs(pawPoint.z - prop.z) > span) continue;
          const range = prop.heightRangeAt?.(pawPoint.x, pawPoint.z);
          if (range) depth = Math.max(depth, Math.min(pawPoint.y - range[0], range[1] - pawPoint.y));
        }
        if (depth >= bestDepth) break;
      }
      if (depth <= PAW_TUCK_DEPTH) return;
      if (depth < bestDepth) {
        bestDepth = depth;
        tuckedPosition.copy(paw.position);
      }
    }
    paw.position.copy(tuckedPosition);
  }

  function syncRide() {
    if (!ridingSheep) return;
    const currentYaw = ridingSheep.model.rotation.y;
    const turn = currentYaw - rideYaw;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const top = sheepBackHeight(ridingSheep);
    const rise = top - rideOrigin.y;
    function carry(point) {
      const x = point.x - rideOrigin.x;
      const z = point.z - rideOrigin.z;
      point.x = ridingSheep.position.x + x * c + z * s;
      point.z = ridingSheep.position.z - x * s + z * c;
      point.y += rise;
    }
    carry(group.position);
    for (const { step } of legs) {
      if (step.mode !== 'reset' && step.mode !== 'air') {
        carry(step.position);
        carry(step.takeoff);
      }
    }
    yaw = keepRiderClearOfBarrier(context, group.position, lastPosition, yaw, yaw + turn, group.position.y - HIP_HEIGHT);
    group.rotation.y = yaw;
    rideOrigin.set(ridingSheep.position.x, top, ridingSheep.position.z);
    rideYaw = currentYaw;
    lastPosition.copy(group.position);
  }

  function reset(pos, startYaw = 0) {
    group.position.copy(pos);
    lastPosition.copy(pos);
    velocity.set(0, 0, 0);
    yaw = startYaw;
    group.rotation.y = yaw;
    onGround = true;
    coyoteLeft = 0;
    bufferLeft = 0;
    cancelBark();
    nextBarkAt = -Infinity;
    inhalePose = 0;
    barkDrive = 0;
    barkPulse = 0;
    phase = 0;
    airBlend = 0;
    squash = 0;
    pitch = 0;
    tailT = 0;
    tailLift = 0.7;
    planarSpeed = 0;
    headRecentered = false;
    ridingSheep = null;
    jumpTarget = null;
    departingSheep = null;
    slidingOff = false;
    stepOffLeft = 0;
    rideOrigin.set(0, 0, 0);
    rideYaw = 0;
    for (const { step } of legs) step.mode = 'reset';
    if (root) {
      root.position.y = 0;
      root.scale.set(1, 1, 1);
      root.rotation.x = 0;
    }
    if (head) {
      head.rotation.set(0, 0, 0);
      head.position.z = HEAD_Z;
    }
    if (tail) tail.rotation.set(tailLift, 0, 0);
  }

  function cancelBark() {
    if (inhaling) context.events.emit('dog:cancel-inhale', { dogId: dog.id });
    barkTime = 0;
    barkNeedsRelease = false;
    barkPressed = false;
    inhaling = false;
  }

  function pressBark(at) {
    if (barkPressed) return;
    barkPressed = true;
    barkPressedAt = at;
    context.events.emit('dog:bark-press', { dogId: dog.id });
  }

  function bark(seconds, at) {
    // A quick press during recovery only depresses the key, even if key-up
    // crosses the boundary. A deliberate hold may start charging immediately.
    const checkAt = seconds + 1e-8 < BARK_INHALE_DELAY ? barkPressedAt : at;
    if (checkAt + 1e-8 < nextBarkAt) return;
    nextBarkAt = at + BARK_COOLDOWN;
    inhaling = false;
    const stage = barkStageForHold(seconds);
    dog.barkPose(stage);
    context.events.emit('dog:bark', {
      pos: group.position.clone(), ridingSheepId: ridingSheep?.id, dogId: dog.id, stage
    });
  }

  function updateBark(dt, intent) {
    barkClock = intent.barkNow ?? barkClock + dt;
    // Process the original press and release times in order, even if rendering stalls.
    if (intent.barkReleases) {
      for (const { start, end } of intent.barkReleases) {
        pressBark(start);
        if (!barkNeedsRelease) bark(Math.max(0, end - start), Math.min(end, start + BARK_CHARGE_TIME));
        cancelBark();
      }
    } else if (!intent.bark && barkPressed && !barkNeedsRelease) {
      bark(barkTime, barkClock);
    }
    if (!intent.bark) return cancelBark();
    pressBark(intent.barkStart ?? barkClock);
    if (barkNeedsRelease) return;
    const prior = barkTime;
    barkTime = intent.barkStart === undefined ? barkTime + dt : Math.max(0, barkClock - intent.barkStart);
    if (barkTime + 1e-8 >= BARK_CHARGE_TIME) {
      const at = barkClock - Math.max(0, barkTime - BARK_CHARGE_TIME);
      bark(BARK_CHARGE_TIME, at);
      barkTime = 0;
      barkNeedsRelease = true;
    } else if (prior + 1e-8 < BARK_INHALE_DELAY && barkTime + 1e-8 >= BARK_INHALE_DELAY) {
      inhaling = true;
      context.events.emit('dog:inhale', { dogId: dog.id, elapsed: barkTime });
    }
  }

  function animate(dt, intent, wasOnGround, moving, sprinting, targetYaw, support) {
    const p = group.position;
    const { camYaw } = intent;
    // 朝向平滑跟随速度方向
    planarSpeed = Math.hypot(velocity.x, velocity.z);
    group.rotation.y = yaw;

    // 程序化动画
    const run = saturate(planarSpeed / MOVE.sprint);
    const walkF = saturate(planarSpeed / MOVE.walk);
    const stride = lerp(MOVE.stride.walk, MOVE.stride.sprint,
      saturate((planarSpeed - MOVE.walk) / (MOVE.sprint - MOVE.walk)));
    if (onGround) {
      phase = wasOnGround && planarSpeed >= 0.1 ? (phase + planarSpeed * dt / stride) % 1 : 0;
    }
    airBlend = damp(airBlend, onGround ? 0 : 1, 14, dt);

    const bob = onGround ? Math.abs(Math.sin(phase * Math.PI * 2)) * 0.045 * walkF : 0;
    squash = damp(squash, 0, 10, dt);

    // Leave quick taps to the muzzle motion. The head and chest draw back on a sustained hold.
    const inhaleTarget = saturate((barkTime - BARK_INHALE_DELAY) / (BARK_CHARGE_TIME - BARK_INHALE_DELAY));
    inhalePose = damp(inhalePose, inhaleTarget, 18, dt);
    const inhale = inhalePose;
    if (root) {
      root.position.y = bob - squash * 0.12 + inhale * .025;
      root.scale.set(1 + squash * 0.3 + inhale * .035, 1 - squash + inhale * .025, 1 + squash * 0.3);

      const pitchTarget = onGround ? (sprinting ? 0.12 : 0) : -clamp(velocity.y * 0.05, -0.35, 0.35);
      pitch = damp(pitch, pitchTarget, 8, dt);
      root.rotation.x = pitch;
    }

    // 尾巴摆动：速度越快摆幅越小、频率越高
    tailT += dt * (moving ? lerp(14, 20, run) : 7);
    tailLift = damp(tailLift, sprinting ? 0.25 : (moving ? 0.5 : 0.7), 6, dt);

    if (tail) {
      tail.rotation.x = tailLift;
      tail.rotation.y = Math.sin(tailT) * lerp(0.55, 0.25, run) * (moving ? 1 : 1.5);
      // 跳跃时尾巴向后伸展平衡
      tail.rotation.x += airBlend * 0.4;
    }

    // 耳朵：跑动时向后贴、跳跃时上扬
    const earBounce = onGround ? Math.sin(phase * Math.PI * 4) * 0.08 * walkF : 0;
    for (const ear of ears) {
      ear.pivot.rotation.x = run * 0.7 + earBounce + airBlend * 0.3 + inhale * .25;
      ear.pivot.rotation.z = ear.side * (0.3 - run * 0.15);
    }

    // 头部：瞄准鼠标朝向（相机方向）
    const nextDrive = damp(barkDrive, 0, 12, dt);
    barkPulse = damp(barkPulse, (barkDrive + nextDrive) / 2, 30, dt);
    barkDrive = nextDrive;
    if (head) {
      // 获取相机俯仰角
      const camPitch = intent.camPitch;

      // 头部俯仰：跟随相机俯仰 + 身体俯仰 + 吠叫
      const headPitchTarget = camPitch * 0.5 + pitch * 0.3;
      head.rotation.x = -barkPulse * 0.35 + headPitchTarget + inhale * .19;
      head.position.z = HEAD_Z + barkPulse * 0.065 - inhale * .085;

      // 头部偏航：跟随准心方向（相机看向 = camYaw + π），超出范围时带滞后回正
      const headYawRaw = Math.atan2(-Math.sin(camYaw - yaw), -Math.cos(camYaw - yaw));
      if (headRecentered) {
        if (Math.abs(headYawRaw) < 1.25) headRecentered = false;
      } else if (Math.abs(headYawRaw) > 1.396) {
        headRecentered = true;
      }
      const headYawTarget = headRecentered ? 0 : headYawRaw;
      head.rotation.y = clamp(dampAngle(head.rotation.y, headYawTarget, 10, dt), -1.396, 1.396);

      // 转向时头部侧倾
      const turnSpeed = (yaw - targetYaw) / (dt + 1e-6);
      head.rotation.z = clamp(turnSpeed * -0.08, -0.2, 0.2);

      // 强制更新变换矩阵
      head.updateMatrix();
    }

    // 支撑脚保持落点，另一对脚抬起向前摆。
    const stepBlend = saturate(planarSpeed / 2);

    if (root) {
      root.updateWorldMatrix(true, false);
      pawParentToRoot.copy(root.matrix).invert();
      worldToPawParent.copy(dogModel.matrixWorld).invert();
    }

    const onProp = onGround && !ridingSheep && support.prop;
    const pawSurfaces = onProp ? context.props.colliders : [];

    for (const { hip, paw, samples, airAngle, phaseOffset, step } of legs) {
      const cycle = (phase + phaseOffset) % 1;
      let belowSupport = false;
      hip.getWorldPosition(hipWorld);

      if (onGround) {
        contact.set(hipWorld.x, 0, hipWorld.z);
        const lift = updateFootstep(step, contact, velocity, cycle, stride * stepBlend,
          lerp(0.11, 0.18, run) * stepBlend, dt);
        const { x, z } = step.position;
        let floor = ridingSheep ? sheepBackSurface(ridingSheep, x, z) : heightAt(x, z);
        let sample = heightAt;

        const highestReachable = support.height + PAW_STEP_HEIGHT;
        const nearbySurfaces = pawSurfaces.filter(prop => {
          if (!prop.surfaceAt || prop.top < support.height - LOWER_PAW_REACH ||
              (prop !== support.prop && prop.bottom > highestReachable)) return false;
          const span = Math.hypot(prop.radiusX, prop.radiusZ) + 0.2;
          return Math.abs(x - prop.x) <= span && Math.abs(z - prop.z) <= span;
        });
        for (const prop of nearbySurfaces) {
          const surface = prop.surfaceAt(x, z);
          if (surface != null && surface > floor && (prop === support.prop || surface <= highestReachable)) {
            floor = surface;
            sample = prop.surfaceAt;
          }
        }

        belowSupport = onProp && floor < support.height - PAW_STEP_HEIGHT;
        const slopeX = ridingSheep ? 0 : surfaceRise(sample, x, z, floor, GROUND_SAMPLE, 0);
        const slopeZ = ridingSheep ? 0 : surfaceRise(sample, x, z, floor, 0, GROUND_SAMPLE);
        normal.set(-slopeX, GROUND_SAMPLE, -slopeZ).transformDirection(worldToPawParent);
        paw.quaternion.setFromUnitVectors(UP, normal);
        let contactY = floor + PAW_HEIGHT;
        if (sample !== heightAt && samples.length) {
          paw.position.set(x, contactY, z).applyMatrix4(worldToPawParent);
          let correction = -Infinity;
          for (const point of samples) {
            pawPoint.copy(point).applyQuaternion(paw.quaternion).add(paw.position).applyMatrix4(dogModel.matrixWorld);
            let surfaceY = heightAt(pawPoint.x, pawPoint.z);
            for (const prop of nearbySurfaces) {
              const top = prop.surfaceAt(pawPoint.x, pawPoint.z);
              if (top != null && (prop === support.prop || top <= highestReachable)) surfaceY = Math.max(surfaceY, top);
            }
            correction = Math.max(correction, surfaceY - pawPoint.y);
          }
          contactY += correction;
        }
        paw.position.set(x, contactY + lift, z).applyMatrix4(worldToPawParent);
      } else {
        // 跳跃时收腿，在局部坐标系计算
        const legLength = LEG_LENGTH - airBlend * 0.07;

        if (step.mode !== 'air') {
          step.takeoff.copy(paw.getWorldPosition(new THREE.Vector3()));
          step.mode = 'air';
        }

        // 收腿目标位置（髋部局部坐标系）
        airPaw.set(
          hip.position.x,
          hip.position.y - Math.cos(airAngle) * legLength,
          hip.position.z - Math.sin(airAngle) * legLength
        );

        // 转到世界坐标
        airPaw.applyMatrix4(root.matrixWorld);

        // 从起跳位置插值到收腿位置
        contact.copy(step.takeoff).lerp(airPaw, airBlend);
        contact.y = Math.max(contact.y, heightAt(contact.x, contact.z) + PAW_HEIGHT);

        paw.position.copy(contact).applyMatrix4(worldToPawParent);
        paw.quaternion.identity();
        step.position.copy(contact);
      }

      // 腿部缩放：从髋部指向脚掌
      if (root) {
        legDirection.copy(paw.position).applyMatrix4(pawParentToRoot).sub(hip.position);
        let reach = legDirection.length();

        // 爪下表面超出伸腿范围时，收腿避免穿模（比跳跃时收得更紧）
        if (belowSupport && reach > LOWER_PAW_REACH) {
          tuckPaw(hip, paw, samples, airAngle, pawSurfaces);
          legDirection.copy(paw.position).applyMatrix4(pawParentToRoot).sub(hip.position);
          reach = legDirection.length();
        }

        if (reach > MAX_LEG_REACH) {
          legDirection.multiplyScalar(MAX_LEG_REACH / reach);
          paw.position.copy(hip.position).add(legDirection).applyMatrix4(root.matrix);
          reach = MAX_LEG_REACH;
        }

        hip.scale.y = reach / LEG_LENGTH;
        hip.quaternion.setFromUnitVectors(DOWN, legDirection.normalize());
      }
    }
    lastPosition.copy(p);
  }

  const dog = {
    group,
    mouth: head?.getObjectByName('Socket_Mouth'),
    velocity,
    syncRide,
    reset,
    cancelBark,
    aimYaw: 0,
    aimPitch: 0,
    sprinting: false,

    update(dt, intent = readIntent(context)) {
      const { events } = context;
      const p = group.position;
      const wasOnGround = onGround;
      const priorGround = heightAt(p.x, p.z);
      const standingOn = onGround && !ridingSheep
        ? dogObstacleSupport(context, p.x, p.z, yaw, p.y - HIP_HEIGHT, priorGround).prop : null;
      if (!p.equals(lastPosition)) {
        for (const { step } of legs) step.mode = 'reset';
        phase = 0;
      }

      // 移动方向相对相机偏航
      const { camYaw } = intent;
      const sinC = Math.sin(camYaw);
      const cosC = Math.cos(camYaw);
      const mx = intent.moveX;
      const my = intent.moveY;
      const moving = mx * mx + my * my > 0.01;
      const sprinting = moving && intent.sprint;
      dog.sprinting = sprinting;
      const topSpeed = ridingSheep ? BACK_SPEED : sprinting ? MOVE.sprint : MOVE.walk;
      const wantX = (mx * cosC - my * sinC) * topSpeed;
      const wantZ = (-mx * sinC - my * cosC) * topSpeed;
      const desiredSpeed = Math.hypot(wantX, wantZ);

      // 加减速：朝目标速度逼近
      const accel = onGround ? (moving ? MOVE.accelGround : MOVE.decelGround) : (moving ? MOVE.accelAir : 0);
      const dx = wantX - velocity.x;
      const dz = wantZ - velocity.z;
      const gap = Math.hypot(dx, dz);
      const step = accel * dt;
      if (gap <= step || gap < 1e-6) {
        if (onGround || moving) {
          velocity.x = wantX;
          velocity.z = wantZ;
        }
      } else {
        velocity.x += (dx / gap) * step;
        velocity.z += (dz / gap) * step;
      }

      // 跳跃：coyote + 输入缓冲
      coyoteLeft = onGround ? MOVE.coyote : Math.max(0, coyoteLeft - dt);
      bufferLeft = intent.jump ? MOVE.jumpBuffer : Math.max(0, bufferLeft - dt);
      if (bufferLeft > 0 && coyoteLeft > 0) {
        jumpTarget = onGround && !ridingSheep && desiredSpeed > 0
          ? findAimedSheepBack(context, p, wantX / desiredSpeed, wantZ / desiredSpeed, planarSpeed)
          : null;
        // 只在按移动方向跳向近处的背部时增加净空，保留离场普通跳跃的手感。
        const sheepScale = jumpTarget?.model.scale.y ?? 1;
        const jumpScale = Math.max(1, sheepScale / ORIGINAL_MAX_SHEEP_SCALE);
        const aimedApex = jumpTarget ? Math.min(sheepBackHeight(jumpTarget) - (p.y - HIP_HEIGHT) + 0.55 * jumpScale,
          2.45 * jumpScale) : 0;
        // 小羊即使用普通跳高也要收住前冲，才能落在较短的背上。
        if (aimedApex <= MOVE.jumpApex && sheepScale >= ORIGINAL_MIN_SHEEP_SCALE) jumpTarget = null;
        velocity.y = aimedApex > MOVE.jumpApex
          ? Math.sqrt(2 * MOVE.gravity * aimedApex) : JUMP_SPEED;
        bufferLeft = 0;
        coyoteLeft = 0;
        onGround = false;
        ridingSheep = null;
        departingSheep = null;
        events.emit('dog:jump', { pos: p.clone() });
      }

      if (!onGround) {
        velocity.y -= MOVE.gravity * dt;
        if (jumpTarget && desiredSpeed > 0) {
          const nx = wantX / desiredSpeed;
          const nz = wantZ / desiredSpeed;
          const dx = jumpTarget.position.x - p.x;
          const dz = jumpTarget.position.z - p.z;
          const forward = dx * nx + dz * nz;
          const side = dx * nz - dz * nx;
          const above = p.y - HIP_HEIGHT - sheepBackHeight(jumpTarget);
          const discriminant = velocity.y * velocity.y + 2 * MOVE.gravity * above;
          if (forward < -0.24 || Math.abs(side) > jumpTarget.model.userData.back.side + 0.22 ||
              discriminant < 0) {
            jumpTarget = null;
          } else {
            // 仍朝向这只羊时，仅收住前冲速度，避免跑跳在落下前跨过羊背。
            const remaining = Math.max(dt, (velocity.y + Math.sqrt(discriminant)) / MOVE.gravity);
            const targetSpeed = jumpTarget.velocity.x * nx + jumpTarget.velocity.z * nz;
            const limit = Math.max(0, targetSpeed + Math.max(0, forward - 0.04) / remaining);
            const excess = Math.max(0, velocity.x * nx + velocity.z * nz - limit);
            velocity.x -= excess * nx;
            velocity.z -= excess * nz;
          }
        } else {
          jumpTarget = null;
        }
      }
      if (departingSheep) stepOffLeft -= dt;
      const intendedSpeed = Math.hypot(velocity.x, velocity.z);
      const targetYaw = intendedSpeed > 0.5
        ? dampAngle(yaw, Math.atan2(velocity.x, velocity.z), MOVE.turnRate, dt)
        : yaw;
      let nextY = p.y + velocity.y * dt;
      yaw = moveDogNearSheep(context, p, velocity, yaw, targetYaw, HIP_HEIGHT, nextY, onGround, dt, ridingSheep, onGround ? standingOn : null);
      if (!onGround && nextY > p.y) {
        const ceiling = dogObstacleCeiling(context, p.x, p.z, yaw, p.y - HIP_HEIGHT, nextY - HIP_HEIGHT);
        if (ceiling < nextY - HIP_HEIGHT) {
          nextY = ceiling + HIP_HEIGHT;
          velocity.y = 0;
        }
      }

      const groundAtDog = () => dogObstacleSupport(context, p.x, p.z, yaw, p.y - HIP_HEIGHT,
        heightAt(p.x, p.z), onGround ? standingOn : null);
      let support = groundAtDog();
      let groundY = support.height + HIP_HEIGHT;
      if (ridingSheep && !isAboveSheepBack(ridingSheep, p.x, p.z)) {
        departingSheep = ridingSheep;
        stepOffLeft = BACK_STEP_OFF_TIME;
        ridingSheep = null;
        onGround = false;
      }
      if (ridingSheep) {
        p.y = sheepBackHeight(ridingSheep) + HIP_HEIGHT;
      } else if (onGround && velocity.y <= 0 && (!standingOn || support.prop || p.y <= groundY + 0.02)) {
        p.y = groundY;
        velocity.y = 0;
      } else {
        // 走出道具边缘后开始下落。
        if (onGround) onGround = false;
        const back = velocity.y <= 0 && !slidingOff
          ? findSheepBack(context, p, p.y - HIP_HEIGHT, nextY - HIP_HEIGHT) : null;
        if (back && sheepBackHeight(back) + HIP_HEIGHT > groundY) {
          const surface = sheepBackHeight(back);
          ridingSheep = back;
          jumpTarget = null;
          departingSheep = null;
          rideOrigin.set(back.position.x, surface, back.position.z);
          rideYaw = back.model.rotation.y;
          p.y = surface + HIP_HEIGHT;
          velocity.y = 0;
          const horizontal = Math.hypot(velocity.x, velocity.z);
          if (horizontal > BACK_SPEED) velocity.multiplyScalar(BACK_SPEED / horizontal);
          for (const { step } of legs) step.mode = 'reset';
          onGround = true;
        } else if (departingSheep && stepOffLeft > 0 && overlapsSheepBody(departingSheep, p, yaw) &&
                   p.y - HIP_HEIGHT >= sheepBackHeight(departingSheep) - 0.03) {
          // 跨出背部站立区后，脚还越过身体边沿时保持高度，避免刚迈步就落进羊肚。
          p.y = sheepBackHeight(departingSheep) + HIP_HEIGHT;
          velocity.y = 0;
        } else {
          departingSheep = null;
          slidingOff = velocity.y < 0 &&
            !deflectDogFromSheep(context, p, yaw, p.y - HIP_HEIGHT, nextY - HIP_HEIGHT, dt);
          if (!slidingOff) {
            support = groundAtDog();
            groundY = support.height + HIP_HEIGHT;
            p.y = nextY;
          } else {
            velocity.set(0, 0, 0);
          }
        }
        if (!ridingSheep && velocity.y <= 0 && p.y <= groundY) {
          const impact = -velocity.y;
          p.y = groundY;
          velocity.y = 0;
          onGround = true;
          squash = Math.min(impact * 0.025, 0.3);
          jumpTarget = null;
          events.emit('dog:land', { speed: impact, pos: p.clone(), dogId: dog.id });
        }
      }

      updateBark(dt, intent);

      animate(dt, intent, wasOnGround, moving, sprinting, targetYaw, support);
    },

    present(dt, frame) {
      const wasOnGround = onGround;
      group.position.set(frame.x, frame.y, frame.z);
      velocity.set(frame.vx, frame.vy, frame.vz);
      yaw = frame.yaw;
      onGround = !!(frame.flags & 1);
      ridingSheep = frame.ride == null ? null : context.sheep.list[frame.ride];
      dog.aimYaw = frame.camYaw;
      dog.aimPitch = frame.camPitch;
      dog.sprinting = !!(frame.flags & 2);
      const ground = heightAt(frame.x, frame.z);
      const support = onGround && !ridingSheep
        ? dogObstacleSupport(context, frame.x, frame.z, yaw, frame.y - HIP_HEIGHT, ground)
        : { height: ground, prop: null };
      animate(dt, frame, wasOnGround, velocity.lengthSq() > 0.01, dog.sprinting, yaw, support);
    },
    barkPose(stage = 2) { barkDrive = Math.max(barkDrive, .18 + 1.22 * stage / BARK_MAX_STAGE); },
    setCoatColor(color) {
      group.traverse(node => {
        if (node.isMesh && node.material?.name === 'player-coat') node.material.color.set(color);
      });
    },
    celebrate(dt) {
      tailT += dt * 18;
      if (tail) {
        tail.rotation.x = 0.18;
        tail.rotation.y = Math.sin(tailT) * 0.65;
      }
      if (head) head.rotation.x = -0.2 + Math.sin(tailT / 5) * 0.12;
    },

    get position() { return group.position; },
    get feetY() { return group.position.y - HIP_HEIGHT; },
    get ridingSheep() { return ridingSheep; },
    get rotation() { return group.rotation; },
    get yaw() { return yaw; },
    get speed() { return planarSpeed; },
    get barkCharge() { return barkTime / BARK_CHARGE_TIME; },
    get barkCooldown() { return Math.max(0, nextBarkAt - barkClock); },
    get barkNeedsRelease() { return barkNeedsRelease; },
    get onGround() { return onGround && !ridingSheep; }
  };
  return dog;
}
