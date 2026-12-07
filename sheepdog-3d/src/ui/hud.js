import { Vector3 } from 'three';
import { PARTY_PHASES } from '../game/party.js';

const BARK_DURATION = 0.25;

function createPartyHUD(root, context) {
  const phase = document.createElement('div');
  phase.className = 'hud-phase hud-surface';
  root.appendChild(phase);
  const marker = document.createElement('span');
  marker.className = 'hud-player hud-player-2';
  marker.textContent = '最后一只羊';
  marker.hidden = true;
  root.appendChild(marker);
  let wrongUntil = 0;
  context.events.on('sheep:wrong-pen', () => { wrongUntil = context.time.t + 1.8; });
  const projected = new context.THREE.Vector3();
  return function updatePartyHUD(count, total) {
    const label = context.time.t < wrongUntil ? '颜色不匹配，请赶往另一侧羊圈'
      : [PARTY_PHASES[context.party.phase], context.objective].filter(Boolean).join(' · ');
    if (phase.textContent !== label) phase.textContent = label;
    const sheep = total - count === 1 && context.sheep.list.find(sheep => sheep.state !== 'penned');
    marker.hidden = !sheep;
    if (!sheep) return;
    const { camera } = context;
    camera.updateMatrixWorld();
    projected.copy(sheep.position);
    projected.y += 1.4;
    projected.applyMatrix4(camera.matrixWorldInverse);
    const behind = projected.z >= 0;
    projected.z = Math.min(projected.z, -camera.near);
    projected.applyMatrix4(camera.projectionMatrix);
    const { x } = projected;
    const y = behind && !x && !projected.y ? -1 : projected.y;
    const extent = Math.max(behind ? 0 : 1, Math.abs(x) / .82, Math.abs(y) / .73);
    marker.style.left = `${50 + x / extent * 50}%`;
    marker.style.top = `${50 - y / extent * 50}%`;
    marker.classList.toggle('offscreen', behind || extent > 1);
    marker.style.setProperty('--bearing', `${Math.atan2(x, y)}rad`);
  };
}

function createCoopHUD(root, context) {
  const { THREE, camera, dogs, gamepad } = context;
  const point = new THREE.Vector3();
  const screenPositions = dogs.map(() => ({ x: 0, y: 0 }));
  const markers = dogs.map((_, index) => {
    const marker = document.createElement('span');
    marker.className = `hud-player hud-player-${index + 1}`;
    marker.textContent = `${index + 1}P`;
    root.appendChild(marker);
    return marker;
  });
  const help = document.createElement('div');
  help.className = 'hud-coop-help hud-surface';
  help.textContent = '2P 手柄 · 左摇杆移动 · A 跳跃 · B 吠叫 · RT 冲刺';
  root.appendChild(help);
  const waiting = document.createElement('div');
  waiting.className = 'hud-coop-waiting hud-surface';
  waiting.setAttribute('role', 'status');
  waiting.textContent = '等待 2P：连接标准手柄并按任意键';
  root.appendChild(waiting);

  return function updateCoopHUD() {
    if (waiting.hidden !== gamepad.connected) waiting.hidden = gamepad.connected;
    camera.updateMatrixWorld();
    for (const [index, marker] of markers.entries()) {
      point.copy(dogs[index].position);
      point.y += 1.15;
      point.applyMatrix4(camera.matrixWorldInverse);
      const behind = point.z >= 0;
      point.z = Math.min(point.z, -camera.near);
      point.applyMatrix4(camera.projectionMatrix);
      const x = point.x;
      const y = behind && x === 0 && point.y === 0 ? -1 : point.y;
      const extent = Math.max(behind ? 0 : 1, Math.abs(x) / 0.88, Math.abs(y) / 0.76);
      const screen = screenPositions[index];
      screen.x = 50 + x / extent * 50;
      screen.y = 50 - y / extent * 50;
      marker.style.left = `${screen.x}%`;
      marker.style.top = `${screen.y}%`;
      marker.classList.toggle('offscreen', behind || extent > 1);
      marker.style.setProperty('--bearing', `${Math.atan2(x, y)}rad`);
    }
    const [first, second] = screenPositions;
    const overlap = Math.abs(first.x - second.x) * (window.innerWidth / 100) < 36 &&
      Math.abs(first.y - second.y) * (window.innerHeight / 100) < 21;
    const offset = first.y <= second.y ? -22 : 22;
    markers[0].style.marginTop = overlap ? `${offset}px` : '';
  };
}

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
  const updateCoopHUD = context.gamepad ? createCoopHUD(root, context) : null;
  const updatePartyHUD = context.party ? createPartyHUD(root, context) : null;
  let debug;
  if (context.network && new URLSearchParams(location.search).has('netdebug')) {
    debug = document.createElement('pre');
    debug.className = 'hud-net-debug hud-surface';
    root.appendChild(debug);
  }
  let debugElapsed = 0;
  let lastMetrics = { received: 0, bytes: 0 };
  document.body.appendChild(root);

  const bark = root.querySelector('#hud-bark-cue');
  const mouth = dog.mouth;
  const mouthPosition = new Vector3();
  const forwardPosition = new Vector3();
  let barkTime = 0;
  events?.on('dog:bark', ({ dogId } = {}) => {
    if (dogId != null && dogId === dog.id && mouth && camera && flow.getState().state === 'playing' && !context.settings?.panel.open) {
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
      updateCoopHUD?.();
      updatePartyHUD?.(sheepInPen, totalSheep);
      if (debug) {
        debugElapsed += dt;
        if (debugElapsed >= .5) {
          const metrics = context.network.metrics();
          debug.textContent = `RTT ${metrics.rtt} ms · ${Math.round((metrics.received - lastMetrics.received) / debugElapsed)} 帧/s\n` +
            `${Math.round((metrics.bytes - lastMetrics.bytes) / debugElapsed)} B/s · 插值 ${Math.round(metrics.delay)} ms · 丢弃 ${metrics.dropped}`;
          lastMetrics = metrics;
          debugElapsed = 0;
        }
      }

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
