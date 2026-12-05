import { getLevelNames, getLevel, parseLevel, saveLevel, savePreviewLevel } from './game/level-loader.js';
import { clamp } from './core/math.js';
import { createPropEditor, snapped } from './editor-props.js';
import { normalizeSheepPersonality, SHEEP_PERSONALITY_LABELS } from './entities/sheep-personalities.js';
import { getFieldBounds } from './world/field.js';
import { clampGateWidth, createLevelPenLayouts, createStoneWallLayout, keepSpawnInsideStoneWall } from './world/enclosure-layout.js';
import { createLevelRandom, resolveLevelSeed } from './world/level-random.js';
import { resolveLevelProps } from './world/prop-layout.js';
import { createTerrainHeights } from './world/terrain-heights.js';

const WIDTH = 768;
const SOIL = '#806044';
const SHEEP_COLORS = { normal: '#fff9ea', timid: '#efbaff', foodie: '#ffd268', mischievous: '#ffac78', leader: '#91d7ff' };
const TEAM_COLORS = { red: '#e7534f', blue: '#4598ff' };

export function createEditor(canvas, outputEl, onChange = () => {}) {
  const ctx = canvas.getContext('2d');
  const paintLayer = document.createElement('canvas');
  const paintCtx = paintLayer.getContext('2d');
  let level;
  let bounds;
  let fieldWidth;
  let fieldDepth;
  let pixelsPerMeter;
  let stoneWall;
  let sheepLimit;
  let mode = 'sheep';
  let sheepPersonality = 'normal';
  let sheepTeam = 'red';
  let selectedSheep = null;
  let radius = 1.2;
  let size = 1;
  let yaw = 0;
  let preset = 'rock-small';
  let activeStroke = null;
  let pointer = null;
  let cachedLegacyKey = '';
  let cachedLegacyLayout;
  let terrainHeight;
  const props = createPropEditor({
    ctx,
    toCanvas: canvasPoint,
    getBounds: () => bounds,
    getLayout: visibleProps,
    setLayout: layout => { level.props = layout; },
    ground: (x, z) => terrainHeight(x, z)
  });

  function canvasPoint([x, z]) {
    return [(x - bounds.minX) * pixelsPerMeter, (z - bounds.minZ) / fieldDepth * canvas.height];
  }

  function paintSegment(a, b, stroke) {
    const [ax, ay] = canvasPoint(a);
    const [bx, by] = canvasPoint(b);
    paintCtx.globalCompositeOperation = stroke.erase ? 'destination-out' : 'source-over';
    paintCtx.fillStyle = paintCtx.strokeStyle = SOIL;
    paintCtx.beginPath();
    if (a === b) {
      paintCtx.arc(ax, ay, stroke.radius * pixelsPerMeter, 0, Math.PI * 2);
      paintCtx.fill();
    } else {
      paintCtx.lineWidth = stroke.radius * 2 * pixelsPerMeter;
      paintCtx.lineCap = 'round';
      paintCtx.moveTo(ax, ay);
      paintCtx.lineTo(bx, by);
      paintCtx.stroke();
    }
    paintCtx.globalCompositeOperation = 'source-over';
  }

  function visibleProps(penPosition = createLevelPenLayouts(level, bounds)[0].position) {
    if (level.props !== undefined) return level.props;
    const key = JSON.stringify([level.seed, level.fieldScale, level.sheep.length, penPosition]);
    if (key !== cachedLegacyKey) {
      const { props: rng } = createLevelRandom(level.seed, level.sheep.length);
      cachedLegacyLayout = resolveLevelProps(level, bounds, penPosition, rng);
      cachedLegacyKey = key;
    }
    return cachedLegacyLayout;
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
    ctx.lineWidth = segments[0].thickness * pixelsPerMeter;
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
    ctx.fillRect(0, 0, WIDTH, canvas.height);
    ctx.drawImage(paintLayer, 0, 0);

    ctx.beginPath();
    ctx.strokeStyle = '#ffffff2b';
    ctx.lineWidth = 1;
    for (let x = Math.ceil(bounds.minX / 10) * 10; x < bounds.maxX; x += 10) {
      const [sx] = canvasPoint([x, 0]);
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, canvas.height);
    }
    for (let z = Math.ceil(bounds.minZ / 10) * 10; z < bounds.maxZ; z += 10) {
      const [, sy] = canvasPoint([0, z]);
      ctx.moveTo(0, sy);
      ctx.lineTo(WIDTH, sy);
    }
    ctx.stroke();

    const pens = createLevelPenLayouts(level, bounds);
    drawSegments(stoneWall.segments, '#aba99d');
    for (const pen of pens) {
      drawSegments(pen.segments, TEAM_COLORS[pen.team] ?? '#d1aa72');
      for (const { x, z, gate } of pen.posts) drawPoint([x, z], SOIL, gate ? 2.6 : 1.7);
    }

    props.draw(visibleProps(pens[0].position), mode, pointer, preset, size, yaw);

    ctx.setLineDash([4, 3]);
    for (const pen of pens) {
      const [x1, z1] = pen.toWorld(-pen.width / 2, 0);
      const [x2, z2] = pen.toWorld(pen.width / 2, 0);
      drawSegments([{ x1, z1, x2, z2, thickness: 0.24 }], '#f0c040');
    }
    ctx.setLineDash([]);
    drawPoint(keepSpawnInsideStoneWall(level.dogStart, bounds, 0.7), '#60bafa', 6);
    for (const sheep of level.sheep) {
      const pos = keepSpawnInsideStoneWall(sheep.pos, bounds);
      if (level.pens) drawPoint(pos, TEAM_COLORS[sheep.team], 6.5);
      drawPoint(pos, SHEEP_COLORS[normalizeSheepPersonality(sheep.personality)], 4.5);
    }
    if (selectedSheep) {
      const [x, y] = canvasPoint(keepSpawnInsideStoneWall(selectedSheep.pos, bounds));
      ctx.strokeStyle = '#a2f3ff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (pointer && mode === 'soil') {
      const [x, y] = canvasPoint(pointer);
      ctx.strokeStyle = '#fff9ea';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, radius * pixelsPerMeter, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function sync() {
    if (outputEl) outputEl.value = JSON.stringify(level, null, 2);
  }

  function redraw() {
    draw();
    sync();
    onChange();
  }

  function restore(snapshot) {
    level = { ...snapshot, seed: resolveLevelSeed(snapshot) };
    bounds = getFieldBounds(level);
    fieldWidth = bounds.maxX - bounds.minX;
    fieldDepth = bounds.maxZ - bounds.minZ;
    pixelsPerMeter = WIDTH / fieldWidth;
    paintLayer.width = canvas.width = WIDTH;
    paintLayer.height = canvas.height = Math.round(fieldDepth * pixelsPerMeter);
    canvas.style.setProperty('--field-aspect', canvas.width / canvas.height);
    stoneWall = createStoneWallLayout(bounds);
    sheepLimit = Math.max(level.fieldScale > 1 ? 50 : 12, level.sheep.length);
    terrainHeight = createTerrainHeights(createLevelRandom(level.seed, level.sheep.length).terrain, bounds).getHeightAt;
    props.reset();
    selectedSheep = null;
    activeStroke = null;
    pointer = null;
    for (const stroke of level.bareGround) {
      for (const [i, p] of stroke.points.entries()) paintSegment(stroke.points[Math.max(0, i - 1)], p, stroke);
    }
    redraw();
  }

  function eventPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return [
      clamp((event.clientX - rect.left - canvas.clientLeft) / canvas.clientWidth, 0, 1) * fieldWidth + bounds.minX,
      clamp((event.clientY - rect.top - canvas.clientTop) / canvas.clientHeight, 0, 1) * fieldDepth + bounds.minZ
    ];
  }

  function freezeProps() {
    level.props ??= visibleProps();
  }

  function nearestSheepIndex(pos) {
    let nearest = -1;
    let gap = 1.5;
    for (const [i, sheep] of level.sheep.entries()) {
      const [x, z] = keepSpawnInsideStoneWall(sheep.pos, bounds);
      const distance = Math.hypot(pos[0] - x, pos[1] - z);
      if (distance < gap) {
        nearest = i;
        gap = distance;
      }
    }
    return nearest;
  }

  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 && event.button !== 2) return;
    const pos = eventPoint(event);
    const rightClick = event.button === 2;
    const spot = [
      clamp(snapped(pos[0]), bounds.minX, bounds.maxX),
      clamp(snapped(pos[1]), bounds.minZ, bounds.maxZ)
    ];
    if (mode === 'soil') {
      if (activeStroke) return;
      activeStroke = { radius, erase: rightClick, points: [pos] };
      level.bareGround.push(activeStroke);
      canvas.setPointerCapture(event.pointerId);
      paintSegment(pos, pos, activeStroke);
    } else if (mode === 'select') {
      if (!rightClick && props.start(pos)) canvas.setPointerCapture(event.pointerId);
    } else if (['rock', 'tree', 'hay'].includes(mode)) {
      if (rightClick) props.removeAt(mode, pos);
      else props.add(mode, preset, spot, size, yaw);
    } else if (mode === 'sheep' || mode === 'sheep-edit') {
      if (rightClick) {
        const nearest = nearestSheepIndex(pos);
        if (nearest >= 0) {
          freezeProps();
          const [removed] = level.sheep.splice(nearest, 1);
          if (removed === selectedSheep) selectedSheep = null;
        }
      } else if (mode === 'sheep-edit') {
        selectedSheep = level.sheep[nearestSheepIndex(pos)] ?? null;
      } else if (level.sheep.length < sheepLimit) {
        freezeProps();
        const sheep = { pos: spot, personality: sheepPersonality };
        if (level.pens) sheep.team = sheepTeam;
        level.sheep.push(sheep);
      }
    } else if (!rightClick && mode === 'pen' && !level.pens) {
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
        paintSegment(last, pointer, activeStroke);
      }
    }
    if (mode === 'select' && canvas.hasPointerCapture(event.pointerId)) props.move(pointer);
    draw();
  });

  canvas.addEventListener('pointerup', event => {
    if (!canvas.hasPointerCapture(event.pointerId)) return;
    const end = eventPoint(event);
    if (activeStroke) {
      const last = activeStroke.points.at(-1);
      if (end[0] !== last[0] || end[1] !== last[1]) {
        activeStroke.points.push(end);
        paintSegment(last, end, activeStroke);
      }
      activeStroke = null;
    }
    props.end(end);
    redraw();
  });
  canvas.addEventListener('lostpointercapture', () => {
    activeStroke = null;
    props.end();
    redraw();
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = null;
    draw();
  });

  restore({ ...getLevel('default'), sheep: [] });

  return {
    setMode(value) {
      mode = value;
      if (value === 'rock') preset = 'rock-small';
      if (value === 'hay') preset = 'hay-1';
      size = 1;
      props.clearSelection();
      if (value !== 'sheep-edit') selectedSheep = null;
      redraw();
    },
    getSheepView() {
      return {
        sheep: level.sheep.map(({ pos, personality }) => {
          const known = normalizeSheepPersonality(personality);
          return { pos: [...pos], personality: known, unknown: personality !== undefined && personality !== known };
        }),
        selected: level.sheep.indexOf(selectedSheep),
        limit: sheepLimit,
        hasTeams: Boolean(level.pens)
      };
    },
    selectSheep(index) {
      selectedSheep = mode === 'sheep-edit' && Number.isInteger(index) ? level.sheep[index] ?? null : null;
      redraw();
    },
    setSheepPersonality(value) {
      if (typeof value === 'string' && Object.hasOwn(SHEEP_PERSONALITY_LABELS, value)) sheepPersonality = value;
    },
    setSheepTeam(value) {
      if (Object.hasOwn(TEAM_COLORS, value)) sheepTeam = value;
    },
    editSheepPersonality(value) {
      if (!selectedSheep || typeof value !== 'string' || !Object.hasOwn(SHEEP_PERSONALITY_LABELS, value)) return;
      selectedSheep.personality = value;
      redraw();
    },
    setPropPreset(value) { preset = value; draw(); },
    setBrushRadius(value) { if (Number.isFinite(value)) radius = clamp(value, 0.25, 12); },
    setPropSize(value) { if (Number.isFinite(value)) { size = clamp(value, 0.05, 12); draw(); } },
    setPropYaw(degrees) { if (Number.isFinite(degrees)) { yaw = (degrees % 360) * Math.PI / 180; draw(); } },
    getPropView() { return mode === 'select' ? props.view() : null; },
    editProps(edit) { edit(props); redraw(); },
    setPenProp(key, value) {
      if (level.pens || !Number.isFinite(value) || (key === 'width' && value <= 0)) return;
      level.pen[key] = key === 'width' ? clampGateWidth(value) : value;
      redraw();
    },
    clear() {
      if (level.sheep.length) freezeProps();
      level.sheep = [];
      selectedSheep = null;
      redraw();
    },
    clearProps() { level.props = []; props.clearSelection(); redraw(); },
    clearPaint() {
      level.bareGround = [];
      activeStroke = null;
      paintCtx.clearRect(0, 0, WIDTH, canvas.height);
      redraw();
    },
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
