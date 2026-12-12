import { Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createRandom } from '../src/core/random.js';
import { createTestDog } from '../test-fixtures/dog.js';
import { initSheepBarkListener } from '../src/entities/sheep-ai.js';
import { createSheepManager } from '../src/entities/sheep.js';
import { createGameFlow } from '../src/game/flow.js';
import { createSimulationStep } from '../src/game/simulation.js';
import { FIELD_BOUNDS } from '../src/world/field.js';
import { getBackdropPreset } from '../src/world/backdrop-presets.js';
import { createGrazingMap } from '../src/world/meadow.js';
import { createMeadowCover } from '../src/world/meadow-cover.js';
import { createPen, createPens } from '../src/world/pen.js';
import { createTerrain } from '../src/world/terrain.js';

export const DT = 1 / 60;

export function installDocument() {
  globalThis.document = {
    createElement: () => ({
      getContext: () => ({
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {}
      })
    })
  };
}

export function removeDocument() {
  delete globalThis.document;
}

export function createGame(spawnList, {
  pen, dogStart, seed = 12345, getHeightAt = () => 0, useTerrain = false, fieldBounds = FIELD_BOUNDS, level
} = {}) {
  const context = {
    scene: new Scene(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    params: {},
    backdropPreset: getBackdropPreset(level?.backdrop),
    fieldBounds,
    rng: createRandom(seed),
    events: createEventBus(),
    dog: { position: new Vector3(-30, 0, -30) },
    terrain: {
      bounds: fieldBounds,
      getHeightAt,
      cover: createMeadowCover(fieldBounds),
      grazing: createGrazingMap(fieldBounds)
    }
  };
  if (useTerrain) context.terrain = createTerrain(context);
  if (dogStart) {
    context.input = { move: { x: 0, y: 0 }, sprint: false, down: () => false, pressed: () => false };
    context.dog = createTestDog(context);
    const [x, z] = dogStart;
    context.dog.position.set(x, context.terrain.getHeightAt(x, z) + context.dog.position.y, z);
  }
  context.dog.id = 0;
  context.dogs = [context.dog];
  context.sheep = createSheepManager(context, spawnList, [], level);
  initSheepBarkListener(context);
  if (level) context.pen = createPens(context, level);
  else if (pen) context.pen = createPen(context, pen);
  context.flow = createGameFlow(context, level?.timeLimit);
  context.step = createSimulationStep(context);
  return context;
}

export function tick(game, dt = DT, afterDogs) {
  game.step(dt, afterDogs);
}

// 固定的犬输入脚本：前冲、横移、倒退、斜移，期间周期性吠叫和跳跃。只依赖帧号，所以可重复。
export function applyScriptedInput(game, frame) {
  const { input } = game;
  const phase = Math.floor(frame / 150) % 4;
  input.sprint = phase !== 1;
  if (phase === 0) { input.move.x = 0; input.move.y = 1; }
  else if (phase === 1) { input.move.x = 1; input.move.y = 0; }
  else if (phase === 2) { input.move.x = 0; input.move.y = -1; }
  else { input.move.x = -Math.SQRT1_2; input.move.y = Math.SQRT1_2; }
  const bark = frame % 90 === 60;
  const jump = frame % 120 === 30;
  input.down = action => action === 'bark' && bark;
  input.pressed = action => action === 'jump' && jump;
}

// 跑 frames 帧，每 every 帧记一次：每只羊的 x、z，犬的位置，入圈数。数值取 8 位小数。
export function recordTrajectory(game, { frames = 600, every = 3, dt = DT } = {}) {
  const round = value => Number(value.toFixed(8));
  const samples = [];
  for (let frame = 0; frame < frames; frame++) {
    applyScriptedInput(game, frame);
    tick(game, dt);
    if (frame % every !== 0) continue;
    const { x, y, z } = game.dog.position;
    samples.push({
      frame,
      sheep: game.sheep.list.map(({ position }) => [round(position.x), round(position.z)]),
      dog: [round(x), round(y), round(z)],
      penned: game.flow.getState().sheepInPen
    });
  }
  return samples;
}

export function compareTrajectory(actual, expected, tolerance = 1e-6) {
  const problems = [];
  if (actual.length !== expected.length) problems.push(`samples: expected ${expected.length}, got ${actual.length}`);
  const near = (a, b) => Math.abs(a - b) <= tolerance;
  for (let i = 0; i < Math.min(actual.length, expected.length) && problems.length < 5; i++) {
    const a = actual[i];
    const e = expected[i];
    if (a.penned !== e.penned) problems.push(`frame ${e.frame}: penned ${a.penned} != ${e.penned}`);
    if (!a.dog.every((v, k) => near(v, e.dog[k]))) problems.push(`frame ${e.frame}: dog ${a.dog} != ${e.dog}`);
    a.sheep.forEach((p, id) => {
      if (!near(p[0], e.sheep[id][0]) || !near(p[1], e.sheep[id][1])) {
        problems.push(`frame ${e.frame}: sheep ${id} ${p} != ${e.sheep[id]}`);
      }
    });
  }
  return problems;
}
