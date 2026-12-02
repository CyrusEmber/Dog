import * as THREE from 'three';
import { createWeatherMaterial } from '../render/base-material.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, lerp, saturate } from '../core/math.js';
import { createFootstep, updateFootstep } from './footstep.js';
import {
  deflectDogFromSheep, dogObstacleCeiling, dogObstacleSupport, findAimedSheepBack, findSheepBack, isAboveSheepBack, keepRiderClearOfBarrier,
  moveDogNearSheep, overlapsSheepBody,
  sheepBackHeight, sheepBackSurface
} from './animal-contact.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function placed(geo, [x, y, z] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
  return g;
}

function bake(parent, parts, mat) {
  const mesh = new THREE.Mesh(parts.length === 1 ? parts[0] : mergeGeometries(parts), mat);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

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
  stride: { walk: 1.12, sprint: 1.28 },
  barkCooldown: 2
};

const JUMP_SPEED = Math.sqrt(2 * MOVE.gravity * MOVE.jumpApex);
const HIP_HEIGHT = 0.7;
const LEG_LENGTH = 0.5;
const MAX_LEG_REACH = LEG_LENGTH * 2;
const LOWER_PAW_REACH = LEG_LENGTH * 1.6;
const PAW_STEP_HEIGHT = 0.12;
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

export function createDog(context) {
  const { scene, weather } = context;

  const group = new THREE.Group();
  const root = new THREE.Group();
  group.add(root);

  // 黑白边牧配色
  const black = createWeatherMaterial('fabric', { baseColor: 0x1d1d20, roughness: 0.85 });
  const white = createWeatherMaterial('fabric', { baseColor: 0xf7f4ee, roughness: 0.85 });
  const ink = createWeatherMaterial('fabric', { baseColor: 0x111111, roughness: 0.2 });
  const eyeWhite = createWeatherMaterial('fabric', { baseColor: 0xffffff, roughness: 0.2 });
  
  if (weather && weather.registerMaterial) {
    weather.registerMaterial(black);
    weather.registerMaterial(white);
    weather.registerMaterial(ink);
    weather.registerMaterial(eyeWhite);
  }

  function pivot(parent, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  const sph = (r, w = 24, h = 16) => new THREE.SphereGeometry(r, w, h);

  // 模型朝 +z
  bake(root, [placed(new THREE.CapsuleGeometry(0.28, 0.6, 16, 32), [0, 0, 0], [1, 1, 1], [Math.PI / 2, 0, 0])], black);
  bake(root, [
    placed(sph(0.27, 28, 20), [0, -0.08, 0.3], [1, 0.9, 1]),
    placed(sph(0.13), [-0.11, -0.04, 0.44]),
    placed(sph(0.13), [0.11, -0.04, 0.44]),
    placed(sph(0.14), [0, -0.12, 0.4]),
  ], white);

  const head = pivot(root, 0, 0.2, HEAD_Z);
  const mouth = pivot(head, 0, -0.09, 0.41);
  bake(head, [placed(sph(0.24, 32, 24))], black);
  bake(head, [
    placed(sph(0.14, 24, 18), [0, -0.09, 0.22], [0.9, 0.72, 1.4]),
    placed(sph(0.05, 16, 12), [0, 0.16, 0.18], [0.6, 0.5, 2.2]),
  ], white);

  const ears = [];
  const eyes = [];
  const inks = [placed(sph(0.058, 16, 12), [0, -0.02, 0.355], [1.2, 0.85, 1])];
  for (const side of [-1, 1]) {
    eyes.push(placed(sph(0.058, 20, 14), [side * 0.095, 0.10, 0.165]));
    eyes.push(placed(sph(0.011, 8, 6), [side * 0.083, 0.125, 0.215]));
    inks.push(placed(sph(0.034, 16, 12), [side * 0.095, 0.10, 0.198]));
    const ear = pivot(head, side * 0.18, 0.18, -0.04);
    bake(ear, [placed(sph(0.1, 20, 14), [0, -0.07, 0], [0.42, 1.05, 0.75])], black);
    ears.push({ pivot: ear, side });
  }
  bake(head, eyes, eyeWhite);
  bake(head, inks, ink);

  const tail = pivot(root, 0, 0.1, -0.56);
  bake(tail, [placed(new THREE.CapsuleGeometry(0.05, 0.28, 8, 16), [0, 0, -0.2], [1, 1, 1], [Math.PI / 2, 0, 0])], black);
  bake(tail, [placed(sph(0.056, 16, 12), [0, 0, -0.4])], white);

  const legGeo = new THREE.CylinderGeometry(0.07, 0.06, LEG_LENGTH, 16);
  const sockGeo = new THREE.CylinderGeometry(0.066, 0.063, 0.2, 16);
  const pawGeo = sph(PAW_RADIUS, 16, 12);
  const pawShape = placed(pawGeo, [0, 0, 0], [1, 0.8, 1.25]);
  const sockShape = placed(sockGeo, [0, -LEG_LENGTH + 0.1, 0]);
  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const hip = pivot(root, sx * 0.16, -0.12, sz * 0.3);
    bake(hip, [placed(legGeo, [0, -LEG_LENGTH / 2, 0])], black);
    bake(hip, [sockShape], white);
    const paw = bake(group, [pawShape], white);
    // 对角步态：左前与右后同相
    legs.push({
      hip, paw, restZ: sz * 0.43, airAngle: sz > 0 ? -0.55 : 0.5,
      phaseOffset: sx === sz ? 0.5 : 0, step: createFootstep(),
    });
  }

  group.position.set(0, HIP_HEIGHT, 0);
  scene.add(group);

  const velocity = new THREE.Vector3();
  const lastPosition = group.position.clone();
  const contact = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const airPaw = new THREE.Vector3();
  const legDirection = new THREE.Vector3();
  const groupToRoot = new THREE.Matrix4();
  const worldToGroup = new THREE.Matrix4();
  const heightAt = (x, z) => context.terrain?.getHeightAt(x, z) ?? 0;
  let yaw = 0;
  let onGround = true;
  let coyoteLeft = 0;
  let bufferLeft = 0;
  let barkLeft = 0;
  let barkPulse = 0;
  let phase = 0;
  let airBlend = 0;
  let squash = 0;
  let pitch = 0;
  let tailT = 0;
  let tailLift = 0.7;
  let planarSpeed = 0;
  let ridingSheep = null;
  let jumpTarget = null;
  let departingSheep = null;
  let slidingOff = false;
  let stepOffLeft = 0;
  const rideOrigin = new THREE.Vector3();
  let rideYaw = 0;

  function tuckPaw(target, hip, angle, length) {
    target.set(hip.x, hip.y - Math.cos(angle) * length, hip.z - Math.sin(angle) * length).applyMatrix4(root.matrix);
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

  return {
    group,
    mouth,
    velocity,
    syncRide,

    update(dt) {
      const { input, events } = context;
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
      const camYaw = context.dogCamera ? context.dogCamera.yaw : 0;
      const sinC = Math.sin(camYaw);
      const cosC = Math.cos(camYaw);
      const mx = input.move.x;
      const my = input.move.y;
      const moving = mx * mx + my * my > 0.01;
      const sprinting = moving && input.sprint;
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
      bufferLeft = input.pressed('jump') ? MOVE.jumpBuffer : Math.max(0, bufferLeft - dt);
      if (bufferLeft > 0 && coyoteLeft > 0) {
        jumpTarget = onGround && !ridingSheep && desiredSpeed > 0
          ? findAimedSheepBack(context, p, wantX / desiredSpeed, wantZ / desiredSpeed, planarSpeed)
          : null;
        // 只在按移动方向跳向近处的背部时增加净空，保留离场普通跳跃的手感。
        const aimedApex = jumpTarget ? Math.min(sheepBackHeight(jumpTarget) - (p.y - HIP_HEIGHT) + 0.55, 2.45) : 0;
        if (aimedApex <= MOVE.jumpApex) jumpTarget = null;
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
          events.emit('dog:land', { speed: impact, pos: p.clone() });
        }
      }

      // 吠叫
      barkLeft -= dt;
      if (input.down('bark') && barkLeft <= 0) {
        barkLeft = MOVE.barkCooldown;
        barkPulse = 1;
        events.emit('dog:bark', { pos: p.clone() });
      }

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
      root.position.y = bob - squash * 0.12;
      root.scale.set(1 + squash * 0.3, 1 - squash, 1 + squash * 0.3);

      const pitchTarget = onGround ? (sprinting ? 0.12 : 0) : -clamp(velocity.y * 0.05, -0.35, 0.35);
      pitch = damp(pitch, pitchTarget, 8, dt);
      root.rotation.x = pitch;

      // 支撑脚保持落点，另一对脚抬起向前摆。
      const stepBlend = saturate(planarSpeed / 2);
      const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
      root.updateWorldMatrix(true, false);
      groupToRoot.copy(root.matrix).invert();
      worldToGroup.copy(group.matrixWorld).invert();
      const onProp = onGround && !ridingSheep && support.prop;
      const pawSurfaces = onProp ? context.props.colliders : [];
      for (const { hip, paw, restZ, airAngle, phaseOffset, step } of legs) {
        const cycle = (phase + phaseOffset) % 1;
        let belowSupport = false;
        paw.position.set(hip.position.x, 0, restZ);
        if (onGround) {
          contact.copy(paw.position).applyMatrix4(group.matrixWorld);
          const lift = updateFootstep(step, contact, velocity, cycle, stride * stepBlend,
            lerp(0.11, 0.18, run) * stepBlend, dt);
          const { x, z } = step.position;
          let floor = ridingSheep ? sheepBackSurface(ridingSheep, x, z) : heightAt(x, z);
          let sample = heightAt;
          for (const prop of pawSurfaces) {
            if (!prop.surfaceAt || prop.top <= floor || prop.top < support.height - LOWER_PAW_REACH) continue;
            const span = Math.hypot(prop.radiusX, prop.radiusZ);
            if (Math.abs(x - prop.x) > span || Math.abs(z - prop.z) > span) continue;
            const surface = prop.surfaceAt(x, z);
            if (surface != null && surface > floor && (prop === support.prop || surface <= support.height + PAW_STEP_HEIGHT)) {
              floor = surface;
              sample = prop.surfaceAt;
            }
          }
          belowSupport = onProp && floor < support.height - PAW_STEP_HEIGHT;
          const slopeX = ridingSheep ? 0 : surfaceRise(sample, x, z, floor, cosY * GROUND_SAMPLE, -sinY * GROUND_SAMPLE);
          const slopeZ = ridingSheep ? 0 : surfaceRise(sample, x, z, floor, sinY * GROUND_SAMPLE, cosY * GROUND_SAMPLE);
          normal.set(-slopeX, GROUND_SAMPLE, -slopeZ).normalize();
          paw.position.set(x, floor + lift, z).applyMatrix4(worldToGroup).addScaledVector(normal, PAW_HEIGHT);
          paw.quaternion.setFromUnitVectors(UP, normal);
        } else {
          paw.position.y = PAW_HEIGHT - HIP_HEIGHT;
          const legLength = LEG_LENGTH - airBlend * 0.07;
          tuckPaw(airPaw, hip.position, airAngle, legLength);
          if (step.mode !== 'air') {
            step.takeoff.copy(paw.position);
            if (step.mode !== 'reset') step.takeoff.copy(step.position).applyMatrix4(worldToGroup);
          }
          contact.copy(step.takeoff).lerp(airPaw, airBlend).applyMatrix4(group.matrixWorld);
          contact.y = Math.max(contact.y, heightAt(contact.x, contact.z) + PAW_HEIGHT);
          paw.position.copy(contact).applyMatrix4(worldToGroup);
          paw.quaternion.identity();
          step.position.copy(contact);
          step.mode = 'air';
        }

        // 从髋部指向脚掌，身体俯仰和落地压缩时脚掌仍能保持接地。
        legDirection.copy(paw.position).applyMatrix4(groupToRoot).sub(hip.position);
        let reach = legDirection.length();
        if (belowSupport && reach > LOWER_PAW_REACH) {
          // 爪下的表面超出伸腿范围时，沿用跳跃时的收腿姿势。
          tuckPaw(paw.position, hip.position, airAngle, LEG_LENGTH - 0.045);
          paw.quaternion.identity();
          legDirection.copy(paw.position).applyMatrix4(groupToRoot).sub(hip.position);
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
      lastPosition.copy(p);

      tailT += dt * (moving ? 14 : 7);
      tailLift = damp(tailLift, sprinting ? 0.25 : 0.7, 6, dt);
      tail.rotation.x = tailLift;
      tail.rotation.y = Math.sin(tailT) * (moving ? 0.35 : 0.55);

      const earBounce = onGround ? Math.sin(phase * Math.PI * 4) * 0.08 * walkF : 0;
      for (const ear of ears) {
        ear.pivot.rotation.x = run * 0.7 + earBounce + airBlend * 0.3;
        ear.pivot.rotation.z = ear.side * 0.3;
      }

      barkPulse = damp(barkPulse, 0, 9, dt);
      head.rotation.x = -barkPulse * 0.35;
      head.position.z = HEAD_Z + barkPulse * 0.05;
    },

    get position() { return group.position; },
    get feetY() { return group.position.y - HIP_HEIGHT; },
    get ridingSheep() { return ridingSheep; },
    get rotation() { return group.rotation; },
    get yaw() { return yaw; },
    get speed() { return planarSpeed; },
    get barkCooldownRemaining() { return Math.max(0, barkLeft); },
    get onGround() { return onGround && !ridingSheep; }
  };
}
