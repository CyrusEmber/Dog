import * as THREE from 'three';
import { clamp, damp, lerp, saturate } from '../core/math.js';
import { FIELD_WIDTH } from '../world/field.js';

const INTRO_TIME = 2.5;
const INTRO_BLEND_RATE = 3;
const OVERVIEW_DIR = new THREE.Vector3(0, 13, 14).normalize();
const COOP_MAX_DISTANCE = 28;

const ARM = {
  dist: 7,
  distSprint: 8.2,
  minDist: 1.6,
  pivotLift: 0.8,
  lookLift: 0.5,
  pitch: 0.5,
  pitchMin: -0.15,
  pitchMax: 1.35,
  pivotRateXZ: 14,
  pivotRateY: 7,
  growRate: 3,
  groundClear: 0.5,
  fovSprint: 6,
  fovRate: 7,
  landDip: 0.1,
  landDipMax: 0.6
};

export function createDogCamera(context) {
  const { camera, dog, sheep, pen, events } = context;
  const partner = context.network ? null : context.dogs?.[1];

  const box = new THREE.Box3();
  const sphere = new THREE.Sphere();
  const pivot = new THREE.Vector3().copy(dog.position);
  const followPos = new THREE.Vector3();
  const followLook = new THREE.Vector3();
  const overviewPos = new THREE.Vector3();
  const overviewLook = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const probe = new THREE.Vector3();
  const look = new THREE.Vector3();
  const center = new THREE.Vector3();

  function focusPosition() {
    return partner ? center.copy(dog.position).lerp(partner.position, 0.5) : dog.position;
  }

  const largeField = context.terrain?.width > FIELD_WIDTH;
  let openingSheep = sheep.list;
  // Keep a single group and its nearby destination together on the opening shot.
  const compact = largeField && openingSheep.length > 0 &&
    openingSheep.every(s => s.position.distanceToSquared(openingSheep[0].position) <= 12 ** 2);
  if (largeField && !compact && openingSheep.length) {
    // Frame a flock the player can reach from the starting position.
    let nearest = openingSheep[0];
    for (const s of openingSheep) {
      if (s.position.distanceToSquared(dog.position) < nearest.position.distanceToSquared(dog.position)) nearest = s;
    }
    openingSheep = openingSheep.filter(s => s.position.distanceToSquared(nearest.position) <= 8 ** 2);
  }
  // 朝向：让镜头一开始看向羊群（前向 = (-sin yaw, -cos yaw)）
  let yaw = 0;
  if (openingSheep.length) {
    const c = new THREE.Vector3();
    for (const s of openingSheep) c.add(s.position);
    c.multiplyScalar(1 / openingSheep.length).sub(dog.position);
    if (c.x * c.x + c.z * c.z > 1) yaw = Math.atan2(-c.x, -c.z);
  }
  const overviewDirection = largeField
    ? new THREE.Vector3(14 * Math.sin(yaw), 13, 14 * Math.cos(yaw)).normalize()
    : OVERVIEW_DIR.clone();
  // Keep the landmark in the opening shot without changing aim or the follow camera.
  const openingPitch = largeField ? context.backdropPreset?.overviewPitch : context.backdropPreset?.fieldPitch;
  if (openingPitch != null) {
    const angle = THREE.MathUtils.degToRad(openingPitch);
    const bearing = largeField ? yaw : 0;
    overviewDirection.set(Math.sin(bearing), Math.tan(angle), Math.cos(bearing)).normalize();
  }
  const startPitch = partner ? 0.72 : ARM.pitch;
  let pitch = startPitch;
  let dist = ARM.dist;
  let introLeft = INTRO_TIME;
  let blend = 1;
  let dip = 0;
  let dipV = 0;
  let fovOffset = 0;
  const startYaw = yaw;
  let finish;

  if (events) {
    events.on('pasture:entry', ({ final, pos }) => {
      if (!final || !context.celebrating || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      // Gently lift over the dog toward the winning gate. Never whip around
      // when another player finishes behind the current camera.
      const target = pos.clone();
      target.y += 1;
      const forward = camera.getWorldDirection(new THREE.Vector3());
      const toGate = target.clone().sub(camera.position);
      if (toGate.length() < 3 || forward.angleTo(toGate) > Math.PI / 3) return;
      const from = forward.multiplyScalar(toGate.length()).add(camera.position);
      finish = { height: camera.position.y, from, to: from.clone().lerp(target, .58), elapsed: 0 };
    });
    events.on('dog:land', (e) => {
      if (e?.dogId !== undefined && e.dogId !== dog.id) return;
      dipV -= Math.min((e && e.speed ? e.speed : 0) * ARM.landDip, 3.2);
    });
  }

  function computeOverview() {
    box.makeEmpty().expandByPoint(dog.position);
    if (partner) box.expandByPoint(partner.position);
    for (const s of openingSheep) box.expandByPoint(s.position);
    if (pen && (!largeField || (compact && pen.position.distanceToSquared(dog.position) <= 45 ** 2))) {
      box.expandByPoint(pen.position);
    }
    box.getBoundingSphere(sphere);

    const vHalf = THREE.MathUtils.degToRad(camera.fov) / 2;
    const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
    const d = (sphere.radius + 3) / Math.sin(Math.min(vHalf, hHalf));

    overviewLook.copy(sphere.center);
    overviewPos.copy(sphere.center).addScaledVector(overviewDirection, d);
  }

  function groundAt(x, z) {
    const { terrain } = context;
    return terrain?.getVisualHeightAt?.(x, z) ?? terrain?.getHeightAt(x, z) ?? 0;
  }

  // 沿 pivot→期望位置步进，遇到地形就收近
  function clearDistance(wanted) {
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * wanted;
      probe.copy(pivot).addScaledVector(dir, t);
      if (probe.y < groundAt(probe.x, probe.z) + ARM.groundClear) {
        return Math.max(ARM.minDist, ((i - 1) / steps) * wanted);
      }
    }
    return wanted;
  }

  computeOverview();
  camera.position.copy(overviewPos);
  camera.lookAt(overviewLook);

  return {
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    get introDone() { return introLeft <= 0; },

    restartIntro() {
      finish = null;
      introLeft = INTRO_TIME;
      blend = 1;
      dip = 0;
      dipV = 0;
      yaw = startYaw;
      pitch = startPitch;
      dist = ARM.dist;
      pivot.copy(focusPosition());
      if (fovOffset !== 0) {
        camera.fov -= fovOffset;
        fovOffset = 0;
        camera.updateProjectionMatrix();
      }
      computeOverview();
      camera.position.copy(overviewPos);
      camera.lookAt(overviewLook);
    },

    update(dt) {
      if (context.celebrating) {
        if (!finish) return;
        finish.elapsed += dt;
        const t = THREE.MathUtils.smoothstep(finish.elapsed, 0, .84);
        camera.position.y = finish.height + 1.35 * t;
        camera.lookAt(look.lerpVectors(finish.from, finish.to, t));
        return;
      }
      const input = context.input;
      introLeft -= dt;

      if (introLeft <= 0) {
        yaw -= input.look.dx;
        pitch = clamp(pitch + input.look.dy, partner ? 0.45 : ARM.pitchMin, ARM.pitchMax);
        if (yaw > Math.PI * 4 || yaw < -Math.PI * 4) yaw %= Math.PI * 2;
      }

      // pivot：水平紧跟，垂直稍慢，跳跃时镜头不猛抬
      const dp = focusPosition();
      pivot.x = damp(pivot.x, dp.x, ARM.pivotRateXZ, dt);
      pivot.z = damp(pivot.z, dp.z, ARM.pivotRateXZ, dt);
      pivot.y = damp(pivot.y, dp.y + ARM.pivotLift, ARM.pivotRateY, dt);

      // 落地下沉弹簧
      dipV += (-dip * 150 - dipV * 17) * dt;
      dip = clamp(dip + dipV * dt, -ARM.landDipMax, 0.05);

      const run = saturate(Math.max(dog.speed, partner?.speed ?? 0) / 9);
      let wantDist = lerp(ARM.dist, ARM.distSprint, run);
      if (partner) {
        const vHalf = THREE.MathUtils.degToRad(camera.fov) / 2;
        const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
        const radius = dog.position.distanceTo(partner.position) / 2 + 2.5;
        wantDist = clamp(radius / Math.sin(Math.min(vHalf, hHalf)), wantDist, COOP_MAX_DISTANCE);
      }
      const cp = Math.cos(pitch);
      dir.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);

      const clear = clearDistance(wantDist);
      dist = clear < dist ? clear : damp(dist, clear, ARM.growRate, dt);

      followPos.copy(pivot).addScaledVector(dir, dist);
      followPos.y += dip;
      followPos.y = Math.max(followPos.y, groundAt(followPos.x, followPos.z) + ARM.groundClear);
      followLook.copy(pivot);
      followLook.y += ARM.lookLift + dip * 0.5;

      // 开场全景 → 跟随的过渡
      if (introLeft > 0) blend = 1;
      else blend = damp(blend, 0, INTRO_BLEND_RATE, dt);

      if (blend > 0.001) {
        computeOverview();
        camera.position.lerpVectors(followPos, overviewPos, blend);
        look.lerpVectors(followLook, overviewLook, blend);
      } else {
        camera.position.copy(followPos);
        look.copy(followLook);
      }
      camera.lookAt(look);

      // FOV：冲刺拉宽，叠加在外部（设置面板）设定的基础值上
      const targetOffset = introLeft > 0 ? 0 : run * ARM.fovSprint;
      const nextOffset = damp(fovOffset, targetOffset, ARM.fovRate, dt);
      if (Math.abs(nextOffset - fovOffset) > 1e-4) {
        camera.fov += nextOffset - fovOffset;
        fovOffset = nextOffset;
        camera.updateProjectionMatrix();
      }
    }
  };
}
