import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, saturate } from '../core/math.js';
import { updateFootstep } from './footstep.js';
import { HOOF_HEIGHT, UPPER_LEG_LENGTH, LOWER_LEG_LENGTH } from './sheep-model.js';

const BARK_JUMP_DURATION = 0.15;
const GRAZE_PERIOD = 0.88;
const DOWN = new Vector3(0, -1, 0);
const X_AXIS = new Vector3(1, 0, 0);
const rest = new Vector3();
const direction = new Vector3();
const worldToBody = new Matrix4();
const hipBend = new Quaternion();

function grazeHeadPitch(cycle) {
  return 0.97 - 0.13 * Math.cos(cycle * Math.PI * 2);
}

export function initializeSheepAnimation(sheep, rng) {
  const cycle = rng();
  sheep.grazeTime = cycle * GRAZE_PERIOD;
  sheep.model.rotation.y = rng.range(0, Math.PI * 2);
  sheep.model.userData.head.rotation.x = grazeHeadPitch(cycle);
}

export function updateSheepAnimation(sheep, terrain, dt) {
  const model = sheep.model;
  const { legs, head, body, torso } = model.userData;
  
  const { x, z } = sheep.velocity;
  const speed = Math.hypot(x, z);
  const moving = speed > 0.1;
  
  // 转弯时头部朝移动方向先转，身体随后跟上。
  let headYaw = 0;
  const target = sheep.state === 'roam' ? sheep.behavior.target : null;
  if (moving || target) {
    const heading = moving ? Math.atan2(x, z) :
      Math.atan2(target.x - sheep.position.x, target.z - sheep.position.z);
    const turn = heading - model.rotation.y;
    const yawDelta = Math.atan2(Math.sin(turn), Math.cos(turn));
    const bodyTurn = damp(0, yawDelta, 8, dt);
    model.rotation.y += bodyTurn;
    headYaw = clamp(yawDelta - bodyTurn, -0.45, 0.45);
  }
  head.rotation.y = damp(head.rotation.y, headYaw, 14, dt);
  
  const grazing = sheep.state === 'graze' && !moving;
  const previousGrazeTime = sheep.grazeTime ?? 0;
  sheep.grazeTime = grazing ? previousGrazeTime + dt : 0;
  const cycle = sheep.grazeTime / GRAZE_PERIOD;
  const headPitch = grazing ? grazeHeadPitch(cycle) : 0;
  head.rotation.x = damp(head.rotation.x, headPitch, 8, dt);

  const crouchTarget = sheep.state === 'flee' ? -0.08 : 0;
  torso.position.y = damp(torso.position.y, crouchTarget, 10, dt);
  sheep.barkJump = Math.max(0, (sheep.barkJump ?? 0) - dt);
  body.position.y = Math.sin(sheep.barkJump / BARK_JUMP_DURATION * Math.PI) * 0.12;

  const stride = lerp(0.54, 0.72, saturate((speed - 2) / 4));
  const stepBlend = saturate(speed);
  const jumping = sheep.barkJump > 0;
  sheep.gaitPhase = jumping || !moving ? 0 : ((sheep.gaitPhase ?? 0) + speed * dt / stride) % 1;
  body.updateWorldMatrix(true, false);
  worldToBody.copy(body.matrixWorld).invert();
  for (const [i, { hip, knee, hoof, step }] of legs.entries()) {
    if (jumping) {
      step.position.copy(hoof.position).applyMatrix4(body.matrixWorld);
      step.mode = 'air';
      continue;
    }

    const front = i < 2;
    const cycle = (sheep.gaitPhase + (i === 0 || i === 3 ? 0 : 0.5)) % 1;
    rest.set(hip.position.x, 0, hip.position.z + (front ? 0.065 : -0.065)).applyMatrix4(body.matrixWorld);
    const lift = updateFootstep(step, rest, sheep.velocity, cycle, stride * stepBlend, 0.075 * stepBlend, dt);
    const { x, z } = step.position;
    const ground = terrain?.getHeightAt(x, z) ?? 0;
    hoof.position.set(x, ground, z).applyMatrix4(worldToBody);
    hoof.position.y += HOOF_HEIGHT + lift;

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
