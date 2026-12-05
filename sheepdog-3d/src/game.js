import * as THREE from 'three';
import { parseParams } from './core/config.js';
import { createRandom } from './core/random.js';
import { createEventBus } from './core/events.js';
import { createInput } from './input/input.js';
import { createTerrain } from './world/terrain.js';
import { getFieldBounds } from './world/field.js';
import { createDog } from './entities/dog.js';
import { clearObstacleSpawns } from './entities/animal-contact.js';
import { createSheepManager } from './entities/sheep.js';
import { initSheepBarkListener } from './entities/sheep-ai.js';
import { createPen } from './world/pen.js';
import { keepSpawnInsideStoneWall } from './world/enclosure-layout.js';
import { createGameFlow } from './game/flow.js';
import { captureWorldSpawn, resetWorld } from './game/reset.js';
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
import { createPerfMonitor } from './app/performance.js';
import { loadLevel, loadPreviewLevel } from './game/level-loader.js';
import { runTestsAndLog } from './test/deterministic.js';
import { createSettings, readSettings } from './ui/settings.js';
import { createTimeSystem } from './world/time-of-day.js';
import './ui/hud.css';

export async function bootGame(options = {}) {
// --- FALLBACKS: noop stubs so single-system failures don't cascade ---
const FALLBACKS = {
  input:       () => ({ state: {}, move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, sprint: false, locked: false, pressed: () => false, down: () => false, update() {}, endFrame() {}, requestLock() {}, setEnabled() {}, destroy() {} }),
  dog:         () => ({ group: { position: new THREE.Vector3(), rotation: new THREE.Euler() }, velocity: new THREE.Vector3(), update() {}, syncRide() {}, position: new THREE.Vector3(), rotation: new THREE.Euler(), yaw: 0, speed: 0, feetY: 0, ridingSheep: null, barkCooldownRemaining: 0, onGround: true }),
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
const { time: presetTime, ...settings } = readSettings(params);
const timePreset = options.time ?? presetTime;
Object.assign(params, settings, { time: timePreset || 'noon' });
if (options.weather) params.weather = options.weather;
const urlParams = new URLSearchParams(location.search);
const preview = urlParams.has('preview') ? loadPreviewLevel() : null;
const levelData = options.level ?? preview ?? loadLevel(params.level);
if (options.seed !== undefined) params.seed = options.seed;
else if (!urlParams.has('seed') && Number.isInteger(levelData.seed)) params.seed = levelData.seed;
console.log('Params:', params);

// --- context (render needs scene+camera before it can init) ---
const scene  = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(params.fov, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(0, 20, 20);
camera.lookAt(15, 0, 12);
const rng    = createRandom(params.seed);
const events = createEventBus();
const time   = { t: 0, dt: 0, frame: 0, real: 0 };

const fieldBounds = getFieldBounds(levelData);
const context = { THREE, scene, camera, params, rng, events, time, fieldBounds, quality: chooseQuality(params.q) };
window.__G = context;

// --- initializeSystem: try factory, fall back to stub on failure ---
async function initializeSystem(name, factory, critical = false) {
  const t0 = performance.now();
  try {
    context[name] = await factory();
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
function updateSystem(name, dt) {
  const sys = context[name];
  if (!sys || !sys.update) return;
  try {
    sys.update(dt);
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
  await initializeSystem('terrain', () => createTerrain(context), true);

  await initializeSystem('dog', async () => {
    const dog = await createDog(context);
    if (levelData.dogStart) {
      const [dx, dz] = keepSpawnInsideStoneWall(levelData.dogStart, context.terrain.bounds, 0.7);
      dog.group.position.set(dx, context.terrain.getHeightAt(dx, dz) + 0.7, dz);
    }
    return dog;
  });
  context.dogs = [context.dog];

  await initializeSystem('sheep', () => {
    const spawnList = levelData.sheep.map(sheep => ({
      ...sheep, pos: keepSpawnInsideStoneWall(sheep.pos, context.terrain.bounds)
    }));
    const mgr = createSheepManager(context, spawnList);
    initSheepBarkListener(context);
    return mgr;
  });

  await initializeSystem('pen',         () => createPen(context, levelData.pen));
  await initializeSystem('props',       () => createProps(context, levelData));
  clearObstacleSpawns(context);
  captureWorldSpawn(context);
  context.resetWorld = () => resetWorld(context);
  await initializeSystem('weather',     () => createWeatherSystem(context));
  await initializeSystem('timeOfDay',   () => createTimeSystem(context));
  await initializeSystem('grass',       () => createGrass(context));
  if (timePreset) context.render.setTimeOfDay(timePreset);
  await initializeSystem('flow',        () => createGameFlow(context));
  await initializeSystem('dogCamera',   () => createDogCamera(context));
  await initializeSystem('perfMonitor', () => createPerfMonitor(context));

  try { createGameOverUI(context); } catch (err) { console.error('[boot] gameOverUI:', err); }
  await initializeSystem('hud',         () => createHUD(context));
  await initializeSystem('visualizers', () => createDebugVisualizers(context));

  await initializeSystem('settings', () => createSettings(() => ({
    ...params,
    time: context.timeOfDay.preset ?? ''
  }), {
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
      context.input.setEnabled(!open && context.flow.state === 'playing');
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
})().catch(err => {
  console.error('[boot] Fatal error:', err);
  document.body.innerHTML = `<div style="color:red;padding:20px;">加载失败: ${err.message}</div>`;
});

function startGameLoop() {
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

    if (!context.settings?.panel.open) {
      const playing = context.flow.state === 'playing';
      if (playing) {
        updateSystem('input', dt);
        updateSystem('dog', dt);
      }
      updateSystem('sheep', dt);
      if (playing) {
        updateSystem('dogCamera', dt);
        updateSystem('grass', dt);
        updateSystem('flow', dt);
      }
    }
    updateSystem('weather', dt);
    updateSystem('perfMonitor', dt);
    updateSystem('visualizers', dt);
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
    if (window.__frames === 2) window.__ready = true;
  });

  console.log('✅ Game ready — try window.__G or window.__stats()');
  events.emit('game:ready', { params });
}
}
