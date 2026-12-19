const KEY_BINDINGS = {
  KeyW: 'forward',
  KeyS: 'back',
  KeyA: 'left',
  KeyD: 'right',
  Space: 'jump',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  KeyE: 'bark',
  ArrowLeft: 'turnL',
  ArrowRight: 'turnR',
  ArrowUp: 'turnU',
  ArrowDown: 'turnD'
};

const MOUSE_SENS = 0.0021;
const KEY_TURN_RATE = 2.1;
const MAX_MOUSE_STEP = 400;

export function createInput(context) {
  const canvas = context.renderer.domElement;
  const down = new Set();
  const pressedSet = new Set();
  // Keep every completed press, even when several taps land in one render frame.
  const barkReleases = [];
  let barkStart = 0;
  let enabled = true;

  const api = {
    move: { x: 0, y: 0 },
    look: { dx: 0, dy: 0 },
    sprint: false,
    locked: false,
    sensitivity: 1,
    invertY: false,

    down(action) { return down.has(action); },
    pressed(action) { return pressedSet.has(action); },
    barkReleases,
    get barkNow() { return performance.now() / 1000; },
    get barkStart() { return barkStart / 1000; },
    cancelBark,

    update(dt) {
      let x = (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0);
      let y = (down.has('forward') ? 1 : 0) - (down.has('back') ? 1 : 0);
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      api.move.x = x;
      api.move.y = y;
      api.sprint = down.has('sprint');

      const turnX = (down.has('turnR') ? 1 : 0) - (down.has('turnL') ? 1 : 0);
      const turnY = (down.has('turnD') ? 1 : 0) - (down.has('turnU') ? 1 : 0);
      if (turnX) api.look.dx += turnX * KEY_TURN_RATE * dt;
      if (turnY) api.look.dy += turnY * KEY_TURN_RATE * 0.6 * dt;
    },

    endFrame() {
      pressedSet.clear();
      barkReleases.length = 0;
      api.look.dx = 0;
      api.look.dy = 0;
    },

    setEnabled(active) {
      enabled = active;
      if (!enabled) {
        releaseAll();
        api.endFrame();
        if (api.locked) document.exitPointerLock();
      }
    },

    requestLock() {
      if (!enabled || api.locked || !canvas.requestPointerLock) return;
      try {
        const p = canvas.requestPointerLock();
        if (p && p.catch) p.catch(() => {});
      } catch (err) {
        console.warn('[input] pointer lock unavailable:', err);
      }
    },

    destroy() {
      offReset();
      removeEventListener('keydown', onKeyDown);
      removeEventListener('keyup', onKeyUp);
      removeEventListener('blur', releaseAll);
      removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('click', api.requestLock);
      document.removeEventListener('pointerlockchange', onLockChange);
    }
  };

  function isTypingTarget(t) {
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON');
  }

  function onKeyDown(e) {
    const action = KEY_BINDINGS[e.code];
    if (!enabled || !action || isTypingTarget(e.target)) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (e.repeat || down.has(action)) return;
    if (action === 'bark') barkStart = e.timeStamp;
    pressedSet.add(action);
    down.add(action);
  }

  function onKeyUp(e) {
    const action = KEY_BINDINGS[e.code];
    // Rendering can stall between physical key-up and delivery of the event.
    if (action === 'bark' && down.has(action)) {
      barkReleases.push({ start: barkStart / 1000, end: e.timeStamp / 1000 });
    }
    if (action) down.delete(action);
  }

  function cancelBark() {
    down.delete('bark');
    pressedSet.delete('bark');
    barkReleases.length = 0;
    context.gamepad?.cancelBark();
    for (const dog of context.dogs ?? []) dog.cancelBark?.();
    context.barkAudio?.stop();
  }

  function releaseAll() {
    down.clear();
    pressedSet.clear();
    cancelBark();
    api.move.x = 0;
    api.move.y = 0;
    api.sprint = false;
  }

  function onMouseMove(e) {
    if (!enabled || !api.locked) return;
    const mx = e.movementX || 0;
    const my = e.movementY || 0;
    if (Math.abs(mx) > MAX_MOUSE_STEP || Math.abs(my) > MAX_MOUSE_STEP) return;
    api.look.dx += mx * MOUSE_SENS * api.sensitivity;
    api.look.dy += my * MOUSE_SENS * api.sensitivity * (api.invertY ? -1 : 1);
  }

  function onLockChange() {
    const locked = document.pointerLockElement === canvas;
    if (locked && !enabled) {
      document.exitPointerLock();
      return;
    }
    if (api.locked === locked) return;
    api.locked = locked;
    context.events.emit('input:lock', { locked });
  }

  addEventListener('keydown', onKeyDown);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', releaseAll);
  addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('click', api.requestLock);
  document.addEventListener('pointerlockchange', onLockChange);
  const offReset = context.events.on('game:reset', cancelBark);

  return api;
}

export { KEY_BINDINGS };
