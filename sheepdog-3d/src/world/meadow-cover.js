import { DataTexture, LinearFilter, RedFormat } from 'three';
import { clamp, lerp, smoothstep } from '../core/math.js';

const CELL_SIZE = 0.10;
const EDGE = 0.12;

function turn(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

export function projectHull(geometry, offsetX = 0, offsetZ = 0) {
  const pos = geometry.getAttribute('position');
  const points = Array.from({ length: pos.count }, (_, i) => ({
    x: pos.getX(i) + offsetX,
    z: pos.getZ(i) + offsetZ
  }));
  points.sort((a, b) => a.x - b.x || a.z - b.z);

  function halfHull(sorted) {
    const edge = [];
    for (const point of sorted) {
      while (edge.length >= 2 && turn(edge.at(-2), edge.at(-1), point) <= 0) edge.pop();
      edge.push(point);
    }
    return edge.slice(0, -1);
  }

  return halfHull(points).concat(halfHull(points.reverse()));
}

export function createMeadowCover({ minX, maxX, minZ, maxZ }) {
  const width = Math.ceil((maxX - minX) / CELL_SIZE);
  const height = Math.ceil((maxZ - minZ) / CELL_SIZE);
  const dx = (maxX - minX) / width;
  const dz = (maxZ - minZ) / height;
  const data = new Uint8Array(width * height);
  const texture = new DataTexture(data, width, height, RedFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;

  return {
    texture,

    // 这些固定场景物件的部件各自是凸体。用实际网格的地面投影描出轮廓。
    stamp(geometry, offsetX = 0, offsetZ = 0) {
      const hull = projectHull(geometry, offsetX, offsetZ);
      if (hull.length < 3) return;
      const xs = hull.map(point => point.x);
      const zs = hull.map(point => point.z);
      const x0 = Math.max(0, Math.floor((Math.min(...xs) - EDGE - minX) / dx));
      const x1 = Math.min(width - 1, Math.floor((Math.max(...xs) + EDGE - minX) / dx));
      const z0 = Math.max(0, Math.floor((Math.min(...zs) - EDGE - minZ) / dz));
      const z1 = Math.min(height - 1, Math.floor((Math.max(...zs) + EDGE - minZ) / dz));
      const edges = hull.map((a, i) => {
        const b = hull[(i + 1) % hull.length];
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        return { x: a.x, z: a.z, nx: (a.z - b.z) / length, nz: (b.x - a.x) / length };
      });

      for (let row = z0; row <= z1; row++) {
        const z = minZ + (row + 0.5) * dz;
        for (let col = x0; col <= x1; col++) {
          const x = minX + (col + 0.5) * dx;
          let signedDistance = Infinity;
          for (const edge of edges) {
            signedDistance = Math.min(signedDistance, (x - edge.x) * edge.nx + (z - edge.z) * edge.nz);
            if (signedDistance <= -EDGE) break;
          }
          const coverage = Math.round(255 * smoothstep(-EDGE, 0, signedDistance));
          const i = row * width + col;
          data[i] = Math.max(data[i], coverage);
        }
      }
      texture.needsUpdate = true;
    },

    paint(strokes) {
      if (!strokes.length) return;
      // 擦除只作用于手绘层，物件投影仍由原始覆盖保留。
      const painted = new Uint8Array(data.length);
      for (const { points, radius, erase, worn } of strokes) {
        const feather = worn === true ? .62 : EDGE;
        for (const [i, [x, z]] of points.entries()) {
          const [lastX, lastZ] = points[Math.max(0, i - 1)];
          const vx = x - lastX;
          const vz = z - lastZ;
          const squaredLength = vx * vx + vz * vz;
          const reach = radius + feather;
          const col0 = Math.max(0, Math.floor((Math.min(x, lastX) - reach - minX) / dx));
          const col1 = Math.min(width - 1, Math.floor((Math.max(x, lastX) + reach - minX) / dx));
          const row0 = Math.max(0, Math.floor((Math.min(z, lastZ) - reach - minZ) / dz));
          const row1 = Math.min(height - 1, Math.floor((Math.max(z, lastZ) + reach - minZ) / dz));
          for (let row = row0; row <= row1; row++) {
            const pz = minZ + (row + 0.5) * dz - lastZ;
            for (let col = col0; col <= col1; col++) {
              const px = minX + (col + 0.5) * dx - lastX;
              const t = squaredLength ? clamp((px * vx + pz * vz) / squaredLength, 0, 1) : 0;
              const distance = Math.hypot(px - vx * t, pz - vz * t);
              // Worn tracks have soft, broken verges. Keep the editor brush
              // and all other strokes at their original edge by default.
              const wear = feather === EDGE ? 0 : feather * (.22 * Math.sin(col * .64 + row * .27)
                + .14 * Math.sin(row * .93 - col * .31) + .09 * Math.cos(row * 2.2 + col * 1.8));
              const opacity = Math.round(255 * (1 - smoothstep(radius - feather / 2, radius + feather / 2, distance + wear)));
              const cell = row * width + col;
              painted[cell] = erase ? Math.min(painted[cell], 255 - opacity) : Math.max(painted[cell], opacity);
            }
          }
        }
      }
      for (let i = 0; i < data.length; i++) data[i] = Math.max(data[i], painted[i]);
      texture.needsUpdate = true;
    },

    isCovered(x, z) {
      // 与 GPU 纹理过滤使用相同的格心和插值，根点与叶片裁剪共用边界。
      const u = clamp((x - minX) / dx - 0.5, 0, width - 1);
      const v = clamp((z - minZ) / dz - 0.5, 0, height - 1);
      const col = Math.floor(u);
      const row = Math.floor(v);
      const nextCol = Math.min(col + 1, width - 1);
      const nextRow = Math.min(row + 1, height - 1);
      const a = lerp(data[row * width + col], data[row * width + nextCol], u - col);
      const b = lerp(data[nextRow * width + col], data[nextRow * width + nextCol], u - col);
      return lerp(a, b, v - row) >= 127.5;
    }
  };
}
