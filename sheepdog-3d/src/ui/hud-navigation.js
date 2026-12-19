import { Vector3 } from 'three';
import { getDogs } from '../entities/dogs.js';

const WIDTH = 216, HEIGHT = 144;
const INK = '#203e36', GOLD = '#ffcd4a', PAPER = '#fff9e6';
const TEAMS = { red: '#ff7060', blue: '#6ac8ff' };
const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// North is -Z for the map, compass and pasture landmarks.
export function bearing(x, z) {
  return Math.atan2(x, -z);
}

export function createMapProjection({ minX, maxX, minZ, maxZ }) {
  const scale = Math.min((WIDTH - 18) / (maxX - minX), (HEIGHT - 16) / (maxZ - minZ));
  return {
    x: x => WIDTH / 2 + (x - (minX + maxX) / 2) * scale,
    y: z => HEIGHT / 2 + (z - (minZ + maxZ) / 2) * scale,
    scale
  };
}

function layer(canvas, width, height) {
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(2, 2);
  ctx.lineJoin = ctx.lineCap = 'round';
  return ctx;
}

function fill(ctx, color, border, width) {
  ctx.fillStyle = color;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function dot(ctx, x, y, radius, color, border, width) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  fill(ctx, color, border, width);
}

function diamond(ctx, x, y, color) {
  ctx.beginPath();
  ctx.moveTo(x, y - 5);
  ctx.lineTo(x + 4.5, y);
  ctx.lineTo(x, y + 5);
  ctx.lineTo(x - 4.5, y);
  ctx.closePath();
  fill(ctx, color, INK, 1.6);
  dot(ctx, x, y, 1.4, INK);
}

function edges(ctx, segments, map, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (const { x1, z1, x2, z2 } of segments) {
    ctx.moveTo(map.x(x1), map.y(z1));
    ctx.lineTo(map.x(x2), map.y(z2));
  }
  ctx.stroke();
}

// Draw once. No game RNG is consumed by the map.
function paintField(ctx, map, { pen, props, partyTerrain, fieldBounds }, pens) {
  const turf = ctx.createLinearGradient(0, 0, 60, HEIGHT);
  turf.addColorStop(0, '#b1c978');
  turf.addColorStop(1, '#7cab64');
  ctx.fillStyle = turf;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = '#f6ed9e20';
  for (let x = -HEIGHT; x < WIDTH; x += 34) {
    ctx.beginPath();
    ctx.moveTo(x, HEIGHT);
    ctx.lineTo(x + HEIGHT, 0);
    ctx.lineTo(x + HEIGHT + 17, 0);
    ctx.lineTo(x + 17, HEIGHT);
    ctx.fill();
  }
  for (let i = 1; i < 50; i++) {
    const x = i * 71 % WIDTH, y = i * i * 41 % 133 + 6;
    ctx.strokeStyle = i % 3 ? '#466e4144' : '#fff1a877';
    ctx.beginPath();
    ctx.moveTo(x - 1.5, y - 1);
    ctx.lineTo(x, y + 1);
    ctx.lineTo(x + 1, y - 1.7);
    ctx.stroke();
  }
  if (partyTerrain?.river) {
    const { z, width, bridgeX, bridgeWidth } = partyTerrain.river;
    const top = map.y(z - width / 2), depth = width * map.scale;
    const left = map.x(bridgeX - bridgeWidth / 2), span = bridgeWidth * map.scale;
    ctx.fillStyle = '#4895ad';
    ctx.fillRect(map.x(fieldBounds.minX), top, (fieldBounds.maxX - fieldBounds.minX) * map.scale, depth);
    ctx.fillStyle = '#754e31';
    ctx.fillRect(left, top - 1, span, depth + 2);
    ctx.fillStyle = '#f4be70';
    for (let i = 0; i < 3; i++) ctx.fillRect(left + 1, top + i * depth / 3, span - 2, depth / 3 - .6);
  }
  const walls = pen?.barriers?.filter(edge => edge.kind === 'stone') ?? [];
  edges(ctx, walls, map, '#527848', 3.6);
  edges(ctx, walls, map, '#e2dda6', 1.9);
  for (const [x, z] of props?.vegetation?.trees ?? []) {
    const u = map.x(x), v = map.y(z);
    dot(ctx, u, v + 1.5, 4.6, '#386641');
    dot(ctx, u, v, 4.2, '#528544');
    dot(ctx, u - 1, v - 1, 2.8, '#7fb54d');
  }
  function polygon(points, color, border) {
    ctx.beginPath();
    for (const [x, z] of points) ctx.lineTo(map.x(x), map.y(z));
    ctx.closePath();
    fill(ctx, color, border, 1);
  }
  for (const { footprint, type } of props?.colliders ?? []) {
    if (type === 'rock-crag') polygon(footprint, '#404956', '#273839');
    else polygon(footprint, '#828676', '#596954');
  }
  for (const { team, halfWidth: w, depth, segments, toWorld } of pens) {
    const color = TEAMS[team] ?? GOLD;
    polygon([toWorld(-w, 0), toWorld(-w, depth), toWorld(w, depth), toWorld(w, 0)], color + '99');
    edges(ctx, segments, map, INK, 3.5);
    edges(ctx, segments, map, team ? color : '#fff1ab', 1.8);
    const [x, z] = toWorld(0, depth * .55);
    diamond(ctx, map.x(x), map.y(z), color);
  }
}

function paintMarkers(ctx, map, context, heading) {
  const { dog, sheep, camera } = context;
  const x = map.x(dog.position.x), y = map.y(dog.position.z);
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  const halfFov = Math.atan(camera.aspect * Math.tan(camera.fov * Math.PI / 360));
  // The cone sits below the flock, the pointer stays visible in a crowd.
  const forward = heading - Math.PI / 2;
  const view = ctx.createRadialGradient(x, y, 5, x, y, 39);
  view.addColorStop(0, '#ffb72bcf');
  view.addColorStop(.48, '#ffe5768f');
  view.addColorStop(1, '#fff9bd00');
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.arc(x, y, 39, forward - halfFov, forward + halfFov);
  ctx.closePath();
  fill(ctx, view);
  ctx.strokeStyle = view;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  for (const animal of sheep.list) {
    if (animal.state === 'penned') continue;
    dot(ctx, map.x(animal.position.x), map.y(animal.position.z), 2.35, TEAMS[animal.team] ?? PAPER, INK, 1.05);
  }
  for (const other of getDogs(context)) {
    if (other === dog) continue;
    const u = map.x(other.position.x), v = map.y(other.position.z);
    // At co-op spawn the dogs can be just two map pixels apart.
    const overlap = Math.hypot(x - u, y - v) < 7;
    dot(ctx, u, v, overlap ? 7.5 : 4, '#76ecda', INK, 1.6);
  }
  // Leave two pixels for the white outline when looking out over a wall.
  const tip = Math.min(13, x - 2, WIDTH - x - 2, y - 2, HEIGHT - y - 2);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.beginPath();
  ctx.moveTo(0, -tip);
  ctx.lineTo(6.5, -3);
  ctx.lineTo(0, -5);
  ctx.lineTo(-6.5, -3);
  ctx.closePath();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PAPER;
  ctx.stroke();
  fill(ctx, GOLD, INK, 1.6);
  ctx.restore();
  dot(ctx, x, y, 3.8, INK, PAPER, 1.5);
}

function paintCompass(ctx, heading, player, pens) {
  ctx.clearRect(0, 0, 360, 54);
  const degrees = heading * 180 / Math.PI;
  const spacing = 2.3;
  ctx.fillStyle = '#fff7dbb0';
  ctx.fillRect(0, 38, 360, 1);
  ctx.textAlign = 'center';
  for (let i = Math.ceil((degrees - 80) / 5); i * 5 <= degrees + 80; i++) {
    const x = 180 + (i * 5 - degrees) * spacing;
    const main = i % 9 === 0;
    const h = main ? 9 : i % 3 === 0 ? 6 : 3;
    ctx.fillStyle = i % 72 === 0 ? GOLD : main ? PAPER : '#fffce5cf';
    ctx.fillRect(x - (main ? 1 : .6), 38 - h, main ? 2 : 1.2, h);
    if (main) {
      ctx.font = i % 18 ? 'bold 14px Segoe UI, sans-serif' : '900 19px Segoe UI, sans-serif';
      ctx.fillText(DIRECTIONS[(i / 9 + 8) % 8], x, 25);
    }
  }
  for (const { position: [x, , z], team } of pens) {
    const delta = bearing(x - player.x, z - player.z) - heading;
    const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
    diamond(ctx, 180 + angle * 180 / Math.PI * spacing, 39, TEAMS[team] ?? GOLD);
  }
}

export function createNavigation(root, context) {
  const { camera, fieldBounds, pen } = context;
  function hideNavigation() {
    root.querySelector('#hud-map').hidden = true;
    root.querySelector('#hud-compass').hidden = true;
  }
  if (!camera || !fieldBounds) return hideNavigation();
  const map = createMapProjection(fieldBounds);
  const pens = pen?.layouts ?? (pen?.layout ? [pen.layout] : []);
  const base = layer(root.querySelector('#hud-field'), WIDTH, HEIGHT);
  const markers = layer(root.querySelector('#hud-markers'), WIDTH, HEIGHT);
  const compass = layer(root.querySelector('#hud-bearings'), 360, 54);
  if (!base || !markers || !compass) return hideNavigation();
  paintField(base, map, context, pens);
  const direction = new Vector3();
  let lastHeading, lastX, lastZ;
  return () => {
    camera.getWorldDirection(direction);
    const heading = bearing(direction.x, direction.z);
    paintMarkers(markers, map, context, heading);
    const player = context.dog.position;
    if (heading === lastHeading && player.x === lastX && player.z === lastZ) return;
    paintCompass(compass, heading, player, pens);
    lastHeading = heading;
    lastX = player.x;
    lastZ = player.z;
  };
}
