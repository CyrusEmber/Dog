import { Vector3 } from 'three';

const BARK_DURATION = 0.55;

export function createHUD(context) {
  const { flow } = context;
  const root = document.createElement('div');
  root.id = 'game-hud';
  root.hidden = true;
  root.innerHTML = `
    <div class="hud-score-group">
      <div id="hud-score" class="hud-surface hud-info">
        <span class="hud-label">已归圈</span>
        <span class="hud-count hud-value">
          <span id="hud-count"></span><span class="hud-total">/ <span id="hud-total"></span></span>
        </span>
      </div>
      <div id="hud-gain" class="hud-surface hud-value" aria-hidden="true" hidden></div>
    </div>
    <div id="hud-timer" class="hud-surface hud-info">
      <span class="hud-label">剩余时间</span>
      <span id="hud-time" class="hud-value"></span>
    </div>
    <div id="hud-move">
      <div class="hud-wasd"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div>
      <span class="hud-surface hud-move-label">移动</span>
    </div>
    <div id="hud-bark">
      <div id="hud-cooldown" class="hud-surface" hidden>
        <span id="hud-cooldown-time" class="hud-value"></span><span>秒</span>
      </div>
      <div class="hud-surface hud-action"><kbd>E</kbd><span>吠叫</span></div>
    </div>
    <div id="hud-bark-cue" class="bark-cue" aria-hidden="true" hidden></div>
  `;

  const count = root.querySelector('#hud-count');
  const total = root.querySelector('#hud-total');
  const gain = root.querySelector('#hud-gain');
  const time = root.querySelector('#hud-time');
  const cooldown = root.querySelector('#hud-cooldown');
  const cooldownTime = root.querySelector('#hud-cooldown-time');
  const initial = flow.getState();
  let shownCount = initial.sheepInPen;
  let shownTotal = initial.totalSheep;
  let shownSeconds;
  let shownCooldown = 0;
  let gainLeft = 0;
  let gainOpacity = 1;
  count.textContent = shownCount;
  total.textContent = shownTotal;
  document.body.appendChild(root);

  const bark = root.querySelector('#hud-bark-cue');
  const mouthPosition = new Vector3();
  let barkTime = 0;
  context.events?.on('dog:bark', () => { barkTime = BARK_DURATION; });

  return {
    update(dt) {
      const { state, sheepInPen, timeLeft, totalSheep } = flow.getState();
      const hidden = state !== 'playing' || !!context.settings?.panel.open;
      if (root.hidden !== hidden) root.hidden = hidden;
      if (hidden) return;

      if (totalSheep !== shownTotal) {
        shownTotal = totalSheep;
        total.textContent = totalSheep;
      }
      if (sheepInPen !== shownCount) {
        const added = sheepInPen - shownCount;
        if (added > 0) {
          const feedback = `+${added}`;
          if (gain.textContent !== feedback) gain.textContent = feedback;
          gainLeft = 1;
        }
        shownCount = sheepInPen;
        count.textContent = sheepInPen;
      } else if (gainLeft > 0) {
        gainLeft -= dt;
      }
      const hideGain = gainLeft <= 0;
      if (gain.hidden !== hideGain) gain.hidden = hideGain;
      if (!hideGain) {
        const opacity = Math.min(1, gainLeft / 0.22);
        if (opacity !== gainOpacity) {
          gainOpacity = opacity;
          gain.style.setProperty('--hud-gain-opacity', opacity);
        }
      }

      const seconds = Math.ceil(timeLeft);
      if (seconds !== shownSeconds) {
        const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
        const remainder = String(seconds % 60).padStart(2, '0');
        time.textContent = `${minutes}:${remainder}`;
        if ((seconds <= 10) !== (shownSeconds <= 10)) {
          time.classList.toggle('is-urgent', seconds <= 10);
        }
        shownSeconds = seconds;
      }

      const tenths = Math.ceil((context.dog.barkCooldownRemaining ?? 0) * 10);
      if (tenths !== shownCooldown) {
        const hideCooldown = tenths === 0;
        if (cooldown.hidden !== hideCooldown) cooldown.hidden = hideCooldown;
        if (!hideCooldown) cooldownTime.textContent = (tenths / 10).toFixed(1);
        shownCooldown = tenths;
      }

      if (barkTime <= 0 || !context.camera || !context.dog.mouth) return;
      barkTime = Math.max(0, barkTime - dt);
      context.camera.updateMatrixWorld();
      context.dog.mouth.getWorldPosition(mouthPosition).project(context.camera);
      const hideBark = barkTime === 0 || Math.abs(mouthPosition.z) > 1;
      if (bark.hidden !== hideBark) bark.hidden = hideBark;
      if (bark.hidden) return;

      const progress = 1 - barkTime / BARK_DURATION;
      const x = (mouthPosition.x + 1) * window.innerWidth / 2;
      const y = (1 - mouthPosition.y) * window.innerHeight / 2;
      bark.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${0.55 + progress})`;
      bark.style.opacity = Math.min(1, (1 - progress) * 2);
    }
  };
}
