import * as THREE from 'three';
import { createWeatherMaterial } from '../render/base-material.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, lerp, saturate } from '../core/math.js';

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
  const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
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
  jumpApex: 0.88,
  coyote: 0.12,
  jumpBuffer: 0.13,
  turnRate: 12,
  stride: { walk: 2.0, sprint: 2.6 },
  barkCooldown: 2
};

const JUMP_SPEED = Math.sqrt(2 * MOVE.gravity * MOVE.jumpApex);
const HIP_HEIGHT = 0.7;
const LEG_LENGTH = 0.5;
const HEAD_Z = 0.6;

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
  const pawGeo = sph(0.085, 16, 12);
  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pv = pivot(root, sx * 0.16, -0.12, sz * 0.3);
    bake(pv, [placed(legGeo, [0, -LEG_LENGTH / 2, 0])], black);
    bake(pv, [
      placed(sockGeo, [0, -LEG_LENGTH + 0.1, 0]),
      placed(pawGeo, [0, -LEG_LENGTH, 0], [1, 0.8, 1.25]),
    ], white);
    // 对角步态：左前与右后同相
    legs.push({ pivot: pv, front: sz > 0, sign: -sx * sz });
  }

  group.position.set(0, HIP_HEIGHT, 0);
  scene.add(group);

  const velocity = new THREE.Vector3();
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

  return {
    group,
    velocity,

    update(dt) {
      const { input, events, terrain } = context;
      const p = group.position;

      // 移动方向相对相机偏航
      const camYaw = context.dogCamera ? context.dogCamera.yaw : 0;
      const sinC = Math.sin(camYaw);
      const cosC = Math.cos(camYaw);
      const mx = input.move.x;
      const my = input.move.y;
      const moving = mx * mx + my * my > 0.01;
      const sprinting = moving && input.sprint;
      const topSpeed = sprinting ? MOVE.sprint : MOVE.walk;
      const wantX = (mx * cosC - my * sinC) * topSpeed;
      const wantZ = (-mx * sinC - my * cosC) * topSpeed;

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
        velocity.y = JUMP_SPEED;
        bufferLeft = 0;
        coyoteLeft = 0;
        onGround = false;
        events.emit('dog:jump', { pos: p.clone() });
      }

      p.x += velocity.x * dt;
      p.z += velocity.z * dt;

      const groundY = (terrain ? terrain.getHeightAt(p.x, p.z) : 0) + HIP_HEIGHT;
      if (onGround && velocity.y <= 0) {
        p.y = groundY;
        velocity.y = 0;
      } else {
        velocity.y -= MOVE.gravity * dt;
        p.y += velocity.y * dt;
        if (velocity.y <= 0 && p.y <= groundY) {
          const impact = -velocity.y;
          p.y = groundY;
          velocity.y = 0;
          onGround = true;
          squash = Math.min(impact * 0.025, 0.3);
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
      if (planarSpeed > 0.5) yaw = dampAngle(yaw, Math.atan2(velocity.x, velocity.z), MOVE.turnRate, dt);
      group.rotation.y = yaw;

      // 程序化动画
      const run = saturate(planarSpeed / MOVE.sprint);
      const walkF = saturate(planarSpeed / MOVE.walk);
      if (onGround && planarSpeed > 0.5) {
        phase += (planarSpeed * dt) / (sprinting ? MOVE.stride.sprint : MOVE.stride.walk);
      } else {
        phase = damp(phase, Math.round(phase), 8, dt);
      }

      const amp = Math.min(0.95, planarSpeed * 0.14);
      const swing = Math.sin(phase * Math.PI * 2) * amp;
      airBlend = damp(airBlend, onGround ? 0 : 1, 14, dt);
      for (const leg of legs) {
        const airPose = leg.front ? -0.55 : 0.5;
        leg.pivot.rotation.x = lerp(swing * leg.sign, airPose, airBlend);
      }

      const bob = Math.abs(Math.sin(phase * Math.PI * 2)) * 0.045 * walkF;
      squash = damp(squash, 0, 10, dt);
      root.position.y = bob - squash * 0.12;
      root.scale.set(1 + squash * 0.3, 1 - squash, 1 + squash * 0.3);

      const pitchTarget = onGround ? (sprinting ? 0.12 : 0) : -clamp(velocity.y * 0.05, -0.35, 0.35);
      pitch = damp(pitch, pitchTarget, 8, dt);
      root.rotation.x = pitch;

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
    get rotation() { return group.rotation; },
    get yaw() { return yaw; },
    get speed() { return planarSpeed; },
    get onGround() { return onGround; }
  };
}
