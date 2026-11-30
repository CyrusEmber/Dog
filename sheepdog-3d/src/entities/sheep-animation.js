import { damp } from '../core/math.js';

export function updateSheepAnimation(sheep, dt) {
  const model = sheep.model;
  const legs = model.userData.legs;
  const head = model.userData.head;
  const body = model.userData.body;
  
  if (!legs || !head || !body) return;
  
  const speed = sheep.velocity.length();
  sheep.animTime = (sheep.animTime || 0) + dt * speed * 3;
  
  // 四腿摆动
  if (speed > 0.1) {
    for (let i = 0; i < 4; i++) {
      const offset = i % 2 === 0 ? 0 : Math.PI;
      legs[i].rotation.x = Math.sin(sheep.animTime * 2.5 + offset) * 0.4 * Math.min(speed / 3, 1);
    }
  } else {
    for (let i = 0; i < 4; i++) {
      legs[i].rotation.x = damp(legs[i].rotation.x, 0, 8, dt);
    }
  }
  
  // 头部跟随移动方向
  if (speed > 0.1) {
    const targetYaw = Math.atan2(sheep.velocity.x, sheep.velocity.z) - model.rotation.y;
    head.rotation.y = damp(head.rotation.y, targetYaw * 0.3, 8, dt);
  } else {
    head.rotation.y = damp(head.rotation.y, 0, 5, dt);
  }
  
  // 状态动画
  if (sheep.state === 'flee') {
    // 惊逃下蹲
    body.position.y = damp(body.position.y, -0.08, 10, dt);
  } else if (sheep.state === 'graze') {
    // 吃草低头（只在 graze 状态累加时间）
    sheep.grazeTime = (sheep.grazeTime || 0) + dt;
    head.rotation.x = Math.sin(sheep.grazeTime * 0.5) * 0.3 - 0.4;
  } else {
    body.position.y = damp(body.position.y, 0, 8, dt);
    head.rotation.x = damp(head.rotation.x, 0, 6, dt);
  }
  
  // 吠叫惊跳
  if (sheep.barkJump && sheep.barkJump > 0) {
    sheep.barkJump -= dt;
    const t = Math.max(0, sheep.barkJump) / 0.15;
    body.position.y = Math.sin(t * Math.PI) * 0.12;
  }
}

export function triggerBarkJump(sheep) {
  sheep.barkJump = 0.15;
  sheep.grazeTime = 0;
}
