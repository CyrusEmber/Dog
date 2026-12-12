import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, saturate } from '../core/math.js';
import { updateFootstep } from './footstep.js';
import { HOOF_HEIGHT, UPPER_LEG_LENGTH, LOWER_LEG_LENGTH } from './sheep-model.js';
import { groundBarrierFilter, limitBarrierTurn } from '../world/barrier-contact.js';

const BARK_JUMP_DURATION = 0.15;
const GRAZE_PERIOD = 0.88;
const DOWN = new Vector3(0, -1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const rest = new Vector3();
const direction = new Vector3();
const grazingMouth = new Vector3();
const worldToBody = new Matrix4();
const hipBend = new Quaternion();

function grazeHeadPitch(cycle) {
  return 0.97 - 0.13 * Math.cos(cycle * Math.PI * 2);
}

function poseGrazingHead(sheep, terrain, grazing, headPitch, blend) {
  const { model, position } = sheep;
  const { head, headRest, neck, neckRest, mouth } = model.userData;
  let headDrop = 0;
  if (grazing) {
    mouth.getWorldPosition(grazingMouth);
    const ground = terrain?.getHeightAt(grazingMouth.x, grazingMouth.z) ?? position.y;
    const reach = head.scale.y * (mouth.position.y * Math.cos(headPitch) - mouth.position.z * Math.sin(headPitch));
    const targetHeight = (ground - position.y + 0.13) / model.scale.y;
    // 大羊的嘴离身体落脚点更远，坡面上的高差需要额外的上下活动范围。
    const slopeOffset = (ground - position.y) / model.scale.y;
    headDrop = clamp(targetHeight - headRest.y - reach, -0.40 + Math.min(0, slopeOffset),
      -0.14 + Math.max(0, slopeOffset));
  }
  head.position.y = lerp(head.position.y, headRest.y + headDrop, blend);
  head.position.z = lerp(head.position.z, headRest.z + (grazing ? 0.085 : 0), blend);
  neck.position.y = lerp(neck.position.y, neckRest.y + headDrop * 0.64, blend);
  neck.position.z = lerp(neck.position.z, neckRest.z + (grazing ? 0.035 : 0), blend);
  neck.rotation.x = lerp(neck.rotation.x, grazing ? 0.5 : 0, blend);
}

export function initializeSheepAnimation(sheep, rng, terrain) {
  const cycle = rng();
  sheep.grazeTime = cycle * GRAZE_PERIOD;
  sheep.model.rotation.y = rng.range(0, Math.PI * 2);
  const pitch = grazeHeadPitch(cycle);
  sheep.model.userData.head.rotation.x = pitch;
  poseGrazingHead(sheep, terrain, true, pitch, 1);
}

export function resetSheepAnimation(sheep) {
  const { head, body, torso, legs } = sheep.model.userData;
  sheep.grazeTime = 0;
  sheep.barkJump = 0;
  sheep.gaitPhase = null;
  sheep.motionHeading = null;
  sheep.pivotHeading = null;
  sheep.gateHeading = null;
  head.rotation.y = 0;
  torso.position.y = 0;
  body.position.y = 0;
  body.rotation.z = 0;
  for (const { step } of legs) step.mode = 'reset';
}

export function updateSheepAnimation(sheep, terrain, dt, barriers, limitTurn, remote = false) {
  const model = sheep.model;
  const { legs, head, body, torso } = model.userData;
  
  const { x, z } = sheep.velocity;
  const { x: pushX = 0, z: pushZ = 0 } = sheep.contactStep ?? {};
  const speed = Math.hypot(x, z);
  const moving = speed > 0.1;
  const pushSpeed = Math.hypot(pushX, pushZ);
  const pushed = pushSpeed > 0.05;
  
  // 自己走时头先转。接触补步仍朝向原来的行进目标。
  let headYaw = 0;
  const target = !pushed && sheep.state === 'roam' ? sheep.behavior.target : null;
  const intendedHeading = sheep.pivotHeading ?? sheep.gateHeading ??
    (moving && !pushed ? Math.atan2(x, z) : sheep.motionHeading);
  if (!remote && (intendedHeading != null || target)) {
    const heading = intendedHeading ?? Math.atan2(target.x - sheep.position.x, target.z - sheep.position.z);
    const turn = heading - model.rotation.y;
    const yawDelta = Math.atan2(Math.sin(turn), Math.cos(turn));
    const oldYaw = model.rotation.y;
    const turnStep = sheep.pivotHeading == null ? damp(0, yawDelta, 8, dt) : yawDelta;
    const nextYaw = limitBarrierTurn(barriers, sheep.position, model.userData.contactBody,
      oldYaw, oldYaw + turnStep,
      groundBarrierFilter(terrain, model.userData.footprint.height));
    model.rotation.y = limitTurn?.(oldYaw, nextYaw) ?? nextYaw;
    const bodyTurn = model.rotation.y - oldYaw;
    headYaw = clamp(yawDelta - bodyTurn, -0.45, 0.45);
  }
  head.rotation.y = damp(head.rotation.y, sheep.behavior.glance || headYaw, 14, dt);
  const lateralPush = pushX * Math.cos(model.rotation.y) - pushZ * Math.sin(model.rotation.y);
  body.rotation.z = damp(body.rotation.z, -clamp(lateralPush * 0.16, -0.16, 0.16), pushed ? 18 : 10, dt);
  
  const grazing = sheep.state === 'graze' && !moving && !(sheep.behavior.mealAlert > 0);
  const previousGrazeTime = sheep.grazeTime ?? 0;
  sheep.grazeTime = grazing ? previousGrazeTime + dt : 0;
  const cycle = sheep.grazeTime / GRAZE_PERIOD;
  const headPitch = sheep.state === 'alert' ? -0.12 : grazing ? grazeHeadPitch(cycle) : 0;
  head.rotation.x = damp(head.rotation.x, headPitch, 8, dt);
  poseGrazingHead(sheep, terrain, grazing, headPitch, 1 - Math.exp(-8 * dt));

  const crouchTarget = sheep.state === 'flee' ? -0.08 : 0;
  torso.position.y = damp(torso.position.y, crouchTarget, 10, dt);
  sheep.barkJump = Math.max(0, (sheep.barkJump ?? 0) - dt);
  body.position.y = Math.sin(sheep.barkJump / BARK_JUMP_DURATION * Math.PI) * 0.12;

  const walkStride = lerp(0.54, 0.72, saturate((speed - 2) / 4));
  const pushBlend = saturate(pushSpeed / Math.max(speed, 0.1));
  const stride = lerp(walkStride, 0.36, pushBlend);
  const stepBlend = saturate(speed);
  const jumping = sheep.barkJump > 0;
  // 从站定开始侧移时，先抬受推方向的前蹄，另一只前蹄继续支撑。
  const firstPhase = pushed && lateralPush < -0.05 ? 0.5 : 0;
  sheep.gaitPhase = jumping || !moving ? null : ((sheep.gaitPhase ?? firstPhase) + speed * dt / stride) % 1;
  body.updateWorldMatrix(true, false);
  worldToBody.copy(body.matrixWorld).invert();
  for (const [i, { hip, knee, hoof, step }] of legs.entries()) {
    if (jumping) {
      step.position.copy(hoof.position).applyMatrix4(body.matrixWorld);
      step.mode = 'air';
      continue;
    }

    const front = i < 2;
    const cycle = ((sheep.gaitPhase ?? 0) + (i === 0 || i === 3 ? 0 : 0.5)) % 1;
    rest.set(hip.position.x, 0, hip.position.z + (front ? 0.065 : -0.065)).applyMatrix4(body.matrixWorld);
    const lift = updateFootstep(step, rest, sheep.velocity, cycle, stride * stepBlend, 0.075 * stepBlend, dt);
    const { x, z } = step.position;
    const ground = terrain?.getHeightAt(x, z) ?? 0;
    hoof.position.set(x, ground + (HOOF_HEIGHT + lift) * model.scale.y, z).applyMatrix4(worldToBody);

    // 用两段腿连接髋与蹄，支撑和抬蹄时都保留膝关节。
    direction.copy(hoof.position).sub(hip.position);
    const distance = Math.max(direction.length(), 0.001);
    const scale = Math.max(1, (distance + 0.001) / (UPPER_LEG_LENGTH + LOWER_LEG_LENGTH));
    const upper = UPPER_LEG_LENGTH * scale;
    const lower = LOWER_LEG_LENGTH * scale;
    const angleAtHip = Math.acos(clamp((upper ** 2 + distance ** 2 - lower ** 2) / (2 * upper * distance), -1, 1));
    const angleAtKnee = Math.acos(clamp((upper ** 2 + lower ** 2 - distance ** 2) / (2 * upper * lower), -1, 1));
    const bend = front ? 1 : -1;
    hip.scale.setScalar(scale);
    hip.quaternion.setFromUnitVectors(DOWN, direction.normalize())
      .multiply(hipBend.setFromAxisAngle(X_AXIS, -bend * angleAtHip));
    knee.rotation.x = bend * (Math.PI - angleAtKnee);
  }
  // 每个低头周期最深处咬一次，离开吃草状态立即取消下一口。
  return grazing && Math.floor(cycle + 0.5) > Math.floor(previousGrazeTime / GRAZE_PERIOD + 0.5);
}

export function triggerBarkJump(sheep) {
  sheep.barkJump = BARK_JUMP_DURATION;
  sheep.grazeTime = 0;
}
