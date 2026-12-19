import * as THREE from 'three';
import { parseParams } from './core/config.js';
import { createLevelRandom, resolveLevelSeed } from './world/level-random.js';
import { createEventBus } from './core/events.js';
import { createInput } from './input/input.js';
import { createGamepadInput } from './input/gamepad.js';
import { createTerrain } from './world/terrain.js';
import { getFieldBounds } from './world/field.js';
import { sheepSpawnRadius } from './world/sheep-size.js';
import { createDog } from './entities/dog.js';
import { createBarkAudio } from './entities/bark-audio.js';
import { createPastureAudio } from './entities/pasture-audio.js';
import bleat from './assets/pasture/sheep-bleat.mp3?inline';
import alarm from './assets/pasture/sheep-alarmed.mp3?inline';
import graze1 from './assets/pasture/sheep-graze-1.mp3?inline';
import graze2 from './assets/pasture/sheep-graze-2.mp3?inline';
import graze3 from './assets/pasture/sheep-graze-3.mp3?inline';
import barkUrl from './assets/bark.mp3?inline';
import tap1 from './assets/woof/tap-1.mp3?inline';
import tap2 from './assets/woof/tap-2.mp3?inline';
import tap3 from './assets/woof/tap-3.mp3?inline';
import inhaleUrl from './assets/inhale.mp3?inline';
import { clearObstacleSpawns } from './entities/animal-contact.js';
import { loadSheepModel } from './entities/sheep-model.js';
import { createSheepManager } from './entities/sheep.js';
import { initSheepBarkListener } from './entities/sheep-ai.js';
import { createPens } from './world/pen.js';
import { keepSpawnInsideStoneWall } from './world/enclosure-layout.js';
import { createGameFlow } from './game/flow.js';
import { createPastureFeedback } from './game/pasture-feedback.js';
import { createMirrorFlow } from './net/session.js';
import { createPartyRound } from './game/party.js';
import { CAMPAIGN, LESSONS, nextCampaignLevel } from './game/campaign.js';
import { createChallengeLayout } from './game/challenge-layout.js';
import { challengeSeed, challengeTerrain, levelUrl } from './game/route.js';
import { createTutorial } from './game/tutorial.js';
import { createPartyTerrain } from './world/party-terrain.js';
import { captureWorldSpawn, resetWorld } from './game/reset.js';
import { createSimulationStep } from './game/simulation.js';
import { createGameOverUI } from './ui/game-over.js';
import { createHUD } from './ui/hud.js';
import { createDebugVisualizers } from './debug/visualizers.js';
import { createDogCamera } from './camera/camera.js';
import { chooseQuality } from './core/quality.js';
import { QUALITY_PRESETS } from './core/saltline-config.js';
import { createRenderer } from './render/renderer.js';
import { createWeatherSystem } from './weather/weather.js';
import { createGrass } from './world/grass.js';
import { createProps } from './world/props.js';
import { getBackdropPreset } from './world/backdrop-presets.js';
import { createBackdrop } from './world/backdrop.js';
import { createPerfMonitor } from './app/performance.js';
import { getLevelTitle, loadLevel, loadPreviewLevel, pastureTrials } from './game/level-loader.js';
import { runTestsAndLog } from './test/deterministic.js';
import { createSettings, readSettings } from './ui/settings.js';
import { createTimeSystem } from './world/time-of-day.js';
import './ui/hud.css';
import './ui/tutorial.css';
import './ui/game-over.css';
import './ui/pasture-effects.css';

export async function bootGame(options = {}) {
// --- FALLBACKS: noop stubs so single-system failures don't cascade ---
const FALLBACKS = {
  input:       () => ({ state: {}, move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, sprint: false, locked: false, pressed: () => false, down: () => false, update() {}, endFrame() {}, requestLock() {}, setEnabled() {}, destroy() {} }),
  dog:         () => ({ group: { position: new THREE.Vector3(), rotation: new THREE.Euler() }, velocity: new THREE.Vector3(), update() {}, syncRide() {}, position: new THREE.Vector3(), rotation: new THREE.Euler(), yaw: 0, speed: 0, feetY: 0, ridingSheep: null, barkCharge: 0, onGround: true }),
  sheep:       () => ({ list: [], active: false, update() {}, spawn() {}, moveContact() {} }),
  pen:         () => ({ position: new THREE.Vector3(), hasCrossed: () => false }),
  grass:       () => ({ update() {} }),
  dogCamera:   () => ({ update() {}, yaw: 0 }),
  weather:     () => ({ update() {}, setWeather() {}, registerMaterial() {} }),
  timeOfDay:   () => ({ update() {}, setTime() {}, getSunDirection: () => new THREE.Vector3(0.5, 0.95, 0.35).normalize(), getSkyColors: () => ({ zenith: 0x5dabde, horizon: 0xf2d7ba, horizonAway: 0xa8c5e0 }), getHemiColors: () => ({ sky: new THREE.Color(0x8db3d9), ground: new THREE.Color(0x4a6b3a) }) }),
  flow:        () => ({ state: 'playing', update() {}, getState: () => ({ timeLeft: 180, sheepInPen: 0, totalSheep: levelData.sheep.length, state: 'playing' }) }),
  perfMonitor: () => ({ update() {} }),
  visualizers: () => ({ update() {} }),
  hud:         () => ({ update() {} }),
};

// --- params ---
const params = parseParams();
const network = options.network;
const { time: presetTime, ...settings } = readSettings(params);
const timePreset = options.time ?? presetTime;
Object.assign(params, settings, { time: timePreset || 'noon' });
if (options.weather) params.weather = options.weather;
const urlParams = new URLSearchParams(location.search);
const preview = urlParams.has('preview') ? loadPreviewLevel() : null;
const layoutSeed = network || preview || options.level ? undefined : challengeSeed(params.level, urlParams);
const terrainTier = challengeTerrain(urlParams);
const levelData = options.level ?? preview ?? createChallengeLayout(params.level, loadLevel(params.level), layoutSeed, terrainTier);
const isLesson = !network && !preview && !options.level && Object.hasOwn(LESSONS, params.level);
const localCoop = !network && !isLesson && urlParams.get('coop') === '1';
if (network) params.dt = undefined;
params.seed = resolveLevelSeed(levelData, options.seed ?? Number.parseInt(urlParams.get('seed'), 10));
console.log('Params:', params);

// --- context (render needs scene+camera before it can init) ---
const scene  = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(params.fov, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 20, 20);
camera.lookAt(15, 0, 12);
const random = createLevelRandom(params.seed, levelData.sheep.length);
const rng    = random.root;
const events = createEventBus();
const time   = { t: 0, dt: 0, frame: 0, real: 0 };

const fieldBounds = getFieldBounds(levelData);
const context = { THREE, scene, camera, params, rng, events, time, fieldBounds, network, quality: chooseQuality(params.q) };
if (layoutSeed !== undefined) {
  history.replaceState(history.state, '', levelUrl(location.href, params.level, layoutSeed, terrainTier));
  context.challenge = {
    seed: layoutSeed,
    terrain: terrainTier,
    changeTerrain(tier) {
      if (tier === terrainTier) return;
      location.replace(levelUrl(location.href, params.level, layoutSeed, tier));
    },
    shuffle() {
      const next = challengeSeed(params.level, new URLSearchParams());
      location.replace(levelUrl(location.href, params.level, next));
    }
  };
}
context.backdropPreset = getBackdropPreset(levelData.backdrop);
context.objective = levelData.objective;
context.levelTitle = levelData.title || (!network && !preview && !options.level ? getLevelTitle(params.level) : '');
context.nextLevel = network || preview ? undefined : nextCampaignLevel(params.level);
if (isLesson || (!network && !preview && !options.level && !localCoop &&
    urlParams.get('campaign') === '1' && Object.hasOwn(CAMPAIGN, params.level))) {
  context.campaignStage = params.level;
}
// Solo custom maps collect the same statistics without opting into party AI.
const partyMode = !!(localCoop || network || levelData.party);
context.roundStats = createPartyRound(context, levelData, partyMode);
if (partyMode) context.party = context.roundStats;
window.__G = context;

// --- initializeSystem: try factory, fall back to stub on failure ---
async function initializeSystem(name, factory, critical = false) {
  const t0 = performance.now();
  try {
    context[name] = await factory();
    if (['render', 'terrain', 'dog', 'sheep', 'pen', 'grass'].includes(name)) network?.progress(name);
    const ms = performance.now() - t0;
    if (ms > 100) console.log(`[boot] ${name} ${ms.toFixed(0)}ms`);
  } catch (err) {
    console.error(`[boot] "${name}" failed: ${(err && err.stack) || err}`);
    if (critical) throw err;
    if (FALLBACKS[name]) context[name] = FALLBACKS[name]();
  }
}

// --- updateSystem: per-system crash isolation ---
const _sysErr = {};
function updateSystem(name, dt, sys = context[name], intent) {
  if (!sys || !sys.update) return;
  try {
    sys.update(dt, intent);
  } catch (err) {
    if (!_sysErr[name]) {
      _sysErr[name] = 1;
      console.error(`[loop] ${name}.update threw: ${(err && err.stack) || err}`);
    }
  }
}

// --- boot ---
return (async () => {
  await initializeSystem('render',  () => createRenderer(context), true);
  context.renderer = context.render.gl;

  window.addEventListener('resize', () => context.render.resize());

  await initializeSystem('input',   () => createInput(context));
  await initializeSystem('terrain', () => createTerrain(context, random.terrain), true);

  async function spawnDog(start) {
    const dog = await createDog(context);
    if (start) {
      const [dx, dz] = keepSpawnInsideStoneWall(start, context.terrain.bounds, 0.7);
      dog.position.set(dx, context.terrain.getHeightAt(dx, dz) + 0.7, dz);
    }
    return dog;
  }
  await initializeSystem('dog', () => spawnDog(levelData.dogStart), localCoop || !!network);
  context.dog.id = network?.id ?? 0;
  context.dogs = [context.dog];
  if (localCoop) {
    const { x, z } = context.dog.position;
    const { minX, maxX } = context.terrain.bounds;
    const side = x > (minX + maxX) / 2 ? -1 : 1;
    context.dogs.push(await spawnDog([x + side * 2.7, z]));
    context.dogs[1].id = 1;
    context.gamepad = createGamepadInput();
  }

  await initializeSystem('sheep', async () => {
    await loadSheepModel();
    const radius = sheepSpawnRadius(levelData);
    const spawnList = levelData.sheep.map(sheep => ({
      ...sheep, pos: keepSpawnInsideStoneWall(sheep.pos, context.terrain.bounds, radius)
    }));
    const mgr = createSheepManager(context, spawnList, random.sheep, levelData);
    initSheepBarkListener(context);
    return mgr;
  }, true);

  await initializeSystem('pen',         () => createPens(context, levelData), !!network);
  await initializeSystem('props',       () => createProps(context, levelData, random.props), !!network);
  if (context.backdropPreset) await initializeSystem('backdrop', () => createBackdrop(context));
  if (levelData.party) await initializeSystem('partyTerrain', () => createPartyTerrain(context, levelData), !!network);
  if (network) {
    const [x, z] = levelData.dogStart;
    const { minX, maxX } = context.terrain.bounds;
    const side = x > (minX + maxX) / 2 ? -1 : 1;
    const startFor = id => [x + side * 2.7 * id, z];
    for (const id of network.players) {
      if (id === network.id) continue;
      const remote = await spawnDog(startFor(id));
      remote.id = id;
      remote.remote = true;
      context.dogs.push(remote);
    }
    const [dx, dz] = keepSpawnInsideStoneWall(startFor(network.id), context.terrain.bounds, 0.7);
    context.dog.position.set(dx, context.terrain.getHeightAt(dx, dz) + 0.7, dz);
  }
  if (context.dogs.length > 1) {
    const coats = [0xf6f0dd, 0xe9b881, 0xa6ceff, 0xedd19b];
    for (const dog of context.dogs) dog.setCoatColor(coats[dog.id]);
  }
  clearObstacleSpawns(context);
  if (isLesson) {
    const p = context.sheep.list[0].position;
    const d = context.dog.position;
    context.dog.reset(d, Math.atan2(p.x - d.x, p.z - d.z));
  }
  captureWorldSpawn(context);
  context.resetWorld = () => resetWorld(context);
  await initializeSystem('weather',     () => createWeatherSystem(context));
  await initializeSystem('timeOfDay',   () => createTimeSystem(context));
  await initializeSystem('grass',       () => createGrass(context));
  if (timePreset) context.render.setTimeOfDay(timePreset);
  if (isLesson) {
    context.tutorial = createTutorial(context, levelData.tutorial);
    context.tutorial.title = levelData.title;
  }
  await initializeSystem('flow',        () => network && !network.host
    ? createMirrorFlow(context.sheep.list.length) : createGameFlow(context, isLesson ? levelData.timeLimit : undefined));
  await initializeSystem('dogCamera',   () => createDogCamera(context));
  await initializeSystem('perfMonitor', () => createPerfMonitor(context));

  await initializeSystem('pastureFeedback', () => createPastureFeedback(context));
  try { createGameOverUI(context); } catch (err) { console.error('[boot] gameOverUI:', err); }
  await initializeSystem('hud',         () => createHUD(context));
  await initializeSystem('barkAudio',   () => createBarkAudio(context, barkUrl, inhaleUrl, [tap1, tap2, tap3]));
  if (context.barkAudio) {
    await initializeSystem('pastureAudio', () => createPastureAudio(context, { bleat, alarm, bites: [graze1, graze2, graze3] }));
  }
  await initializeSystem('visualizers', () => createDebugVisualizers(context));
  network?.attach(context);

  await initializeSystem('settings', () => createSettings(() => ({
    ...params,
    time: context.timeOfDay.preset ?? ''
  }), {
    trial: !network && !preview && pastureTrials.find(t => t.name === params.level),
    challenge: context.challenge, onRetry: context.resetWorld,
    pastureTrials,
    grass: context.grass,
    onChange(name, value) {
      if (name === 'time') {
        context.render.setTimeOfDay(value);
        return;
      }
      if (name === 'post') context.render.setPostEnabled(value !== '0');
      if (name === 'weather') context.weather.setWeather(value);
      if (name === 'fov') {
        context.camera.fov += value - params.fov;
        context.camera.updateProjectionMatrix();
      }
      params[name] = value;
    },
    onVisibilityChange(open) {
      if (open) context.pastureAudio?.stop();
      context.input.setEnabled(!open && (network ? network.playing : context.flow.state === 'playing'));
    }
  }));

  window.addEventListener('keydown', event => {
    if (event.code !== 'Escape' || event.repeat || event.defaultPrevented) return;
    if (context.flow.state !== 'playing' || !context.settings || context.settings.panel.open) return;
    event.preventDefault();
    context.settings.open();
  });

  if (params.debug || params.test) {
    try { runTestsAndLog(); } catch (err) { console.error(err); }
  }

  // 启动游戏循环
  startGameLoop();
  return context;
})().catch(err => {
  if (network) throw err;
  console.error('[boot] Fatal error:', err);
  document.body.innerHTML = `<div style="color:red;padding:20px;">加载失败: ${err.message}</div>`;
});

function startGameLoop() {
  const stepSimulation = createSimulationStep(context, updateSystem);
  // --- __stats for console inspection ---
  window.__stats = () => ({
    ...(context.render ? context.render.stats() : {}),
    fps: window.__perf ? window.__perf.fps : 0,
    grass: context.grass ? context.grass.count : 0,
    state: context.flow ? context.flow.getState() : null,
  });

  // --- main loop ---
  let prevTime = performance.now();
  let ema = 0;

  setTimeout(() => {
    const fps = time.ema > 0 ? 1 / time.ema : 60;
    if (fps < 40 && context.quality.name === 'high') context.render.setQuality({ ...QUALITY_PRESETS.medium });
  }, 500);

  context.renderer.setAnimationLoop(() => {
    const now = performance.now();
    const raw = (now - prevTime) / 1000;
    prevTime  = now;
    ema = ema ? ema * 0.95 + raw * 0.05 : raw;
    time.ema = ema;

    const dt = params.dt !== undefined ? +params.dt : Math.min(raw, 0.05);
    time.dt   = dt;
    time.t   += dt;
    time.real = now / 1000;
    time.frame++;

    const playing = context.flow.state === 'playing';
    const advanced = stepSimulation(dt);
    const following = network ? !['victory', 'defeat'].includes(network.phase) : advanced && playing;
    if (context.celebrating || following) updateSystem('dogCamera', dt);
    if (playing && (network || advanced)) updateSystem('grass', dt);
    updateSystem('weather', dt);
    if (context.flow.state === 'victory') {
      for (const dog of context.dogs) dog.celebrate?.(dt);
    }
    updateSystem('partyTerrain', dt);
    updateSystem('perfMonitor', dt);
    updateSystem('visualizers', dt);
    updateSystem('pastureFeedback', dt);
    updateSystem('pastureAudio', dt);
    updateSystem('hud', dt);

    try {
      context.render.frame(dt);
    } catch (err) {
      if (!_sysErr.render) {
        _sysErr.render = 1;
        console.error('[loop] render.frame threw:', err);
      }
    }

    if (context.input.endFrame) context.input.endFrame();
    window.__frames = (window.__frames || 0) + 1;
    if (window.__frames === 2) {
      window.__ready = true;
      network?.ready();
    }
  });

  console.log('✅ Game ready — try window.__G or window.__stats()');
  events.emit('game:ready', { params });
}
}
