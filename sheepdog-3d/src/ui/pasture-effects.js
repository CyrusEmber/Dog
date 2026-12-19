import { Vector3 } from 'three';
import { localDistance } from '../game/pasture-feedback.js';

const INK = '#254638';
const BROWN = '#694026';
const PAPER = '#fffbe3';
const GOLD = '#ffce57';
const ORANGE = '#ff974c';
const LEAVES = ['#bde767', '#81cc55', '#d8ef7b'];
const clamp01 = value => Math.max(0, Math.min(1, value));
const distanceXZ = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function makePool(size) {
  return Array.from({ length: size }, () => ({
    pos: new Vector3(), type: '', age: 0, duration: 0
  }));
}

function activate(slot, type, id, pos, duration) {
  slot.type = type;
  slot.id = id;
  slot.pos.copy(pos);
  slot.age = 0;
  slot.duration = duration;
}

function leaf(ctx, x, y, angle, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size, size);
  ctx.beginPath();
  ctx.moveTo(-2, 7);
  ctx.quadraticCurveTo(-7, -3, 7, -9);
  ctx.quadraticCurveTo(6, 1, -2, 7);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-2, 5);
  ctx.quadraticCurveTo(1, -2, 5, -6);
  ctx.strokeStyle = '#537b39';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function sparkle(ctx, x, y, size, color = GOLD) {
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.quadraticCurveTo(x + size * 0.19, y - size * 0.18, x + size * 0.74, y);
  ctx.quadraticCurveTo(x + size * 0.17, y + size * 0.16, x, y + size);
  ctx.quadraticCurveTo(x - size * 0.17, y + size * 0.16, x - size * 0.74, y);
  ctx.quadraticCurveTo(x - size * 0.19, y - size * 0.18, x, y - size);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = BROWN;
  ctx.lineWidth = 1.3;
  ctx.fill();
  ctx.stroke();
}

function exclamation(ctx, x, y, angle, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(-3.7, -20);
  ctx.quadraticCurveTo(0, -23, 3.8, -20);
  ctx.lineTo(1.9, -7.4);
  ctx.quadraticCurveTo(0, -5.7, -1.9, -7.4);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.strokeStyle = BROWN;
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -2.5, 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function ray(ctx, x1, y1, x2, y2, color, width) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = BROWN;
  ctx.lineWidth = width + 2;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function paintBite(ctx, effect, x, y, scale, quality, reduced) {
  const t = clamp01(effect.age / effect.duration);
  const travel = reduced ? 0.22 : t;
  const count = reduced ? 1 : quality === 'high' ? 3 : 2;
  const direction = effect.serial % 2 ? 1 : -1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = reduced ? 1 : Math.min(1, 0.55 + t * 7, (1 - t) * 3.5);
  for (let i = 0; i < count; i++) {
    const spread = i === 0 ? -0.78 : i === 1 ? 0.95 : 0.28;
    const dx = direction * spread * (4 + travel * 25);
    const dy = -(7 + (37 + i * 7) * travel - (30 + i * 5) * travel * travel);
    leaf(ctx, dx, dy, spread * 0.55 + direction * spread * travel * 2.4,
      (0.84 + i * 0.08) * (1 - travel * 0.22), LEAVES[(i + effect.serial) % LEAVES.length]);
  }
  if (!reduced && quality !== 'low') {
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.arc(direction * (10 + travel * 20), -6 - 29 * travel + 23 * travel * travel, 1.4, 0, Math.PI * 2);
    ctx.moveTo(-direction * (1 + travel * 9) + 1, -8 - 37 * travel + 24 * travel * travel);
    ctx.arc(-direction * (1 + travel * 9), -8 - 37 * travel + 24 * travel * travel, 1, 0, Math.PI * 2);
    ctx.fill();
  }
  if (effect.serial % 3 === 0 && t < 0.35 && quality !== 'low') {
    ctx.globalAlpha *= 1 - t / 0.35;
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.moveTo(-6, -2); ctx.lineTo(-11, -7);
    ctx.moveTo(4, -3); ctx.lineTo(8, -10);
    ctx.stroke();
  }
  ctx.restore();
}

function paintEmotion(ctx, effect, x, y, scale, reduced) {
  const fright = effect.type === 'fright';
  const enter = clamp01(effect.age / 0.14);
  const pop = reduced ? 1 : 0.7 + 0.3 * enter + 0.14 * Math.sin(enter * Math.PI);
  const opacity = reduced ? 1 : Math.min(1, 0.54 + enter, (effect.duration - effect.age) / 0.2);
  const color = fright ? ORANGE : GOLD;
  ctx.save();
  ctx.translate(x, y - (reduced ? 3 : 5 + enter * 3));
  ctx.scale(scale * pop, scale * pop);
  ctx.globalAlpha = opacity;
  if (fright) {
    exclamation(ctx, -5, 0, -0.2, color);
    exclamation(ctx, 7, -4, 0.23, color);
    ray(ctx, -16, -5, -24, -11, color, 2.6);
    ray(ctx, -16, -15, -21, -23, color, 2.2);
    ray(ctx, 17, -9, 24, -16, color, 2.6);
    ray(ctx, 13, -22, 16, -29, PAPER, 1.7);
  } else {
    exclamation(ctx, 0, 0, -0.09, GOLD);
    ray(ctx, -9, -5, -14, -9, PAPER, 1.8);
    ray(ctx, 10, -5, 15, -10, PAPER, 1.8);
  }
  ctx.restore();
}

function paintEntry(ctx, effect, x, y, scale, quality, reduced) {
  const { age, duration, count, final } = effect;
  const enter = clamp01(age / 0.16);
  const burst = clamp01(age / (final ? 0.87 : 0.6));
  const spread = reduced ? 0.7 : 0.18 + 0.82 * (1 - (1 - burst) ** 2);
  const stars = reduced ? 2 : (final ? 8 : 5) - (quality === 'low' ? 2 : 0);
  const pop = reduced ? 1 : 0.75 + enter * 0.25 + 0.18 * Math.sin(enter * Math.PI);
  ctx.save();
  ctx.translate(x, y - 6 - (reduced ? 0 : 8 * enter));
  ctx.scale(scale, scale);
  if (burst < 1) {
    ctx.globalAlpha = reduced ? 1 : Math.min(1, 0.65 + age * 12, (1 - burst) * 3);
    for (let i = 0; i < stars; i++) {
      // The rays fan outward from the gate, leaving the middle free for the tally.
      const side = i % 2 ? 1 : -1;
      const rayIndex = Math.floor(i / 2);
      const dx = side * (22 + spread * (16 + (rayIndex % 2) * 23));
      const dy = (rayIndex - 1.1) * (9 + spread * 17) - (final ? 8 : 0);
      sparkle(ctx, dx, dy, (rayIndex % 2 === 0 ? 7.4 : 4.7) * (1 - burst * 0.28), i % 3 ? GOLD : PAPER);
    }
  }
  ctx.globalAlpha = reduced ? 1 : Math.min(1, 0.6 + enter, (duration - age) / 0.24);
  ctx.scale(pop, pop);
  ctx.font = `900 ${final ? 30 : 25}px "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4.4;
  ctx.strokeStyle = BROWN;
  ctx.strokeText(`+${count}`, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillText(`+${count}`, 0, 0);
  ctx.restore();
}

export function createPastureEffects(root, context) {
  const { camera, dog, events } = context;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext?.('2d');
  if (!ctx || !camera || !dog?.position || !events) return () => {};
  canvas.className = 'pasture-effects';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  root.prepend(canvas);

  const bites = makePool(5);
  const emotions = makePool(4);
  const entries = makePool(4);
  const pools = [bites, emotions, entries];
  const projected = new Vector3();
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const used = Array.from({ length: emotions.length + entries.length }, () => ({ x: 0, y: 0, half: 0 }));
  let usedCount = 0;
  let serial = 0;
  let width = 0, height = 0, lastDpr = 0;
  const quality = () => context.quality?.name ?? 'high';
  const playing = () => !context.settings?.panel.open && (context.flow?.state ?? 'playing') === 'playing';

  function startBite({ id, pos }) {
    if (!playing() || !pos || localDistance(context, pos) > 15) return;
    const limit = quality() === 'low' ? 2 : quality() === 'medium' ? 3 : bites.length;
    if (bites.some(bite => bite.type && (bite.id === id || distanceXZ(bite.pos, pos) < 1.1))) return;
    const slot = bites.slice(0, limit).find(bite => !bite.type);
    if (!slot) return;
    activate(slot, 'bite', id, pos, reducedMotion?.matches ? 0.32 : 0.52);
    slot.serial = serial++;
  }

  function startEmotion(type, { id, pos }) {
    if (!playing() || !pos || localDistance(context, pos) > (type === 'fright' ? 22 : 15)) return;
    const limit = quality() === 'low' ? 2 : quality() === 'medium' ? 3 : emotions.length;
    const available = emotions.slice(0, limit);
    let slot = available.find(emotion => emotion.type && emotion.id === id);
    if (slot?.type === 'fright' || slot?.type === type) return;
    slot ??= available.find(emotion => !emotion.type);
    if (!slot && type === 'fright') slot = available.find(emotion => emotion.type === 'alert');
    if (!slot) return;
    activate(slot, type, id, pos, type === 'fright' ? 0.82 : 0.63);
  }

  function startEntry({ id, pos, count, final }) {
    if (!pos || (!playing() && !context.celebrating && !(final && context.flow?.state === 'victory'))) return;
    const slot = entries.find(entry => entry.type && distanceXZ(entry.pos, pos) < 0.5) ??
      entries.find(entry => !entry.type) ?? entries.reduce((oldest, entry) => entry.age > oldest.age ? entry : oldest);
    activate(slot, 'entry', id, pos, final ? 1.35 : 0.98);
    slot.count = count;
    slot.final = !!final;
  }

  function clear() {
    for (const pool of pools) for (const slot of pool) slot.type = '';
    canvas.hidden = true;
  }

  events.on('pasture:bite', startBite);
  events.on('pasture:alert', data => startEmotion('alert', data));
  events.on('pasture:fright', data => startEmotion('fright', data));
  events.on('pasture:entry', startEntry);
  events.on('game:reset', () => { clear(); serial = 0; });

  function project(pos, lift) {
    projected.copy(pos);
    projected.y += lift;
    projected.applyMatrix4(camera.matrixWorldInverse);
    if (projected.z >= -camera.near) return false;
    projected.applyMatrix4(camera.projectionMatrix);
    if (Math.abs(projected.z) > 1 || Math.abs(projected.x) > 0.97 || Math.abs(projected.y) > 0.91) return false;
    projected.x = (projected.x + 1) * width * 0.5;
    projected.y = (1 - projected.y) * height * 0.5;
    return true;
  }

  function reserve(x, y, half) {
    for (let i = 0; i < usedCount; i++) {
      const other = used[i];
      if (Math.abs(x - other.x) < half + other.half && Math.abs(y - other.y) < 43) return false;
    }
    const slot = used[usedCount++];
    slot.x = x; slot.y = y; slot.half = half;
    return true;
  }

  return function update(dt, hidden) {
    if (hidden) { clear(); return; }
    let active = false;
    for (const pool of pools) {
      for (const slot of pool) {
        if (!slot.type) continue;
        slot.age += dt;
        if (slot.age >= slot.duration) slot.type = '';
        active ||= !!slot.type;
      }
    }
    if (!active) {
      if (!canvas.hidden) canvas.hidden = true;
      return;
    }

    const level = quality();
    const dpr = Math.min(window.devicePixelRatio || 1, level === 'low' ? 1 : level === 'medium' ? 1.3 : 1.75);
    if (width !== window.innerWidth || height !== window.innerHeight || lastDpr !== dpr) {
      width = window.innerWidth;
      height = window.innerHeight;
      lastDpr = dpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    canvas.hidden = false;
    camera.updateMatrixWorld();
    usedCount = 0;
    const reduced = !!reducedMotion?.matches;
    const size = Math.min(1.14, Math.max(0.8, height / 720));

    // Gate feedback has priority over other marks occupying the same screen area.
    for (const final of [true, false]) {
      for (const entry of entries) {
        if (!entry.type || entry.final !== final || !project(entry.pos, 2.25)) continue;
        if (reserve(projected.x, projected.y, 58 * size)) paintEntry(ctx, entry, projected.x, projected.y, size, level, reduced);
      }
    }
    const emotionLimit = level === 'low' ? 2 : level === 'medium' ? 3 : emotions.length;
    for (const type of ['fright', 'alert']) {
      for (let i = 0; i < emotionLimit; i++) {
        const effect = emotions[i];
        if (effect.type !== type) continue;
        const sheep = context.sheep?.list[effect.id];
        const pos = sheep?.id === effect.id ? sheep.position : effect.pos;
        const distance = localDistance(context, pos);
        if (distance > (type === 'fright' ? 22 : 15)) continue;
        const lift = (sheep?.model?.userData.footprint?.height ?? 1.3) + 0.15;
        const scale = size * Math.max(0.74, 1 - distance * 0.014);
        if (project(pos, lift) && reserve(projected.x, projected.y, (type === 'fright' ? 30 : 23) * scale)) {
          paintEmotion(ctx, effect, projected.x, projected.y, scale, reduced);
        }
      }
    }
    const biteLimit = level === 'low' ? 2 : level === 'medium' ? 3 : bites.length;
    for (let i = 0; i < biteLimit; i++) {
      const bite = bites[i];
      if (!bite.type) continue;
      const distance = localDistance(context, bite.pos);
      if (distance > 15 || !project(bite.pos, 0)) continue;
      paintBite(ctx, bite, projected.x, projected.y, size * Math.max(0.68, 1 - distance * 0.026), level, reduced);
    }
  };
}
