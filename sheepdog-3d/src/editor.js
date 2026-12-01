import { getLevelNames, getLevel, parseLevel, saveLevel, savePreviewLevel } from './game/level-loader.js';
import { createRandom } from './core/random.js';
import { clamp } from './core/math.js';
import { FIELD_BOUNDS, FIELD_WIDTH, FIELD_DEPTH } from './world/field.js';
import { clampGateWidth, createPenLayout, createStoneWallLayout, keepSpawnInsideStoneWall } from './world/enclosure-layout.js';
import { defaultProps, makePropParts, PROP_TYPES } from './world/prop-layout.js';
import { projectHull } from './world/meadow-cover.js';

const SCALE = 8;
const WIDTH = FIELD_WIDTH * SCALE;
const HEIGHT = FIELD_DEPTH * SCALE;
const COLORS = { rock: '#9297a6', tree: '#99bc71', hay: '#ebc06c' };
const SOIL = '#806044';
const DEFAULT_SIZE = { rock: 0.38, tree: 1, hay: 1 };
const stoneWall = createStoneWallLayout();

function canvasPoint([x, z]) {
  return [(x - FIELD_BOUNDS.minX) * SCALE, (z - FIELD_BOUNDS.minZ) * SCALE];
}

function snapped(value, step = 0.5) {
  return Math.round(value / step) * step;
}

function footprints(layout) {
  return layout.map(prop => {
    const path = new Path2D();
    for (const [, geometry] of makePropParts(prop, 0)) {
      const points = projectHull(geometry);
      geometry.dispose();
      if (!points.length) continue;
      for (const [i, { x, z }] of points.entries()) {
        const [cx, cy] = canvasPoint([x, z]);
        if (i === 0) path.moveTo(cx, cy);
        else path.lineTo(cx, cy);
      }
      path.closePath();
    }
    return path;
  });
}

function paintSegment(ctx, a, b, stroke) {
  const [ax, ay] = canvasPoint(a);
  const [bx, by] = canvasPoint(b);
  ctx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
  ctx.fillStyle = ctx.strokeStyle = SOIL;
  ctx.beginPath();
  if (a === b) {
    ctx.arc(ax, ay, stroke.radius * SCALE, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.lineWidth = stroke.radius * 2 * SCALE;
    ctx.lineCap = 'round';
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'source-over';
}

export function createEditor(canvas, outputEl) {
  const ctx = canvas.getContext('2d');
  const paintLayer = document.createElement('canvas');
  paintLayer.width = canvas.width = WIDTH;
  paintLayer.height = canvas.height = HEIGHT;
  const paintCtx = paintLayer.getContext('2d');
  let level = { ...getLevel('default'), sheep: [], seed: 123 };
  let mode = 'sheep';
  let radius = 1.2;
  let size = DEFAULT_SIZE.rock;
  let yaw = 0;
  let activeStroke = null;
  let pointer = null;
  let cachedLegacyKey = '';
  let cachedLegacyLayout;
  let cachedLayout;
  let cachedFootprints;

  function visibleProps(penPosition = createPenLayout(level.pen, FIELD_BOUNDS, level.sheep.length).position) {
    if (level.props !== undefined) return level.props;
    const key = JSON.stringify([level.seed, level.sheep.length, penPosition]);
    if (key !== cachedLegacyKey) {
      const rng = createRandom(level.seed);
      // 游戏先为地形和每只羊分出一个随机流，再为道具分流。
      rng.fork();
      for (const sheep of level.sheep) rng.fork();
      cachedLegacyLayout = defaultProps(FIELD_BOUNDS, penPosition, rng.fork());
      cachedLegacyKey = key;
    }
    return cachedLegacyLayout;
  }

  function propPaths(layout) {
    if (layout !== cachedLayout) {
      cachedLayout = layout;
      cachedFootprints = footprints(layout);
    }
    return cachedFootprints;
  }

  function drawPoint(pos, color, radius) {
    const [x, y] = canvasPoint(pos);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSegments(segments, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = segments[0].thickness * SCALE;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const { x1, z1, x2, z2 } of segments) {
      ctx.moveTo(...canvasPoint([x1, z1]));
      ctx.lineTo(...canvasPoint([x2, z2]));
    }
    ctx.stroke();
  }

  function draw() {
    ctx.fillStyle = '#547a44';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.drawImage(paintLayer, 0, 0);

    ctx.beginPath();
    ctx.strokeStyle = '#ffffff2b';
    ctx.lineWidth = 1;
    for (let x = -40; x <= 40; x += 10) {
      const [sx] = canvasPoint([x, 0]);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, HEIGHT);
    }
    for (let z = -30; z <= 30; z += 10) {
      const [, sy] = canvasPoint([0, z]);
      ctx.moveTo(0, sy);
      ctx.lineTo(WIDTH, sy);
    }
    ctx.stroke();

    const pen = createPenLayout(level.pen, FIELD_BOUNDS, level.sheep.length);
    drawSegments(stoneWall.segments, '#aba99d');
    drawSegments(pen.segments, '#d1aa72');
    for (const { x, z, gate } of pen.posts) drawPoint([x, z], SOIL, gate ? 2.6 : 1.7);

    const layout = visibleProps(pen.position);
    const paths = propPaths(layout);
    for (const [i, prop] of layout.entries()) {
      ctx.fillStyle = SOIL;
      ctx.strokeStyle = COLORS[prop.type];
      ctx.lineWidth = 1.3;
      ctx.fill(paths[i]);
      ctx.stroke(paths[i]);
    }

    const [x1, z1] = pen.toWorld(-pen.width / 2, 0);
    const [x2, z2] = pen.toWorld(pen.width / 2, 0);
    ctx.setLineDash([4, 3]);
    drawSegments([{ x1, z1, x2, z2, thickness: 0.24 }], '#f0c040');
    ctx.setLineDash([]);
    drawPoint(keepSpawnInsideStoneWall(level.dogStart, FIELD_BOUNDS, 0.7), '#60bafa', 6);
    for (const sheep of level.sheep) drawPoint(keepSpawnInsideStoneWall(sheep.pos, FIELD_BOUNDS), '#fff9ea', 4.5);

    if (pointer && mode === 'soil') {
      const [x, y] = canvasPoint(pointer);
      ctx.strokeStyle = '#fff9ea';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, radius * SCALE, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function sync() {
    if (outputEl) outputEl.value = JSON.stringify(level, null, 2);
  }

  function redraw() {
    draw();
    sync();
  }

  function restore(snapshot) {
    level = { ...snapshot, seed: Number.isInteger(snapshot.seed) ? snapshot.seed : 123 };
    activeStroke = null;
    paintCtx.clearRect(0, 0, WIDTH, HEIGHT);
    for (const stroke of level.bareGround) {
      for (const [i, p] of stroke.points.entries()) paintSegment(paintCtx, stroke.points[Math.max(0, i - 1)], p, stroke);
    }
    redraw();
  }

  function eventPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return [
      clamp((event.clientX - rect.left - canvas.clientLeft) / canvas.clientWidth, 0, 1) * FIELD_WIDTH + FIELD_BOUNDS.minX,
      clamp((event.clientY - rect.top - canvas.clientTop) / canvas.clientHeight, 0, 1) * FIELD_DEPTH + FIELD_BOUNDS.minZ
    ];
  }

  function removeProp(pos) {
    const layout = visibleProps();
    const paths = propPaths(layout);
    const [x, y] = canvasPoint(pos);
    const index = layout.findLastIndex((prop, i) => prop.type === mode &&
      (ctx.isPointInPath(paths[i], x, y) || Math.hypot(prop.pos[0] - pos[0], prop.pos[1] - pos[1]) < 0.38));
    if (index >= 0) level.props = layout.filter((_, i) => i !== index);
  }

  function freezeProps() {
    level.props ??= visibleProps();
  }

  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.button !== 2) return;
    const pos = eventPoint(event);
    const rightClick = event.button === 2;
    const spot = pos.map(value => snapped(value));
    if (mode === 'soil') {
      if (activeStroke) return;
      activeStroke = { radius, erase: rightClick, points: [pos] };
      level.bareGround.push(activeStroke);
      canvas.setPointerCapture(event.pointerId);
      paintSegment(paintCtx, pos, pos, activeStroke);
    } else if (PROP_TYPES.includes(mode)) {
      if (rightClick) removeProp(pos);
      else level.props = [...visibleProps(), { type: mode, pos: spot, size, yaw }];
    } else if (mode === 'sheep') {
      if (rightClick) {
        let nearest = -1;
        let gap = 1.5;
        for (const [i, sheep] of level.sheep.entries()) {
          const [x, z] = keepSpawnInsideStoneWall(sheep.pos, FIELD_BOUNDS);
          const distance = Math.hypot(pos[0] - x, pos[1] - z);
          if (distance < gap) {
            nearest = i;
            gap = distance;
          }
        }
        if (nearest >= 0) {
          freezeProps();
          level.sheep.splice(nearest, 1);
        }
      } else if (level.sheep.length < 12) {
        freezeProps();
        level.sheep.push({ pos: spot, personality: 'normal' });
      }
    } else if (!rightClick && mode === 'pen') {
      freezeProps();
      level.pen.pos = [spot[0], 0, spot[1]];
    } else if (!rightClick && mode === 'dog') {
      level.dogStart = spot;
    }
    redraw();
  });

  canvas.addEventListener('pointermove', event => {
    pointer = eventPoint(event);
    if (activeStroke && canvas.hasPointerCapture(event.pointerId)) {
      const last = activeStroke.points.at(-1);
      if (Math.hypot(pointer[0] - last[0], pointer[1] - last[1]) >= 0.12) {
        activeStroke.points.push(pointer);
        paintSegment(paintCtx, last, pointer, activeStroke);
      }
    }
    draw();
  });

  canvas.addEventListener('pointerup', event => {
    if (!activeStroke || !canvas.hasPointerCapture(event.pointerId)) return;
    const end = eventPoint(event);
    const last = activeStroke.points.at(-1);
    if (end[0] !== last[0] || end[1] !== last[1]) {
      activeStroke.points.push(end);
      paintSegment(paintCtx, last, end, activeStroke);
    }
    activeStroke = null;
    redraw();
  });
  canvas.addEventListener('lostpointercapture', () => {
    activeStroke = null;
    sync();
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    draw();
  });

  restore(level);

  return {
    setMode(value) {
      mode = value;
      if (PROP_TYPES.includes(value)) size = DEFAULT_SIZE[value];
      draw();
      return size;
    },
    setBrushRadius(value) { if (Number.isFinite(value)) radius = clamp(value, 0.25, 12); },
    setPropSize(value) { if (Number.isFinite(value)) size = clamp(value, 0.05, 12); },
    setPropYaw(degrees) { if (Number.isFinite(degrees)) yaw = degrees * Math.PI / 180; },
    setPenProp(key, value) {
      if (!Number.isFinite(value) || (key === 'width' && value <= 0)) return;
      level.pen[key] = key === 'width' ? clampGateWidth(value) : value;
      redraw();
    },
    clear() { if (level.sheep.length) freezeProps(); level.sheep = []; redraw(); },
    clearProps() { level.props = []; redraw(); },
    clearPaint() { restore({ ...level, bareGround: [] }); },
    getLevelData() { return structuredClone(level); },
    getLevelNames,
    saveAs(name) { saveLevel(name, level); },
    loadFrom(name) {
      const data = getLevel(name);
      if (data) restore(data);
    },
    importFromJson(json) { restore(parseLevel(json)); },
    preview() {
      savePreviewLevel(level);
      const url = new URL('./', location.href);
      url.searchParams.set('preview', '1');
      if (!window.open(url.href, '_blank')) throw new Error('浏览器拦截了游戏预览窗口');
    }
  };
}
