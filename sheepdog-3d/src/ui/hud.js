import { Vector3 } from 'three';

const BARK_DURATION = 0.25;

export function createHUD(context) {
  const { camera, dog, events, flow } = context;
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
    <div id="hud-bark-cue" class="bark-cue" aria-hidden="true" hidden>
      <svg viewBox="0 0 60 48">
        <path d="M13 16 C17 11 24 5 30 3 Q34 2 33 5 C29 10 23 14 15 18 Q12 19 13 16 Z" />
        <path d="M20 23 C31 20 45 19 54 20 Q59 21 56 24 C47 28 33 28 21 26 Q17 25 20 23 Z" />
        <path d="M12 32 C17 33 25 36 29 40 Q31 44 27 43 C21 42 15 38 11 34 Q9 32 12 32 Z" />
      </svg>
    </div>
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
  const mouth = dog.mouth;
  const mouthPosition = new Vector3();
  const forwardPosition = new Vector3();
  let barkTime = 0;
  events?.on('dog:bark', ({ dog: source } = {}) => {
    if (source === dog && mouth && camera && flow.getState().state === 'playing' && !context.settings?.panel.open) {
      barkTime = BARK_DURATION;
    }
  });
  events?.on('game:reset', () => { barkTime = 0; });

  return {
    update(dt) {
      const { state, sheepInPen, timeLeft, totalSheep } = flow.getState();
      const hidden = state !== 'playing' || !!context.settings?.panel.open;
      if (root.hidden !== hidden) root.hidden = hidden;
      if (barkTime > 0) barkTime = hidden ? 0 : Math.max(0, barkTime - dt);
      if (barkTime === 0 && !bark.hidden) bark.hidden = true;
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

      if (barkTime <= 0) return;
      camera.updateMatrixWorld();
      mouth.updateWorldMatrix(true, false);
      mouthPosition.setFromMatrixPosition(mouth.matrixWorld).project(camera);
      const hideBark = !(Math.abs(mouthPosition.z) <= 1);
      if (bark.hidden !== hideBark) bark.hidden = hideBark;
      if (hideBark) return;

      forwardPosition.set(0, 0, 0.65).applyMatrix4(mouth.matrixWorld).project(camera);
      const halfWidth = window.innerWidth * 0.5;
      const halfHeight = window.innerHeight * 0.5;
      const dx = (forwardPosition.x - mouthPosition.x) * halfWidth;
      const dy = (mouthPosition.y - forwardPosition.y) * halfHeight;
      // Lift the cue above the dog's head when the camera is looking along the muzzle.
      const lift = Math.max(0, halfHeight * 0.024 - dy * 0.75 - Math.abs(dx));
      const angle = Math.atan2(Math.min(-halfHeight * 0.068, dy - halfHeight * 0.028), dx);
      const x = (mouthPosition.x + 1) * halfWidth;
      const y = (1 - mouthPosition.y) * halfHeight - lift;
      const progress = 1 - barkTime / BARK_DURATION;
      const expansion = 1 - (1 - progress) ** 3;
      bark.style.transform = `translate(${x}px, ${y}px) translateY(-50%) rotate(${angle}rad) translateX(${14 + 17 * expansion}%) scale(${0.68 + 0.42 * expansion})`;
      bark.style.opacity = Math.min(1, (1 - progress) * 2.25);
    }
  };
}
