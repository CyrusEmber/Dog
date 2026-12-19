import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, saturate } from '../core/math.js';
import { updateFootstep } from './footstep.js';
import { HOOF_HEIGHT } from './sheep-model.js';
import { groundBarrierFilter, limitBarrierTurn } from '../world/barrier-contact.js';

const BARK_JUMP_DURATION = 0.15;
const GRAZE_PERIOD = 0.88;
const WALK_PHASES = [0, .5, .25, .75];
const TROT_PHASES = [0, .5, .5, 1];
const RUN_PHASES = [0, .09, .5, .59];
const PHASE_EPSILON = 1e-8;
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

function poseGrazingHead(sheep, terrain, grazing, headPitch, blend, headLift = 0) {
  const { model, position } = sheep;
  const { head, headRest, mouth } = model.userData;
  let headDrop = 0;
  if (grazing) {
    mouth.getWorldPosition(grazingMouth);
    const ground = terrain?.getHeightAt(grazingMouth.x, grazingMouth.z) ?? position.y;
    const reach = head.scale.y * (mouth.position.y * Math.cos(headPitch) - mouth.position.z * Math.sin(headPitch));
    const chew = .04 * (1 + Math.cos(sheep.grazeTime * Math.PI * 2 / GRAZE_PERIOD));
    const targetHeight = (ground - position.y + 0.13) / model.scale.y + chew;
    // 大羊的嘴离身体落脚点更远，坡面上的高差需要额外的上下活动范围。
    const slopeOffset = (ground - position.y) / model.scale.y;
    headDrop = clamp(targetHeight - headRest.y - reach, -0.65 + Math.min(0, slopeOffset),
      -0.14 + Math.max(0, slopeOffset));
  }
  head.position.y = lerp(head.position.y, headRest.y + headDrop + headLift, blend);
  // 低头时向前探出胸毛，让嘴而非额头接触草地。
  head.position.z = lerp(head.position.z, headRest.z + (grazing ? .43 : 0), blend);
}

function animateEarsAndTail(sheep, dt, watching, bounce, speed) {
  const { ears, tail } = sheep.model.userData;
  sheep.idleTime = (sheep.idleTime ?? 0) + dt;
  const t = sheep.idleTime + (sheep.id ?? 0) * 1.73;
  const stride = saturate(speed / 4);
  const flick = Math.max(0, Math.sin(t * 1.85)) ** 32;
  const perk = (watching ? .38 : 0) + (bounce - .5) * stride * .28;
  ears[0].rotation.z = damp(ears[0].rotation.z, perk + flick * .27, 24, dt);
  ears[1].rotation.z = damp(ears[1].rotation.z, -perk - flick * .12, 24, dt);
  tail.rotation.x = damp(tail.rotation.x, stride * (.28 + bounce * .38), 22, dt);
  tail.rotation.z = (.07 + stride * .22) * Math.sin(t * 5 + 2 * Math.sin(t));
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
  sheep.idleTime = 0;
  for (const part of [...sheep.model.userData.ears, sheep.model.userData.tail]) part.rotation.set(0, 0, 0);
  sheep.barkJump = 0;
  sheep.gaitPhase = null;
  sheep.animationSpeed = null;
  sheep.animationYaw = null;
  sheep.turnLean = 0;
  sheep.pushLean = 0;
  sheep.motionHeading = null;
  sheep.pivotHeading = null;
  sheep.gateHeading = null;
  head.rotation.y = head.rotation.z = 0;
  torso.position.y = 0;
  body.position.y = 0;
  body.rotation.set(0, 0, 0);
  for (const { hoof, step } of legs) {
    hoof.quaternion.identity();
    step.mode = 'reset';
  }
}

export function updateSheepAnimation(sheep, terrain, dt, barriers, limitTurn, remote = false, ridden = false) {
  const model = sheep.model;
  const { legs, head, body, torso } = model.userData;
  
  const { x, z } = sheep.velocity;
  const { x: pushX = 0, z: pushZ = 0 } = sheep.contactStep ?? {};
  const speed = Math.hypot(x, z);
  const oldSpeed = sheep.animationSpeed ?? speed;
  const oldModelYaw = sheep.animationYaw ?? model.rotation.y;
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
  const elapsed = Math.max(dt, .001);
  const turned = model.rotation.y - oldModelYaw;
  const turnRate = Math.atan2(Math.sin(turned), Math.cos(turned)) / elapsed;
  const lean = clamp(turnRate * .016, -.055, .055) * saturate(speed / 3);
  const braking = clamp((oldSpeed - speed) / elapsed / 20, 0, 1);
  // The rider's support surface follows the body's height but assumes a level back.
  sheep.turnLean = ridden ? 0 : damp(sheep.turnLean ?? 0, -lean, 10, dt);
  sheep.pushLean = damp(sheep.pushLean ?? 0, -clamp(lateralPush * .16, -.16, .16), pushed ? 18 : 10, dt);
  body.rotation.z = clamp(sheep.pushLean + sheep.turnLean, -.16, .16);
  body.rotation.x = ridden ? 0 : damp(body.rotation.x, braking * .052, 12, dt);
  sheep.animationSpeed = speed;
  sheep.animationYaw = model.rotation.y;
  
  const vigilance = sheep.behavior.vigilance ?? 0;
  const watching = sheep.state === 'alert' || vigilance > .1;
  const grazing = sheep.state === 'graze' && !moving && !watching && !(sheep.behavior.mealAlert > 0);
  const previousGrazeTime = sheep.grazeTime ?? 0;
  sheep.grazeTime = grazing ? previousGrazeTime + dt : 0;
  const cycle = sheep.grazeTime / GRAZE_PERIOD;
  // A short sideways tug after the bite, then two smaller chewing motions.
  // Leave the mouth at its original contact height at the bottom of the dip.
  const pull = grazing ? Math.max(0, Math.sin((cycle - .5) * Math.PI * 2)) : 0;
  const chew = pull * Math.sin(cycle * Math.PI * 8 + (sheep.id ?? 0));
  head.rotation.z = damp(head.rotation.z, (sheep.id % 2 ? .075 : -.075) * pull + .04 * chew, 17, dt);
  const nod = Math.sin((sheep.gaitPhase ?? 0) * Math.PI * 4) * .06 * saturate(speed / 4);
  const headPitch = watching ? -.12 - .16 * vigilance : grazing ? grazeHeadPitch(cycle) - .072 * pull + .035 * chew : nod;
  head.rotation.x = damp(head.rotation.x, headPitch, 8, dt);
  poseGrazingHead(sheep, terrain, grazing, headPitch, 1 - Math.exp(-8 * dt), watching ? .055 * vigilance : 0);

  const crouchTarget = sheep.state === 'flee' ? -0.08 : 0;
  torso.position.y = damp(torso.position.y, crouchTarget, 10, dt);
  const wasJumping = (sheep.barkJump ?? 0) > 0;
  sheep.barkJump = Math.max(0, (sheep.barkJump ?? 0) - dt);
  const jumping = sheep.barkJump > 0;
  const pushBlend = saturate(pushSpeed / Math.max(speed, .1));
  const trot = lerp(saturate((speed - 1.7) / 1.35), 1, pushBlend);
  const run = saturate((speed - 4.15) / 2.1) * (1 - pushBlend);
  const stancePortion = lerp(.76, .5, trot);
  const naturalStride = lerp(lerp(.68, 1.02, trot) + .4 * run, .42, pushBlend) * model.scale.y;
  // A small lamb at the remote frame limit still needs a sample of each half-cycle.
  const stride = Math.max(naturalStride, speed * dt / .45);
  const stepBlend = saturate(speed);
  const phaseStep = speed * dt / stride;
  // 从站定开始侧移时，先抬受推方向的前蹄，另一只前蹄继续支撑。
  const pushPhase = lateralPush < -.05 ? .5 : 0;
  // A fast remote start reaches mid-stance so the first planted hoof lifts promptly.
  const firstPhase = pushed ? pushPhase + phaseStep : lerp(phaseStep, .3, trot);
  const previousPhase = sheep.gaitPhase;
  const nextPhase = previousPhase == null ? firstPhase : previousPhase + phaseStep;
  sheep.gaitPhase = jumping || !moving ? null : nextPhase % 1;
  const bounce = .5 - .5 * Math.cos((sheep.gaitPhase ?? 0) * Math.PI * 4);
  animateEarsAndTail(sheep, dt, watching, bounce, speed);
  const bob = bounce * lerp(.012, .048, run) * saturate(speed / 1.5) * (1 - pushBlend);
  body.position.y = wasJumping ? Math.sin(sheep.barkJump / BARK_JUMP_DURATION * Math.PI) * .12
    : damp(body.position.y, bob, 20, dt);
  body.updateWorldMatrix(true, false);
  worldToBody.copy(body.matrixWorld).invert();
  for (const [i, { hip, knee, hoof, upperLength, lowerLength, step }] of legs.entries()) {
    if (jumping) {
      step.position.copy(hoof.position).applyMatrix4(body.matrixWorld);
      step.mode = 'air';
      continue;
    }

    const front = i < 2;
    const offset = lerp(lerp(WALK_PHASES[i], TROT_PHASES[i], trot), RUN_PHASES[i], run);
    const legPhase = (moving ? nextPhase : 0) + offset + PHASE_EPSILON;
    const phase = legPhase % 1;
    // The foot solver uses half a cycle for stance. Walking holds each hoof down for longer.
    const cycle = phase < stancePortion ? .5 * phase / stancePortion
      : .5 + .5 * (phase - stancePortion) / (1 - stancePortion);
    if (moving && previousPhase != null && step.mode === 'stance' && phase < stancePortion &&
        Math.floor(legPhase) > Math.floor(previousPhase + step.phaseOffset + PHASE_EPSILON)) {
      // If both frames landed in stance, still commit the swing that occurred between them.
      step.mode = 'swing';
    }
    step.phaseOffset = offset;
    rest.set(hip.position.x, 0, hip.position.z).applyMatrix4(body.matrixWorld);
    const lift = updateFootstep(step, rest, sheep.velocity, cycle, 2 * stancePortion * stride * stepBlend,
      lerp(.075, .12, run) * stepBlend, dt);
    const { x, z } = step.position;
    const ground = terrain?.getHeightAt(x, z) ?? 0;
    hoof.position.set(x, ground + (HOOF_HEIGHT + lift) * model.scale.y, z).applyMatrix4(worldToBody);
    hoof.quaternion.copy(body.quaternion).invert();

    // 用两段腿连接髋与蹄，支撑和抬蹄时都保留膝关节。
    direction.copy(hoof.position).sub(hip.position);
    const distance = Math.max(direction.length(), 0.001);
    const scale = Math.max(1, (distance + 0.001) / (upperLength + lowerLength));
    const upper = upperLength * scale;
    const lower = lowerLength * scale;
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
