import { Vector3 } from 'three';
import { PARTY_PHASES } from '../game/party.js';
import { BARK_COOLDOWN, barkProfile, barkStageForHold, BARK_CHARGE_TIME, BARK_INHALE_DELAY, BARK_MAX_STAGE } from '../entities/bark.js';
import { createNavigation } from './hud-navigation.js';
import { createTutorialHUD } from './tutorial-hud.js';
import { createPastureEffects } from './pasture-effects.js';
import { ENTRY_WINDOW } from '../game/pasture-feedback.js';
import { controls, watch, sheepFace, flag } from './hud-art.js';

const LIGHT_BARK_HOLD = 0.19;
const LIGHT_BARK_FADE = 0.17;
const FULL_BARK_DURATION = 0.44;

function createPartyHUD(root, context) {
  const phase = document.createElement('div');
  phase.className = 'hud-phase hud-surface';
  phase.innerHTML = flag + '<span></span>';
  const caption = phase.querySelector('span');
  root.appendChild(phase);
  const marker = document.createElement('span');
  marker.className = 'hud-player hud-last-ewe';
  marker.setAttribute('role', 'img');
  marker.setAttribute('aria-label', '最后一只羊');
  marker.innerHTML = sheepFace;
  marker.hidden = true;
  root.appendChild(marker);
  let remaining = 0, shownPhase = -1, wrong = false;
  function show(text, seconds, error = false) {
    remaining = seconds;
    caption.textContent = text;
    wrong = error;
    phase.classList.toggle('wrong', wrong);
    phase.hidden = false;
  }
  context.events.on('game:reset', () => { shownPhase = -1; remaining = 0; wrong = false; });
  context.events.on('sheep:wrong-pen', () => show('换到同色羊圈', 1.8, true));
  const projected = new context.THREE.Vector3();
  return function updatePartyHUD(count, total, dt) {
    remaining -= dt;
    const stage = context.party.phase;
    if (remaining <= 0 && !phase.hidden) {
      phase.hidden = true;
      wrong = false;
    }
    if (!wrong && stage !== shownPhase) {
      const opening = shownPhase === -1;
      show(opening && context.objective ? context.objective : PARTY_PHASES[stage], opening ? 3.8 : 1.85);
      shownPhase = stage;
    }
    const sheep = total - count === 1 && context.sheep.list.find(sheep => sheep.state !== 'penned');
    marker.hidden = !sheep;
    if (!sheep) return;
    const { camera } = context;
    camera.updateMatrixWorld();
    projected.copy(sheep.position);
    projected.y += Math.max(1.4, (sheep.model?.userData.footprint.height ?? 0) + 0.25);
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
  help.textContent = '2P　左摇杆 移动　A 跳跃　B 吠叫　RT 冲刺';
  let helpLeft = 4;
  root.appendChild(help);
  const waiting = document.createElement('div');
  waiting.className = 'hud-coop-waiting hud-surface';
  waiting.setAttribute('role', 'status');
  waiting.textContent = '等待 2P：连接标准手柄并按任意键';
  root.appendChild(waiting);

  return function updateCoopHUD(dt) {
    helpLeft = gamepad.connected ? Math.max(0, helpLeft - dt) : 4;
    const hide = !gamepad.connected || helpLeft === 0;
    if (help.hidden !== hide) help.hidden = hide;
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
      <div id="hud-score" class="hud-plaque">
        ${sheepFace}
        <div class="hud-progress">
          <div class="hud-tally">
            <span class="hud-sr">已归圈</span>
            <span class="hud-count hud-value"><span id="hud-count"></span><span class="hud-total"> / <span id="hud-total"></span></span></span>
          </div>
          <div class="hud-track" aria-hidden="true"><div id="hud-progress-fill"></div></div>
        </div>
      </div>
      <div id="hud-gain" class="hud-surface hud-value" aria-hidden="true" hidden></div>
    </div>
    <div id="hud-compass" role="img" aria-label="镜头方向罗盘，菱形指向羊圈入口">
      <canvas id="hud-bearings"></canvas>
    </div>
    <div class="hud-navigation">
      <div id="hud-map" role="img" aria-label="牧场地图，北朝上。深色圆点为自己，金色箭头指示镜头方向，青色为队友，白色或分色圆点为未归圈的羊，菱形为羊圈">
        <canvas id="hud-field"></canvas>
        <canvas id="hud-markers"></canvas>
        <span class="hud-north" aria-hidden="true">N</span>
      </div>
      <div id="hud-timer" class="hud-plaque" role="timer" aria-label="剩余时间">
        ${watch}
        <span id="hud-time" class="hud-value"></span>
      </div>
    </div>
    ${controls}
    <div id="hud-bark-cue" class="bark-cue" aria-hidden="true" hidden>
      <svg viewBox="0 0 60 48">
        <g id="hud-bark-burst" class="burst">
          <path d="M13 16 C17 11 24 5 30 3 Q34 2 33 5 C29 10 23 14 15 18 Q12 19 13 16 Z" />
          <path d="M20 23 C31 20 45 19 54 20 Q59 21 56 24 C47 28 33 28 21 26 Q17 25 20 23 Z" />
          <path d="M12 32 C17 33 25 36 29 40 Q31 44 27 43 C21 42 15 38 11 34 Q9 32 12 32 Z" />
          <path class="echo" d="M56 10 Q53 6 58 6 C69 13 71 32 60 41 Q55 44 57 39 Q67 24 56 10Z"/>
          <path class="echo outer" d="M65 4 Q63 0 68 1 C83 13 83 34 70 46 Q64 49 67 44 Q80 24 65 4Z"/>
        </g>
        <g id="hud-bark-inhale" class="inhale">
          <path d="M49 10 Q35 9 21 18 M56 23 Q35 22 14 23 M47 36 Q34 36 22 29"/>
        </g>
      </svg>
    </div>
  `;

  const count = root.querySelector('#hud-count');
  const total = root.querySelector('#hud-total');
  const progress = root.querySelector('#hud-progress-fill');
  const updateNavigation = createNavigation(root, context);
  const gain = root.querySelector('#hud-gain');
  const time = root.querySelector('#hud-time');
  const action = root.querySelector('#hud-bark');
  const label = root.querySelector('#hud-bark-label');
  const hint = root.querySelector('#hud-bark-hint');
  const meter = root.querySelector('#hud-bark-meter');
  const range = root.querySelector('#hud-range');
  const hand = root.querySelector('#hud-hand');
  const walk = root.querySelector('#hud-walk');
  const sprint = root.querySelector('#hud-sprint');
  const jump = root.querySelector('#hud-jump');
  const key = root.querySelector('#hud-bark-key');
  const initial = flow.getState();
  let shownCount = initial.sheepInPen;
  let shownTotal = initial.totalSheep;
  let shownSeconds;
  let shownMode = 'idle';
  let shownPower = 0, recovering = false;
  let walking = false, running = false, airborne = false;
  let gainLeft = 0;
  let streak = 0;
  let gainOpacity = 1;
  count.textContent = shownCount;
  total.textContent = shownTotal;
  function updateProgress() {
    progress.style.width = shownTotal ? `${100 * shownCount / shownTotal}%` : '0%';
  }
  updateProgress();
  const updateCoopHUD = context.gamepad ? createCoopHUD(root, context) : null;
  const updatePartyHUD = context.party && !context.tutorial ? createPartyHUD(root, context) : null;
  const updateLesson = context.tutorial && createTutorialHUD(root, context);
  const updateEffects = context.pastureFeedback && createPastureEffects(root, context);
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const plaque = root.querySelector('#hud-score');
  let pop, keyPress, landing;
  events?.on('dog:bark-press', ({ dogId }) => {
    if (dogId !== dog.id || context.settings?.panel.open || flow.state !== 'playing') return;
    keyPress?.cancel();
    keyPress = key.animate?.([
      { background: '#ffc24d', translate: reduced?.matches ? 'none' : '0 3px' },
      { background: '#fff8df', translate: 'none' }
    ], { duration: 145, easing: 'ease-out' });
  });
  function updateMovement() {
    const air = dog.onGround === false && !dog.ridingSheep;
    const moving = !air && dog.speed > .12;
    const fast = !!(moving && dog.sprinting);
    if (walking !== moving) walk.classList.toggle('active', walking = moving);
    if (running !== fast) sprint.classList.toggle('active', running = fast);
    if (airborne !== air) {
      jump.classList.toggle('active', airborne = air);
      landing?.cancel();
      if (!air && !reduced?.matches) landing = jump.animate?.([
        { transform: 'scale(1.12,.78)' }, { transform: 'scale(.94,1.07)' }, { transform: 'none' }
      ], { duration: 215 });
    }
  }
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
  const burst = root.querySelector('#hud-bark-burst');
  const inhale = root.querySelector('#hud-bark-inhale');
  const mouth = dog.mouth;
  const mouthPosition = new Vector3();
  const forwardPosition = new Vector3();
  let barkTime = 0;
  let cueStage = 0;
  let lightOpacity = 0;
  let lightImpulse = 0;
  let lightPulse = 0;
  function clearBarkCue() {
    barkTime = lightOpacity = lightImpulse = lightPulse = 0;
  }
  events?.on('dog:bark', ({ dogId, remote, stage = 0 } = {}) => {
    if (!remote && dogId != null && dogId === dog.id && flow.getState().state === 'playing' && !context.settings?.panel.open) {
      if (stage !== cueStage) {
        bark.classList.toggle('echoing', stage >= 2);
        bark.classList.toggle('loud', stage === BARK_MAX_STAGE);
        action.classList.toggle('loud', stage === BARK_MAX_STAGE);
        cueStage = stage;
      }
      if (stage === BARK_MAX_STAGE) {
        clearBarkCue();
        barkTime = FULL_BARK_DURATION;
      } else {
        barkTime = LIGHT_BARK_HOLD + LIGHT_BARK_FADE;
        lightImpulse = 1;
      }
    }
  });
  events?.on('game:reset', () => {
    clearBarkCue();
    gainLeft = 0;
    pop?.cancel();
    keyPress?.cancel();
    landing?.cancel();
    if (airborne) jump.classList.toggle('active', airborne = false);
  });

  return {
    update(dt) {
      const { state, sheepInPen, timeLeft, totalSheep } = flow.getState();
      const celebrating = !!context.celebrating;
      const hidden = (state !== 'playing' && !celebrating) || !!context.settings?.panel.open;
      if (root.hidden !== hidden) root.hidden = hidden;
      updateLesson?.(hidden || celebrating);
      updateEffects?.(dt, hidden);
      if (hidden) {
        clearBarkCue();
        if (!bark.hidden) bark.hidden = true;
        return;
      }
      barkTime = Math.max(0, barkTime - dt);
      if (!celebrating) {
        updateNavigation?.();
        updateMovement();
        updateCoopHUD?.(dt);
        updatePartyHUD?.(sheepInPen, totalSheep, dt);
      }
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

      const progressChanged = totalSheep !== shownTotal || sheepInPen !== shownCount;
      if (totalSheep !== shownTotal) {
        shownTotal = totalSheep;
        total.textContent = totalSheep;
      }
      if (sheepInPen !== shownCount) {
        const added = sheepInPen - shownCount;
        if (added > 0) {
          streak = gainLeft - dt > 1 - ENTRY_WINDOW ? streak + added : added;
          const feedback = `+${streak}`;
          if (gain.textContent !== feedback) gain.textContent = feedback;
          gainLeft = 1;
          if (!reduced?.matches) {
            pop?.cancel();
            pop = plaque.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.095)', offset: .35 },
              { transform: 'scale(1)' }], { duration: 300, easing: 'ease-out' });
          }
        }
        shownCount = sheepInPen;
        count.textContent = sheepInPen;
      } else if (gainLeft > 0) {
        gainLeft -= dt;
      }
      if (progressChanged) updateProgress();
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
      if (timeLeft !== null && seconds !== shownSeconds) {
        const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
        const remainder = String(seconds % 60).padStart(2, '0');
        time.textContent = `${minutes}:${remainder}`;
        if ((seconds <= 10) !== (shownSeconds <= 10)) {
          time.classList.toggle('is-urgent', seconds <= 10);
        }
        hand.style.transform = `rotate(${-seconds * 6}deg)`;
        shownSeconds = seconds;
      }
      if (celebrating) return;

      const charge = dog.barkCharge ?? 0;
      const held = charge * BARK_CHARGE_TIME;
      const charging = held + 1e-8 >= BARK_INHALE_DELAY;
      const calling = barkTime > 0;
      const fullBark = calling && cueStage === BARK_MAX_STAGE;
      const needsRelease = dog.barkNeedsRelease;
      // Let the portrait settle before the next accepted tap, while the
      // softer world-space stroke finishes fading at the muzzle.
      const voicing = fullBark || barkTime > .12;
      const mode = charging ? 'charging' : voicing ? 'calling' : needsRelease ? 'awaiting-release' : 'idle';
      if (mode !== shownMode) {
        action.classList.toggle('charging', mode === 'charging');
        action.classList.toggle('calling', mode === 'calling');
        shownMode = mode;
      }
      let barkLabel = '吠叫';
      let barkHint = '点按轻叫 · 长按蓄力';
      if (mode === 'charging') {
        const stage = barkStageForHold(held);
        barkLabel = '蓄力中';
        barkHint = `松开 · ${barkProfile(stage).range} 米`;
      } else if (mode === 'calling') {
        barkLabel = cueStage === BARK_MAX_STAGE ? '大叫' : '轻叫';
        barkHint = `${barkProfile(cueStage).range} 米`;
      } else if (mode === 'awaiting-release') {
        barkLabel = '已大叫';
        barkHint = '松开 E 再叫';
      }
      if (label.textContent !== barkLabel) label.textContent = barkLabel;
      if (hint.textContent !== barkHint) hint.textContent = barkHint;
      const cooling = !charging && !needsRelease && dog.barkCooldown > 0;
      if (cooling !== recovering) action.classList.toggle('cooling', recovering = cooling);
      const readout = charging ? `${barkProfile(barkStageForHold(held)).range} 米`
        : fullBark ? barkHint : needsRelease ? '松开 E' : '';
      if (range.hidden !== !readout) range.hidden = !readout;
      if (readout && range.textContent !== readout) range.textContent = readout;
      const power = cooling ? Math.round(100 * (1 - dog.barkCooldown / BARK_COOLDOWN))
        : charging ? Math.round(charge * 100) : needsRelease || fullBark ? 100 : 0;
      if (power !== shownPower) {
        if ((power > 0) !== (shownPower > 0)) meter.classList.toggle('active', power > 0);
        meter.style.setProperty('--power', `${power}%`);
        shownPower = power;
      }

      if (calling && !fullBark) {
        // Feed the next tap into the pulse without jumping the wave back to its origin.
        const step = 24 * dt;
        const decay = Math.exp(-step);
        lightPulse = (lightPulse + lightImpulse * step) * decay;
        lightImpulse *= decay;
        const fadeTime = charging ? dt : Math.min(dt, Math.max(0, LIGHT_BARK_FADE - barkTime));
        lightOpacity = lightOpacity * decay + 0.85 * (Math.exp(-24 * fadeTime) - decay);
      } else {
        lightOpacity = lightImpulse = lightPulse = 0;
      }

      if ((!calling && !charging) || !mouth || !camera) {
        if (!bark.hidden) bark.hidden = true;
        return;
      }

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
      bark.style.transform = `translate(${x}px, ${y}px) translateY(-50%) rotate(${angle}rad)`;

      const remaining = barkTime / FULL_BARK_DURATION;
      const expansion = 1 - remaining ** 3;
      const offset = fullBark ? 14 + 17 * expansion : 20 + 12 * lightPulse;
      const scale = fullBark ? (0.62 + 0.38 * expansion) * 1.36 : 0.69 + 0.22 * lightPulse;
      burst.style.transform = `translateX(${offset}%) scale(${scale})`;
      burst.style.opacity = fullBark ? Math.min(1, remaining * 2.25) : lightOpacity * (1 + 0.2 * lightPulse);

      const inhalePhase = (Math.max(0, held - BARK_INHALE_DELAY) * 3 / BARK_CHARGE_TIME) % 1;
      inhale.style.transform = `translateX(${50 - 39 * inhalePhase}%) scale(${0.62 - 0.18 * inhalePhase})`;
      inhale.style.opacity = charging ? 0.85 * Math.sin(inhalePhase * Math.PI) : 0;
    }
  };
}
