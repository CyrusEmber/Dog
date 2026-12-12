import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Scene } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createTestDog } from '../test-fixtures/dog.js';
import { createGameFlow } from '../src/game/flow.js';
import { createHUD } from '../src/ui/hud.js';

function hudDocument(t) {
  const elements = new Map();
  let writes = 0;
  function element(initiallyHidden = false) {
    let text = '';
    let hidden = initiallyHidden;
    const classes = new Set();
    const properties = new Map();
    return {
      get textContent() { return text; },
      set textContent(value) { writes++; text = String(value); },
      get hidden() { return hidden; },
      set hidden(value) { writes++; hidden = value; },
      style: {
        getPropertyValue: name => properties.get(name) ?? '',
        setProperty(name, value) { writes++; properties.set(name, String(value)); }
      },
      classList: {
        contains: name => classes.has(name),
        toggle(name, enabled) { writes++; enabled ? classes.add(name) : classes.delete(name); }
      }
    };
  }
  const root = Object.assign(element(), {
    querySelector: selector => elements.get(selector.slice(1))
  });
  Object.defineProperty(root, 'innerHTML', {
    set(html) {
      for (const [, id, attributes] of html.matchAll(/<[^>]* id="([^"]+)"([^>]*)>/g)) {
        elements.set(id, element(/\bhidden\b(?![=\w-])/.test(attributes)));
      }
    }
  });
  globalThis.document = { createElement: () => root, body: { appendChild() {} } };
  t.after(() => { delete globalThis.document; });
  return { root, elements, writes: () => writes };
}

test('HUD follows live flow and bark cooldown, freezes while hidden, and only mutates on change', async t => {
  const { root, elements, writes } = hudDocument(t);
  const events = createEventBus();
  let barking = false;
  const dogContext = {
    events, scene: new Scene(), terrain: { getHeightAt: () => 0 },
    input: { move: { x: 0, y: 0 }, down: action => action === 'bark' && barking, pressed: () => false }
  };
  const context = {
    events,
    dog: Object.assign(createTestDog(dogContext), { id: 0 }),
    sheep: { list: Array.from({ length: 5 }) },
    settings: { panel: { open: false } }
  };
  context.flow = createGameFlow(context);
  const hud = createHUD(context);
  const count = elements.get('hud-count');
  const gain = elements.get('hud-gain');
  const time = elements.get('hud-time');
  const cooldown = elements.get('hud-cooldown');
  const cooldownTime = elements.get('hud-cooldown-time');
  let barkingDogId;
  events.on('dog:bark', ({ dogId }) => { barkingDogId = dogId; });

  context.flow.update(62.1);
  hud.update(0);
  assert.equal(root.hidden, false);
  assert.equal(count.textContent, '0');
  assert.equal(elements.get('hud-progress-fill').style.width, '0%');
  assert.equal(elements.get('hud-total').textContent, '5');
  assert.equal(time.textContent, '01:58');
  assert.equal(gain.hidden, true);
  assert.equal(cooldown.hidden, true);

  events.emit('sheep:penned', {});
  barking = true;
  context.dog.update(0.05);
  assert.equal(barkingDogId, context.dog.id);
  assert.equal(context.dog.mouth?.name, 'Socket_Mouth');
  barking = false;
  for (let frame = 0; frame < 17; frame++) context.dog.update(0.048);
  context.flow.update(107.7);
  hud.update(0.05);
  assert.equal(count.textContent, '1');
  assert.equal(elements.get('hud-progress-fill').style.width, '20%');
  assert.equal(gain.textContent, '+1');
  assert.equal(gain.hidden, false);
  assert.equal(time.textContent, '00:11');
  assert.equal(time.classList.contains('is-urgent'), false);
  assert.equal(cooldownTime.textContent, '1.2');
  assert.equal(cooldown.hidden, false);

  const stableWrites = writes();
  hud.update(0.05);
  assert.equal(writes(), stableWrites);
  const gainOpacity = () => Number(gain.style.getPropertyValue('--hud-gain-opacity') || 1);
  assert.equal(gainOpacity(), 1);
  hud.update(0.84);
  assert.ok(Math.abs(gainOpacity() - 0.5) < 1e-6);
  const fadingOpacity = gainOpacity();

  context.settings.panel.open = true;
  hud.update(0.05);
  assert.equal(root.hidden, true);
  hud.update(2);
  context.settings.panel.open = false;
  hud.update(0);
  assert.equal(root.hidden, false);
  assert.equal(gain.hidden, false);
  assert.equal(gainOpacity(), fadingOpacity);
  assert.equal(cooldownTime.textContent, '1.2');

  events.emit('sheep:penned', {});
  hud.update(0.05);
  assert.equal(count.textContent, '2');
  assert.equal(gainOpacity(), 1);

  context.flow.update(0.5);
  hud.update(1);
  assert.equal(time.textContent, '00:10');
  assert.equal(time.classList.contains('is-urgent'), true);
  assert.equal(gain.hidden, true);
  for (let frame = 0; frame < 24; frame++) context.dog.update(0.05);
  hud.update(0.05);
  assert.equal(cooldown.hidden, true);

  events.emit('sheep:penned', {});
  events.emit('sheep:penned', {});
  hud.update(0.05);
  assert.equal(count.textContent, '4');
  assert.equal(gain.textContent, '+2');
  assert.equal(gain.hidden, false);
  events.emit('sheep:penned', {});
  hud.update(0.05);
  assert.equal(root.hidden, true);
  context.flow.reset();
  events.emit('game:reset');
  hud.update(0);
  assert.equal(elements.get('hud-progress-fill').style.width, '0%');
  assert.equal(time.textContent, '03:00');
  assert.equal(time.classList.contains('is-urgent'), false);
  assert.equal(gain.hidden, true);
});

test('HUD can render a degraded flow that exposes its values only in a snapshot', t => {
  const { root, elements } = hudDocument(t);
  const hud = createHUD({
    flow: {
      state: 'playing',
      getState: () => ({ state: 'playing', sheepInPen: 0, totalSheep: 12, timeLeft: 180 })
    },
    dog: { barkCooldownRemaining: 1.2 }
  });

  hud.update(0);
  assert.equal(root.hidden, false);
  assert.equal(elements.get('hud-count').textContent, '0');
  assert.equal(elements.get('hud-total').textContent, '12');
  assert.equal(elements.get('hud-time').textContent, '03:00');
  assert.equal(elements.get('hud-cooldown-time').textContent, '1.2');
});

test('mouth cue follows the player bark direction and clears on expiry, settings, or restart', t => {
  const { elements } = hudDocument(t);
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { delete globalThis.window; });
  const events = createEventBus();
  const dog = { id: 2, mouth: new Group() };
  const camera = new PerspectiveCamera(75, 1280 / 720, 0.1, 1000);
  const context = {
    camera, dog, events, sheep: { list: [] }, settings: { panel: { open: false } }
  };
  context.flow = createGameFlow(context);
  const hud = createHUD(context);
  const bark = elements.get('hud-bark-cue');
  const angle = () => Number(bark.style.transform.match(/rotate\(([-.\d]+)rad\)/)[1]);
  const emitBark = () => events.emit('dog:bark', { dogId: dog.id });

  camera.position.set(6, 4, 0);
  camera.lookAt(0, 0, 0);
  events.emit('dog:bark', { dogId: 0, remote: true });
  events.emit('dog:bark', { dogId: 3 });
  events.emit('dog:bark');
  hud.update(0);
  assert.equal(bark.hidden, true);

  emitBark();
  hud.update(0);
  assert.equal(bark.hidden, false);
  assert.ok(angle() < -Math.PI / 2);
  camera.position.set(0, 4, -6);
  camera.lookAt(0, 0, 0);
  hud.update(0.125);
  assert.ok(Math.abs(angle() + Math.PI / 2) < 1e-6);
  camera.position.set(-6, 4, 0);
  camera.lookAt(0, 0, 0);
  hud.update(0.0625);
  assert.ok(angle() > -Math.PI / 2);
  assert.ok(bark.style.opacity > 0 && bark.style.opacity < 1);
  hud.update(0.0625);
  assert.equal(bark.hidden, true);

  emitBark();
  hud.update(0);
  assert.equal(bark.hidden, false);
  context.settings.panel.open = true;
  hud.update(0);
  assert.equal(bark.hidden, true);
  emitBark();
  context.settings.panel.open = false;
  hud.update(0);
  assert.equal(bark.hidden, true);

  emitBark();
  hud.update(0);
  assert.equal(bark.hidden, false);
  events.emit('game:reset');
  hud.update(0);
  assert.equal(bark.hidden, true);
});

test('a brief bark reads as one beat, a held bark grows at the mouth and shows its reach between beats', t => {
  const { elements } = hudDocument(t);
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { delete globalThis.window; });
  const events = createEventBus();
  const dog = { id: 0, mouth: new Group(), barkStage: -1, barkCooldownRemaining: 2 };
  const camera = new PerspectiveCamera(75, 1280 / 720, 0.1, 1000);
  camera.position.set(0, 0, 5);
  const context = { camera, dog, events, sheep: { list: [] } };
  context.flow = createGameFlow(context);
  const hud = createHUD(context);
  const cue = elements.get('hud-bark-cue');
  const hint = elements.get('hud-bark-hint');
  const cooldown = elements.get('hud-cooldown');
  const meter = elements.get('hud-bark-meter');
  const scale = () => Number(cue.style.transform.match(/scale\(([.\d]+)\)/)[1]);
  events.emit('dog:bark', { dogId: 0, stage: 0 });
  hud.update(0);
  assert.equal(hint.textContent, '8 米');
  assert.equal(meter.style.getPropertyValue('--power'), '25%');
  const initial = scale();
  hud.update(0.26);
  assert.equal(cooldown.hidden, false);
  dog.barkStage = 3;
  events.emit('dog:bark', { dogId: 0, stage: 3 });
  hud.update(0);
  assert.ok(scale() > initial);
  assert.ok(cue.classList.contains('loud'));
  assert.equal(meter.style.getPropertyValue('--power'), '100%');
  hud.update(0.47);
  assert.equal(cue.hidden, true);
  assert.equal(elements.get('hud-bark-label').textContent, '连叫');
  assert.equal(hint.textContent, '17 米');
  assert.equal(hint.hidden, false);
  assert.equal(cooldown.hidden, true);
  events.emit('dog:bark', { dogId: 0, stage: 3 });
  dog.barkStage = -1;
  hud.update(0.05);
  assert.equal(cue.hidden, false);
  assert.equal(cooldown.hidden, false);
  assert.equal(hint.hidden, true);
});
