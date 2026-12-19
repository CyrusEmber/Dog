import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createPastureEffects } from '../src/ui/pasture-effects.js';

function setup(t, { reduced = false, quality = 'high' } = {}) {
  const calls = [];
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => calls.push([key, ...args, target.fillStyle]);
    }
  });
  const canvas = { getContext: () => ctx, setAttribute() {} };
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  globalThis.window = { innerWidth: 1280, innerHeight: 720, devicePixelRatio: 2, matchMedia: () => ({ matches: reduced }) };
  globalThis.document = { createElement: () => canvas };
  t.after(() => { globalThis.window = originalWindow; globalThis.document = originalDocument; });
  const camera = new PerspectiveCamera(55, 1280 / 720, 0.1, 1000);
  camera.position.set(0, 6, 18);
  camera.lookAt(0, 0, 0);
  const context = {
    camera, quality: { name: quality }, dog: { position: new Vector3() }, events: createEventBus(),
    flow: { state: 'playing' }, settings: { panel: { open: false } }, sheep: { list: [] }
  };
  const update = createPastureEffects({ prepend() {} }, context);
  function emit(type, id, pos, extra = {}) { context.events.emit(`pasture:${type}`, { id, pos, ...extra }); }
  function frame(dt = 0, hidden = false) { calls.length = 0; update(dt, hidden); return calls; }
  const leaves = () => calls.filter(([method, color]) => method === 'fill' && ['#bde767', '#81cc55', '#d8ef7b'].includes(color));
  const exclamations = () => calls.filter(([method, , , radius]) => method === 'arc' && radius === 2.6);
  return { calls, canvas, context, emit, frame, leaves, exclamations };
}

test('bite effects copy their world anchor, reproject when the camera moves, and clear on reset', t => {
  const { canvas, context, emit, frame, leaves } = setup(t);
  emit('bite', 1, new Vector3(15.1, 0, 0));
  frame();
  assert.equal(canvas.hidden, true);
  const mouth = new Vector3(0, 0.2, 0);
  emit('bite', 1, mouth);
  mouth.x = 1000;
  const initial = [...frame()].find(([method]) => method === 'translate');
  assert.equal(canvas.hidden, false);
  assert.equal(leaves().length, 3);
  context.camera.position.x = 3;
  const next = frame(0.12).find(([method]) => method === 'translate');
  assert.notEqual(initial[1], next[1]);
  context.events.emit('game:reset');
  frame();
  assert.equal(canvas.hidden, true);
});

test('reduced motion uses one leaf and settings hide and discard transient effects', t => {
  const { canvas, context, emit, frame, leaves } = setup(t, { reduced: true, quality: 'low' });
  emit('bite', 1, new Vector3());
  frame();
  assert.equal(leaves().length, 1);
  assert.equal(canvas.width, 1280);
  context.settings.panel.open = true;
  frame(0.01, true);
  emit('bite', 1, new Vector3());
  context.settings.panel.open = false;
  frame();
  assert.equal(canvas.hidden, true);
});

test('fright upgrades alert and the same screen region is reserved for a single emotion cue', t => {
  const { context, emit, frame, exclamations } = setup(t);
  const pos = new Vector3();
  context.sheep.list[0] = { id: 0, position: pos.clone(), model: { userData: { footprint: { height: 1.3 } } } };
  emit('alert', 0, pos);
  frame();
  assert.equal(exclamations().length, 1);
  emit('fright', 0, pos);
  emit('alert', 1, new Vector3(0.2, 0, 0));
  frame(0.02);
  assert.equal(exclamations().length, 2);
  context.sheep.list[0].position.x = 5;
  frame(0.02);
  assert.equal(exclamations().length, 3);
  frame(1);
  assert.equal(exclamations().length, 0);
});

test('emotion cues have a bounded pool and are filtered by distance and camera visibility', t => {
  const { canvas, context, emit, frame, exclamations } = setup(t);
  emit('alert', 9, new Vector3(16, 0, 0));
  emit('fright', 9, new Vector3(22.1, 0, 0));
  frame();
  assert.equal(canvas.hidden, true);
  for (const [id, x] of [-9, -3, 3, 9, 0].entries()) emit('alert', id, new Vector3(x, 0, 0));
  frame();
  assert.equal(exclamations().length, 4);
  context.camera.lookAt(0, 6, 36);
  frame(0.05);
  assert.equal(exclamations().length, 0);
});

test('a second local dog brings nearby cues into view', t => {
  const { context, emit, frame, leaves } = setup(t);
  context.dog.position.x = -25;
  context.dogs = [context.dog, { position: new Vector3(1, 0, 0) }];
  context.gamepad = {};
  emit('bite', 1, new Vector3());
  frame(.05);
  assert.ok(leaves().length);
});

test('the winning gate is drawn first when two gate tallies overlap', t => {
  const { emit, frame } = setup(t);
  emit('entry', 1, new Vector3(), { count: 1 });
  emit('entry', 2, new Vector3(.7, 0, 0), { count: 2, final: true });
  assert.deepEqual(frame().filter(([method]) => method === 'fillText').map(([, label]) => label), ['+2']);
});

test('entry tally updates in place at a gate and the final star burst survives victory', t => {
  const { context, emit, frame, canvas } = setup(t);
  const gate = new Vector3();
  const labels = () => frame().filter(([method]) => method === 'fillText').map(([, label]) => label);
  emit('entry', 1, gate, { count: 1, final: false });
  assert.deepEqual(labels(), ['+1']);
  emit('entry', 2, gate, { count: 2, final: false });
  assert.deepEqual(labels(), ['+2']);
  context.flow.state = 'victory';
  emit('entry', 3, gate, { count: 3, final: true });
  assert.deepEqual(labels(), ['+3']);
  frame(1.15);
  assert.equal(canvas.hidden, false);
  frame(0.3);
  assert.equal(canvas.hidden, true);
});
