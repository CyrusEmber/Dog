import { Vector3 } from 'three';

const BARK_DURATION = 0.55;

export function createHUD(context) {
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;top:16px;right:16px;background:rgba(0,0,0,.7);' +
    'color:#fff;font:16px monospace;padding:8px 14px;border-radius:6px;pointer-events:none';
  document.body.appendChild(el);

  const bark = document.createElement('div');
  bark.className = 'bark-cue';
  bark.setAttribute('aria-hidden', 'true');
  bark.hidden = true;
  document.body.appendChild(bark);
  const mouthPosition = new Vector3();
  let barkTime = 0;
  context.events.on('dog:bark', () => { barkTime = BARK_DURATION; });

  return {
    update(dt) {
      const { timeLeft, sheepInPen, totalSheep } = context.flow.getState();
      el.textContent = `🕐 ${Math.ceil(timeLeft)}s   🐑 ${sheepInPen}/${totalSheep}`;

      if (barkTime <= 0) return;
      barkTime = Math.max(0, barkTime - dt);
      context.camera.updateMatrixWorld();
      context.dog.mouth.getWorldPosition(mouthPosition).project(context.camera);
      bark.hidden = barkTime === 0 || Math.abs(mouthPosition.z) > 1;
      if (bark.hidden) return;

      const progress = 1 - barkTime / BARK_DURATION;
      const x = (mouthPosition.x + 1) * window.innerWidth / 2;
      const y = (1 - mouthPosition.y) * window.innerHeight / 2;
      bark.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${0.55 + progress})`;
      bark.style.opacity = Math.min(1, (1 - progress) * 2);
    }
  };
}
