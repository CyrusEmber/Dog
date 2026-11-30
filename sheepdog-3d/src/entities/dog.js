import * as THREE from 'three';
import { createToonMaterial } from '../render/toon-material.js';
import { clamp, damp, lerp, saturate } from '../core/math.js';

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
  const { scene } = context;

  const group = new THREE.Group();
  const root = new THREE.Group();
  group.add(root);

  const fur = createToonMaterial(0xcf9a30);
  const furDark = createToonMaterial(0x7a5018);
  const cream = createToonMaterial(0xf5e8c8);
  const ink = createToonMaterial(0x111111);
  const eyeWhite = createToonMaterial(0xffffff);

  function pivot(parent, x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  function part(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  // 模型朝 +z
  const torso = part(root, new THREE.CapsuleGeometry(0.28, 0.6, 8, 16), fur);
  torso.rotation.x = Math.PI / 2;
  part(root, new THREE.SphereGeometry(0.27, 14, 12), cream, 0, -0.08, 0.3).scale.set(1, 0.9, 1);

  const head = pivot(root, 0, 0.2, HEAD_Z);
  // 头颅主球
  part(head, new THREE.SphereGeometry(0.24, 16, 14), fur);
  // 口鼻部：向前凸出，z 拉伸加大
  part(head, new THREE.SphereGeometry(0.14, 12, 10), cream, 0, -0.09, 0.22).scale.set(0.90, 0.72, 1.40);
  // 鼻子贴在口鼻顶端
  part(head, new THREE.SphereGeometry(0.052, 8, 8), ink, 0, -0.02, 0.355);

  const ears = [];
  for (const side of [-1, 1]) {
    // 眼睛：高于口鼻、偏后，尺寸适中
    part(head, new THREE.SphereGeometry(0.050, 10, 9), eyeWhite, side * 0.095, 0.10, 0.165);
    part(head, new THREE.SphereGeometry(0.028, 8, 8),  ink,      side * 0.095, 0.10, 0.192);
    const ear = pivot(head, side * 0.18, 0.18, -0.04);
    part(ear, new THREE.SphereGeometry(0.1, 10, 8), furDark, 0, -0.07, 0).scale.set(0.42, 1.05, 0.75);
    ears.push({ pivot: ear, side });
  }

  const tail = pivot(root, 0, 0.1, -0.56);
  part(tail, new THREE.CapsuleGeometry(0.05, 0.28, 6, 10), furDark, 0, 0, -0.2).rotation.x = Math.PI / 2;

  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pv = pivot(root, sx * 0.16, -0.12, sz * 0.3);
    part(pv, new THREE.CylinderGeometry(0.07, 0.06, LEG_LENGTH, 8), fur, 0, -LEG_LENGTH / 2, 0);
    part(pv, new THREE.SphereGeometry(0.085, 10, 8), cream, 0, -LEG_LENGTH, 0).scale.set(1, 0.8, 1.25);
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
