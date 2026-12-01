import { Vector3 } from 'three';
import { smoothstep } from '../core/math.js';

export function createFootstep() {
  return { position: new Vector3(), takeoff: new Vector3(), mode: 'reset' };
}

// 保存世界坐标下的落脚点。只有摆动的脚会追随新的行进方向。
export function updateFootstep(step, rest, velocity, cycle, stride, lift, dt) {
  const speed = Math.hypot(velocity.x, velocity.z);
  if (step.mode === 'reset') {
    step.position.copy(rest);
    step.mode = 'rest';
  }
  if (step.mode === 'air') {
    step.mode = 'rest';
    return 0;
  }
  if (speed < 0.1) {
    step.position.lerp(rest, 1 - Math.exp(-16 * dt));
    step.mode = 'rest';
    return 0;
  }

  const swinging = cycle >= 0.5;
  if (swinging || step.mode === 'swing') {
    const lead = (0.25 + (swinging ? 1 - cycle : -cycle)) * stride / speed;
    if (swinging) {
      if (step.mode !== 'swing') {
        step.takeoff.copy(step.position);
      }
      const progress = (cycle - 0.5) * 2;
      const blend = smoothstep(0, 1, progress);
      step.position.copy(step.takeoff).lerp(rest, blend);
      step.position.x += velocity.x * lead * blend;
      step.position.z += velocity.z * lead * blend;
      step.mode = 'swing';
      return Math.sin(progress * Math.PI) * lift;
    }
    step.position.set(rest.x + velocity.x * lead, rest.y, rest.z + velocity.z * lead);
  }
  step.mode = 'stance';
  return 0;
}
