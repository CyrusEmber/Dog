import { FIELD_BOUNDS, WALL_INSET, WALL_THICKNESS } from './field.js';
import { clamp, lerp } from '../core/math.js';
import { minimumGateWidth, sheepSpawnRadius } from './sheep-size.js';

export const MIN_GATE_WIDTH = 1.8;
export const WING_DEPTH = 3.4;
export const WING_FLARE = 1.75;
export const RAIL_THICKNESS = 0.24;
export const DEFAULT_PEN = { pos: [18, 0, -6], width: 4.6, rotation: 180 };

export function clampGateWidth(width) {
  return clamp(width, MIN_GATE_WIDTH, 12);
}

export function createLevelPenLayouts(level, bounds) {
  return (level.pens ?? [level.pen]).map(config => ({
    ...createPenLayout(config, bounds, level.sheep?.length, level), team: config?.team
  }));
}

export function createStoneWallLayout(bounds = FIELD_BOUNDS) {
  const corners = [
    [bounds.minX + WALL_INSET, bounds.minZ + WALL_INSET],
    [bounds.maxX - WALL_INSET, bounds.minZ + WALL_INSET],
    [bounds.maxX - WALL_INSET, bounds.maxZ - WALL_INSET],
    [bounds.minX + WALL_INSET, bounds.maxZ - WALL_INSET]
  ];
  const segments = corners.map(([x1, z1], i) => {
    const [x2, z2] = corners[(i + 1) % corners.length];
    return { x1, z1, x2, z2, thickness: WALL_THICKNESS, height: 1.55, kind: 'stone' };
  });
  return { segments };
}

export function keepSpawnInsideStoneWall([x, z], bounds = FIELD_BOUNDS, radius = 1) {
  const margin = WALL_INSET + WALL_THICKNESS / 2 + radius;
  return [clamp(x, bounds.minX + margin, bounds.maxX - margin), clamp(z, bounds.minZ + margin, bounds.maxZ - margin)];
}

export function createPenLayout(config = {}, bounds = FIELD_BOUNDS, sheepCount = 12, level) {
  const width = Math.max(minimumGateWidth(level), clampGateWidth(config.width ?? DEFAULT_PEN.width));
  const spacing = Math.max(1, sheepSpawnRadius(level));
  const [x, y, z] = config.pos ?? DEFAULT_PEN.pos;
  const rotation = config.rotation ?? DEFAULT_PEN.rotation;
  const yaw = rotation * Math.PI / 180;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const gap = width / 2;
  const columns = Math.max(5, Math.ceil(Math.sqrt(sheepCount * 0.95)));
  const rows = Math.max(3, Math.ceil(sheepCount / columns));
  const baseWidth = Math.max(8, gap + 2.5);
  const extraWidth = (columns - 1) * 1.375 * spacing - 5.5;
  const extraDepth = (rows - 1) * 2.9 * spacing - 5.8;
  const margin = WALL_INSET + 0.8;
  const spanX = bounds.maxX - bounds.minX - 2 * margin;
  const spanZ = bounds.maxZ - bounds.minZ - 2 * margin;
  const scaleToFit = (span, along, across) => {
    const extra = 2 * extraWidth * along + extraDepth * across;
    return extra > 0 ? (span - 2 * baseWidth * along - (14 + WING_DEPTH) * across) / extra : 1;
  };
  const fitX = scaleToFit(spanX, Math.abs(c), Math.abs(s));
  const fitZ = scaleToFit(spanZ, Math.abs(s), Math.abs(c));
  const fit = clamp(Math.min(1, fitX, fitZ), 0, 1);
  const depth = 14 + extraDepth * fit;
  const halfWidth = baseWidth + extraWidth * fit;
  const r = halfWidth;
  const lines = [
    [-r, 0, -gap, 0, 'wood'],
    [gap, 0, r, 0, 'wood'],
    [-r, 0, -r, depth, 'wood'],
    [r, 0, r, depth, 'wood'],
    [-r, depth, r, depth, 'wood'],
    [-gap, 0, -gap - WING_FLARE, -WING_DEPTH, 'wing'],
    [gap, 0, gap + WING_FLARE, -WING_DEPTH, 'wing']
  ];
  const rotate = (lx, lz) => [lx * c + lz * s, -lx * s + lz * c];
  const corners = lines.flatMap(([x1, z1, x2, z2]) => [rotate(x1, z1), rotate(x2, z2)]);
  const xs = corners.map(p => p[0]);
  const zs = corners.map(p => p[1]);
  const px = clamp(x, bounds.minX + margin - Math.min(...xs), bounds.maxX - margin - Math.max(...xs));
  const pz = clamp(z, bounds.minZ + margin - Math.min(...zs), bounds.maxZ - margin - Math.max(...zs));
  function toWorld(lx, lz) {
    const [dx, dz] = rotate(lx, lz);
    return [px + dx, pz + dz];
  }
  function toLocal(wx, wz) {
    const dx = wx - px;
    const dz = wz - pz;
    return [dx * c - dz * s, dx * s + dz * c];
  }
  function parking(index) {
    const column = index % columns;
    const rank = Math.floor(column / 2);
    const side = halfWidth - 2.5;
    const x = (side - rank * 2 * side / (columns - 1)) * (column % 2 === 0 ? -1 : 1);
    const row = Math.floor(index / columns);
    return toWorld(x, lerp(depth - 2.4, 5.8, row / (rows - 1)));
  }

  const posts = new Map();
  const segments = lines.map(([lx1, lz1, lx2, lz2, kind]) => {
    const [x1, z1] = toWorld(lx1, lz1);
    const [x2, z2] = toWorld(lx2, lz2);
    const count = Math.ceil(Math.hypot(lx2 - lx1, lz2 - lz1) / 2.7);
    for (let i = 0; i <= count; i++) {
      const lx = lerp(lx1, lx2, i / count);
      const lz = lerp(lz1, lz2, i / count);
      const gate = Math.abs(lz) < 0.00001 && Math.abs(Math.abs(lx) - gap) < 0.00001;
      const [x, z] = toWorld(lx, lz);
      posts.set(`${lx.toFixed(4)},${lz.toFixed(4)}`, { x, z, gate, height: gate ? 1.85 : 1.28 });
    }
    return { x1, z1, x2, z2, thickness: RAIL_THICKNESS, height: 1.24, kind, spans: count };
  });
  return { position: [px, y, pz], width, depth, halfWidth, spacing, rotation, yaw, segments,
    posts: [...posts.values()], toWorld, toLocal, parking };
}
