import { clamp } from '../core/math.js';
import { createLevelPenLayouts, keepSpawnInsideStoneWall } from '../world/enclosure-layout.js';
import { sampleSheepScale, sheepSpawnRadius } from '../world/sheep-size.js';
import { FIELD_WIDTH, getFieldBounds } from '../world/field.js';
import { createLevelRandom, resolveLevelSeed } from '../world/level-random.js';
import { resolveLevelProps } from '../world/prop-layout.js';

const WIDTH = 376;
const HEIGHT = 200;

function ellipse(ctx, x, y, rx, ry, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function paintField(ctx) {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT * .28);
  sky.addColorStop(0, '#a8bdba');
  sky.addColorStop(1, '#eadbb4');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT * .3);
  ellipse(ctx, 82, HEIGHT * .3, 123, 28, '#789455');
  ellipse(ctx, 320, HEIGHT * .29, 167, 29, '#6d8750');
  const grass = ctx.createLinearGradient(0, HEIGHT * .24, WIDTH * .3, HEIGHT);
  grass.addColorStop(0, '#859a4d');
  grass.addColorStop(.6, '#597433');
  grass.addColorStop(1, '#47632b');
  ctx.fillStyle = grass;
  ctx.fillRect(0, HEIGHT * .225, WIDTH, HEIGHT);

  for (let i = 1; i <= 465; i++) {
    const x = i * 71 % WIDTH;
    const y = HEIGHT * .225 + (i * 37 % 154);
    ctx.fillStyle = i % 5 ? '#dbdc8136' : '#20392236';
    ctx.fillRect(x, y, 1 + (i % 3), 1);
  }
}

function paintPen(ctx, { segments, posts }, project, symbolScale) {
  ctx.lineCap = 'round';
  for (const segment of segments) {
    const [x1, y1, s1] = project(segment.x1, segment.z1);
    const [x2, y2, s2] = project(segment.x2, segment.z2);
    for (const height of [2, 5]) {
      ctx.strokeStyle = height === 5 ? '#c29862' : '#8d6a46';
      ctx.lineWidth = 1.8 * symbolScale;
      ctx.beginPath();
      ctx.moveTo(x1, y1 - height * s1);
      ctx.lineTo(x2, y2 - height * s2);
      ctx.stroke();
    }
  }
  for (const post of posts) {
    const [x, y, scale] = project(post.x, post.z);
    const height = (post.gate ? 8 : 6) * scale;
    ctx.fillStyle = '#735032';
    ctx.fillRect(x - scale, y - height, 2 * scale, height);
    ctx.fillStyle = '#d8ab71';
    ctx.fillRect(x - scale, y - height, 2 * scale, scale);
  }
}

function paintAnimal(ctx, x, y, scale, sheep) {
  ellipse(ctx, x, y, 6.4 * scale, 2.4 * scale, '#26381754');
  ellipse(ctx, x, y - 3.7 * scale, 5.1 * scale, 3.6 * scale, sheep ? '#ded9c4' : '#413b31');
  ellipse(ctx, x - scale, y - 5 * scale, 3.8 * scale, 2.8 * scale, sheep ? '#fff9e4' : '#e1d7bb');
  ellipse(ctx, x + 4.1 * scale, y - 4.8 * scale, 2.3 * scale, 2 * scale, sheep ? '#a58f77' : '#302e2a');
}

function paintProp(ctx, x, y, scale, prop) {
  const size = scale * clamp(Math.sqrt(prop.size ?? 1), .6, 2);
  ellipse(ctx, x, y, 9 * size, 3.5 * size, '#26381752');
  if (prop.type === 'tree') {
    ctx.fillStyle = '#76502f';
    ctx.fillRect(x - 1.4 * size, y - 11 * size, 2.8 * size, 11 * size);
    ellipse(ctx, x, y - 14 * size, 9 * size, 9 * size, '#3d662e');
    ellipse(ctx, x - 2.5 * size, y - 17 * size, 6.2 * size, 6.1 * size, '#709344');
  } else if (prop.type === 'hay') {
    ellipse(ctx, x, y - 3 * size, 7.6 * size, 4.9 * size, '#b58a3a');
    ellipse(ctx, x - 2.4 * size, y - 3.4 * size, 5 * size, 4.3 * size, '#d4ac58');
  } else {
    ellipse(ctx, x, y - 3 * size, 8.1 * size, 3.8 * size, '#6e7470');
    ellipse(ctx, x - 1.8 * size, y - 4.8 * size, 5.8 * size, 3.4 * size, '#a0a398');
  }
}

function mapMarkers(items, limit, kind) {
  const markers = [];
  const step = Math.max(1, Math.ceil(items.length / limit));
  for (let i = 0; i < items.length; i += step) markers.push({ kind, item: items[i] });
  return markers;
}

export function createLevelPreview(level) {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const bounds = getFieldBounds(level);
  const fieldWidth = bounds.maxX - bounds.minX;
  const fieldDepth = bounds.maxZ - bounds.minZ;
  const symbolScale = Math.max(.45, FIELD_WIDTH / fieldWidth);
  function project(x, z) {
    const depth = clamp((z - bounds.minZ) / fieldDepth, 0, 1);
    const scale = .6 + depth * .65;
    const side = clamp((x - bounds.minX) / fieldWidth - .5, -.5, .5);
    return [WIDTH * (.5 + side * scale * .8), HEIGHT * (.23 + depth * .7), scale * symbolScale];
  }

  paintField(ctx);
  const pens = createLevelPenLayouts(level, bounds);
  for (const pen of pens) paintPen(ctx, pen, project, symbolScale);
  const { props: rng, sheep } = createLevelRandom(resolveLevelSeed(level), level.sheep.length);
  const radius = sheepSpawnRadius(level);
  const markers = [
    ...mapMarkers(level.sheep.map((entry, i) => ({
      pos: keepSpawnInsideStoneWall(entry.pos, bounds, radius),
      team: entry.team, scale: sampleSheepScale(sheep[i], level, entry)
    })), 150, 'sheep'),
    ...mapMarkers(resolveLevelProps(level, bounds, pens[0].position, rng), 60, 'prop'),
    { kind: 'dog', item: { pos: keepSpawnInsideStoneWall(level.dogStart, bounds, 0.7) } }
  ];
  markers.sort((a, b) => a.item.pos[1] - b.item.pos[1]);
  for (const { kind, item } of markers) {
    const [x, y, scale] = project(...item.pos);
    if (kind === 'prop') paintProp(ctx, x, y, scale, item);
    else {
      const size = scale * (item.scale ?? 1);
      paintAnimal(ctx, x, y, size, kind === 'sheep');
      if (item.team) ellipse(ctx, x, y - 5 * size, 2 * size, 1.4 * size,
        item.team === 'red' ? '#d3493f' : '#417ee2');
    }
  }
  return canvas;
}
