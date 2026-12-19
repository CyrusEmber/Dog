import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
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

test('HUD follows live flow and the player bark, freezes while hidden, and only mutates on change', t => {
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
  const barkLabel = elements.get('hud-bark-label');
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
  assert.equal(barkLabel.textContent, '吠叫');
  assert.equal(elements.get('hud-bark').classList.contains('cooling'), false);

  events.emit('sheep:penned', {});
  barking = true;
  context.dog.update(0.05);
  assert.equal(barkingDogId, undefined);
  assert.equal(context.dog.mouth?.name, 'Socket_Mouth');
  barking = false;
  context.dog.update(0.05);
  assert.equal(barkingDogId, context.dog.id);
  context.flow.update(107.7);
  hud.update(0.05);
  assert.equal(count.textContent, '1');
  assert.equal(elements.get('hud-progress-fill').style.width, '20%');
  assert.equal(gain.textContent, '+1');
  assert.equal(gain.hidden, false);
  assert.equal(time.textContent, '00:11');
  assert.equal(time.classList.contains('is-urgent'), false);
  assert.equal(barkLabel.textContent, '轻叫');
  assert.equal(elements.get('hud-bark').classList.contains('cooling'), true);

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
  assert.equal(barkLabel.textContent, '吠叫');

  events.emit('sheep:penned', {});
  hud.update(0.05);
  assert.equal(count.textContent, '2');
  assert.equal(gainOpacity(), 1);

  context.flow.update(0.5);
  hud.update(1);
  assert.equal(time.textContent, '00:10');
  assert.equal(time.classList.contains('is-urgent'), true);
  assert.equal(gain.hidden, true);
  events.emit('sheep:penned', {});
  events.emit('sheep:penned', {});
  hud.update(0.05);
  assert.equal(count.textContent, '4');
  assert.equal(gain.textContent, '+2');
  assert.equal(gain.hidden, false);
  events.emit('sheep:penned', {});
  context.celebrating = true;
  hud.update(0.05);
  assert.equal(root.hidden, false);
  assert.equal(count.textContent, '5');
  assert.equal(gain.textContent, '+3');
  context.celebrating = false;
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

test('the opening goal retires, leaving temporary phase and wrong-gate hints until restart', t => {
  const { root } = hudDocument(t);
  const caption = {};
  const children = [];
  root.appendChild = child => children.push(child);
  let first = true;
  document.createElement = () => {
    if (first) { first = false; return root; }
    return { classList: { toggle() {} }, querySelector: () => caption, setAttribute() {} };
  };
  const events = createEventBus();
  const context = {
    events, THREE: { Vector3 }, dog: {}, party: { phase: 0 }, objective: '送 15 只羊归圈',
    sheep: { list: Array.from({ length: 15 }) }
  };
  context.flow = createGameFlow(context);
  const hud = createHUD(context);
  const [goal, marker] = children;
  hud.update(.01);
  assert.equal(caption.textContent, context.objective);
  assert.equal(marker.hidden, true);
  hud.update(4);
  assert.equal(goal.hidden, true);
  context.party.phase = 1;
  hud.update(.01);
  assert.equal(goal.hidden, false);
  assert.equal(caption.textContent, '合作推进');
  events.emit('sheep:wrong-pen');
  hud.update(.05);
  assert.equal(caption.textContent, '换到同色羊圈');
  hud.update(2);
  assert.equal(goal.hidden, true);
  context.party.phase = 0;
  events.emit('game:reset');
  hud.update(.01);
  assert.equal(goal.hidden, false);
  assert.equal(caption.textContent, context.objective);
});

test('movement badges follow actual motion, distinguish a jump from riding, then reset', t => {
  const { elements } = hudDocument(t);
  const events = createEventBus();
  const dog = { speed: 0, onGround: true };
  const context = { events, dog, sheep: { list: [{}] } };
  context.flow = createGameFlow(context);
  const hud = createHUD(context);
  function active() {
    hud.update(.02);
    return ['walk', 'sprint', 'jump'].filter(id => elements.get('hud-' + id).classList.contains('active'));
  }
  dog.sprinting = true;
  assert.deepEqual(active(), []);
  dog.sprinting = false;
  dog.speed = 5;
  assert.deepEqual(active(), ['walk']);
  dog.sprinting = true;
  assert.deepEqual(active(), ['walk', 'sprint']);
  dog.onGround = false;
  assert.deepEqual(active(), ['jump']);
  dog.ridingSheep = {};
  dog.speed = 0;
  assert.deepEqual(active(), []);
  dog.ridingSheep = null;
  assert.deepEqual(active(), ['jump']);
  dog.onGround = true;
  assert.deepEqual(active(), []);
  events.emit('game:reset');
  assert.deepEqual(active(), []);
});

test('a blocked press moves the key only, the ring recovers and a held charge takes priority', t => {
  const { elements } = hudDocument(t);
  const events = createEventBus();
  const dog = { id: 0, barkCooldown: .3, barkCharge: 0 };
  const context = { events, dog, sheep: { list: [{}] } };
  context.flow = createGameFlow(context);
  const hud = createHUD(context);
  const action = elements.get('hud-bark');
  const label = elements.get('hud-range');
  const power = () => elements.get('hud-bark-meter').style.getPropertyValue('--power');
  let presses = 0;
  elements.get('hud-bark-key').animate = () => { presses++; };
  for (const dogId of [0, 1, 0]) events.emit('dog:bark-press', { dogId });
  dog.barkCooldown = .15;
  hud.update(.15);
  assert.equal(presses, 2);
  assert.equal(action.classList.contains('calling'), false);
  assert.equal(action.classList.contains('cooling'), true);
  assert.equal(power(), '50%');
  assert.equal(label.hidden, true);
  dog.barkCharge = .15;
  hud.update(.03);
  assert.equal(action.classList.contains('cooling'), false);
  assert.equal(action.classList.contains('charging'), true);
  assert.equal(power(), '15%');
  assert.equal(label.hidden, false);
  assert.equal(label.textContent, '8 米');
  dog.barkCharge = dog.barkCooldown = 0;
  events.emit('game:reset');
  hud.update(0);
  assert.equal(action.classList.contains('charging'), false);
  assert.equal(label.hidden, true);
  assert.equal(power(), '0%');
});

test('HUD can render a degraded flow that exposes its values only in a snapshot', t => {
  const { root, elements } = hudDocument(t);
  const hud = createHUD({
    flow: {
      state: 'playing',
      getState: () => ({ state: 'playing', sheepInPen: 0, totalSheep: 12, timeLeft: 180 })
    },
    dog: { barkCharge: 0.25 }
  });

  hud.update(0);
  assert.equal(root.hidden, false);
  assert.equal(elements.get('hud-count').textContent, '0');
  assert.equal(elements.get('hud-total').textContent, '12');
  assert.equal(elements.get('hud-time').textContent, '03:00');
  assert.equal(elements.get('hud-bark-meter').style.getPropertyValue('--power'), '25%');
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
  const burst = elements.get('hud-bark-burst');
  const angle = () => Number(bark.style.transform.match(/rotate\(([-.\d]+)rad\)/)[1]);
  const emitBark = () => events.emit('dog:bark', { dogId: dog.id });

  camera.position.set(6, 4, 0);
  camera.lookAt(0, 0, 0);
  events.emit('dog:bark', { dogId: dog.id, remote: true });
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
  hud.update(0.1);
  assert.ok(Math.abs(angle() + Math.PI / 2) < 1e-6);
  camera.position.set(-6, 4, 0);
  camera.lookAt(0, 0, 0);
  hud.update(0.05);
  assert.ok(angle() > -Math.PI / 2);
  const heldOpacity = burst.style.opacity;
  assert.ok(heldOpacity > 0 && heldOpacity < 1);
  hud.update(0.11);
  assert.equal(bark.hidden, false);
  assert.ok(burst.style.opacity > 0 && burst.style.opacity < heldOpacity);
  hud.update(0.11);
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

test('rapid taps keep the light bark steady with a pulse on each release, then yield to a held charge', t => {
  const { elements } = hudDocument(t);
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  t.after(() => { delete globalThis.window; });
  const events = createEventBus();
  const dog = { id: 0, mouth: new Group(), barkCharge: 0, barkNeedsRelease: false };
  const camera = new PerspectiveCamera(75, 1280 / 720, 0.1, 1000);
  camera.position.set(0, 0, 5);
  const context = { camera, dog, events, sheep: { list: [] } };
  context.flow = createGameFlow(context);
  const hud = createHUD(context);
  const cue = elements.get('hud-bark-cue');
  const burst = elements.get('hud-bark-burst');
  const inhale = elements.get('hud-bark-inhale');
  const action = elements.get('hud-bark');
  const label = elements.get('hud-bark-label');
  const hint = elements.get('hud-bark-hint');
  const meter = elements.get('hud-bark-meter');
  const power = () => meter.style.getPropertyValue('--power');
  const offset = element => Number(element.style.transform.match(/translateX\(([.\d]+)%\)/)[1]);
  const scale = element => Number(element.style.transform.match(/scale\(([.\d]+)\)/)[1]);
  const hold = (seconds, dt) => {
    dog.barkCharge = seconds / 1.2;
    hud.update(dt);
  };
  const release = stage => {
    dog.barkCharge = 0;
    events.emit('dog:bark', { dogId: 0, stage });
    hud.update(0);
  };
  const assertLightBark = () => {
    assert.equal(cue.hidden, false);
    assert.equal(action.classList.contains('calling'), true);
    assert.equal(action.classList.contains('charging'), false);
    assert.equal(meter.classList.contains('active'), false);
    assert.equal(label.textContent, '轻叫');
    assert.equal(hint.textContent, '4 米');
    assert.equal(inhale.style.opacity, 0);
  };

  hold(0.07, 0.07);
  assert.equal(cue.hidden, true);
  assert.equal(meter.classList.contains('active'), false);
  assert.equal(label.textContent, '吠叫');
  release(0);
  for (let i = 0; i < 3; i++) {
    hud.update(i === 0 ? 0.08 : 0.064);
    assertLightBark();
    hold(0.07, 0.07);
    assertLightBark();
    const beforeRelease = burst.style.transform;
    const beforeOpacity = burst.style.opacity;
    const beforeOffset = offset(burst);
    assert.ok(beforeOpacity > 0.7);
    release(0);
    assertLightBark();
    assert.equal(burst.style.transform, beforeRelease);
    assert.equal(burst.style.opacity, beforeOpacity);
    hud.update(0.016);
    assert.ok(offset(burst) > beforeOffset);
  }

  hud.update(0.064);
  hold(0.149, 0.149);
  assertLightBark();
  const goldOpacity = burst.style.opacity;
  hold(0.15, 0.001);
  assert.equal(label.textContent, '蓄力中');
  assert.equal(hint.textContent, '松开 · 4 米');
  assert.equal(action.classList.contains('charging'), true);
  assert.equal(action.classList.contains('calling'), false);
  assert.equal(meter.classList.contains('active'), true);
  assert.equal(power(), '13%');
  assert.ok(burst.style.opacity > 0 && burst.style.opacity < goldOpacity);
  const inhaleStart = offset(inhale);
  hold(0.24, 0.09);
  assert.ok(offset(inhale) < inhaleStart);
  assert.ok(inhale.style.opacity > 0);
  assert.equal(hint.textContent, '松开 · 8 米');
  assert.equal(power(), '20%');
  hold(0.75, 0.51);
  assert.equal(hint.textContent, '松开 · 11 米');
  assert.equal(power(), '63%');

  release(2);
  assert.equal(label.textContent, '轻叫');
  assert.equal(hint.textContent, '11 米');
  assert.equal(cue.classList.contains('loud'), false);
  assert.equal(cue.classList.contains('echoing'), true);
  assert.equal(meter.classList.contains('active'), false);
  const lightScale = scale(burst);

  dog.barkNeedsRelease = true;
  release(3);
  assert.ok(scale(burst) > lightScale);
  assert.equal(burst.style.opacity, 1);
  assert.ok(cue.classList.contains('loud'));
  assert.equal(label.textContent, '大叫');
  assert.equal(hint.textContent, '17 米');
  assert.equal(power(), '100%');
  assert.equal(meter.classList.contains('active'), true);
  hud.update(0.45);
  assert.equal(cue.hidden, true);
  assert.equal(label.textContent, '已大叫');
  assert.equal(hint.textContent, '松开 E 再叫');
  assert.equal(power(), '100%');
  hud.update(0.05);
  assert.equal(cue.hidden, true);
  dog.barkNeedsRelease = false;
  hud.update(0);
  assert.equal(label.textContent, '吠叫');
  assert.equal(power(), '0%');
  assert.equal(meter.classList.contains('active'), false);
});
