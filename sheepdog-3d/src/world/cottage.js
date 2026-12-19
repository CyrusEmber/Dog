import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { colorGeometry } from './enclosure-visuals.js';
import { placeGeometry } from './prop-layout.js';

const unitBox = new THREE.BoxGeometry();
const plaster = 0xe5d2ad;
const trim = 0xf1e4c7;
const slate = 0x52616b;
const shutter = 0x406d65;
const stoneColors = [0x8b8b7d, 0xa19b89, 0x93958a, 0xaea28c];

export function createCottageGeometry() {
  const parts = [];

  function box(position, size, tint, yaw = 0) {
    parts.push(colorGeometry(placeGeometry(unitBox, position, size, [0, yaw, 0]), tint));
  }

  function prism(points, depth, position, tint, yaw = 0) {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geometry.deleteAttribute('uv');
    geometry.translate(0, 0, -depth / 2).rotateY(yaw).translate(...position);
    parts.push(colorGeometry(geometry, tint));
  }

  // The local ridge runs along Z. Rotate the main roof so its ridge follows the long wall.
  function gableRoof(x, z, halfSpan, span, eave, ridge, yaw = 0) {
    const thickness = 0.24;
    for (const side of [-1, 1]) {
      const edge = side * halfSpan;
      prism([[0, ridge], [edge, eave], [edge, eave - thickness], [0, ridge - thickness]],
        span, [x, 0, z], side === 1 ? slate : 0x495762, yaw);
      for (const end of [-1, 1]) {
        const along = end * (span / 2 + 0.025);
        prism([[0, ridge - thickness], [edge, eave - thickness],
          [edge, eave - thickness - 0.16], [0, ridge - thickness - 0.16]],
        0.16, [x + Math.sin(yaw) * along, 0, z + Math.cos(yaw) * along], trim, yaw);
      }
    }
    box([x, ridge + 0.025, z], [0.25, 0.15, span + 0.04], 0x48555e, yaw);
  }

  // Main plaster volume and its two triangular end walls.
  box([0, 0.05, 0], [11.8, 1.2, 7.4], 0x77796e);
  box([0, 2.71, 0], [11.6, 4.30, 7.2], plaster);
  prism([[-3.6, 4.86], [3.6, 4.86], [0, 7.76]], 11.6, [0, 0, 0], plaster, Math.PI / 2);
  gableRoof(0, 0, 4.18, 12.65, 4.65, 8, Math.PI / 2);

  // Masonry blocks are large enough to read from the field, with narrow mortar gaps.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      box([-5.24 + i * 1.31, 0.28, side * 3.7], [1.23, 0.54, 0.12], stoneColors[i % stoneColors.length]);
    }
    for (let i = 0; i < 5; i++) {
      box([side * 5.9, 0.28, -2.88 + i * 1.44], [1.36, 0.54, 0.12], stoneColors[(i + 2) % stoneColors.length], Math.PI / 2);
    }
  }
  box([0, 0.65, 0], [11.94, 0.16, 7.52], 0xb4ad98);

  // Local window coordinates put the glass and shutters just outside the wall.
  function window(x, y, z, yaw, width = 1.34, height = 1.62, shutters = true) {
    function detail(u, v, d, size, tint) {
      box([x + Math.cos(yaw) * u + Math.sin(yaw) * d, y + v,
        z - Math.sin(yaw) * u + Math.cos(yaw) * d], size, tint, yaw);
    }
    detail(0, 0, 0.07, [width + 0.16, height + 0.18, 0.20], trim);
    detail(0, 0, 0.185, [width - 0.14, height - 0.14, 0.08], 0xb99769);
    detail(0, 0, 0.235, [0.11, height - 0.12, 0.075], trim);
    detail(0, 0, 0.24, [width - 0.14, 0.11, 0.075], trim);
    detail(0, -height / 2 - 0.06, 0.17, [width + 0.3, 0.18, 0.37], trim);
    if (shutters) {
      for (const side of [-1, 1]) {
        const u = side * (width / 2 + 0.32);
        detail(u, 0, 0.09, [0.54, height + 0.02, 0.18], shutter);
        for (const v of [-0.52, 0, 0.52]) {
          detail(u, v * height / 1.62, 0.195, [0.45, 0.065, 0.07], 0x62877b);
        }
      }
    }
  }

  window(-3.38, 2.64, 3.6, 0);
  window(-0.64, 2.64, 3.6, 0);
  for (const side of [-1, 1]) {
    for (const z of [-1.8, 1.8]) window(side * 5.8, 2.65, z, side * Math.PI / 2);
    window(side * 5.8, 5.72, 0, side * Math.PI / 2, 0.95, 1.08, false);
  }
  for (const x of [-3.5, 0, 3.5]) window(x, 2.64, -3.6, Math.PI);

  // An off-center entrance porch gives the front a recognizable residential silhouette.
  const porchX = 2.85;
  box([porchX, 0.22, 4.16], [3.38, 0.84, 1.32], 0x929083);
  box([porchX, 0.1, 4.98], [2.04, 0.28, 0.60], 0xa19a87);
  box([porchX, 0.30, 4.73], [2.04, 0.24, 0.52], 0xb1a691);
  box([porchX, 2.05, 3.66], [1.56, 2.90, 0.22], trim);
  box([porchX, 2.05, 3.79], [1.24, 2.62, 0.14], 0x986f4d);
  box([porchX, 2.74, 3.88], [0.81, 0.68, 0.08], 0x705039);
  box([porchX, 2.74, 3.93], [0.64, 0.52, 0.055], 0xe7ba7b);
  box([porchX, 2.74, 3.97], [0.08, 0.55, 0.05], 0x986f4d);
  box([porchX - 0.4, 1.98, 3.89], [0.13, 0.13, 0.10], 0xd9b36f);
  for (const side of [-1, 1]) {
    const x = porchX + side * 1.43;
    box([x, 2.08, 4.67], [0.27, 2.96, 0.27], trim);
    box([x, 0.78, 4.67], [0.42, 0.28, 0.42], 0x8d8c7c);
    box([x, 3.47, 4.67], [0.42, 0.22, 0.42], trim);
  }
  box([porchX, 3.58, 4.65], [3.28, 0.32, 0.34], trim);
  prism([[-1.57, 3.63], [1.57, 3.63], [0, 5.61]], 0.22, [porchX, 0, 4.72], plaster);
  gableRoof(porchX, 3.76, 1.83, 2.62, 3.75, 5.87);
  window(porchX, 4.48, 4.83, 0, 0.61, 0.61, false);

  // The chimney has a dark opening and contrasting masonry courses.
  box([-3.28, 7.45, -1.15], [0.98, 2.94, 0.92], 0xa15d4d);
  for (let i = 0; i < 4; i++) {
    box([-3.28, 7.33 + i * 0.42, -1.15], [1.01, 0.07, 0.95], 0xc4a18b);
  }
  box([-3.28, 9.0, -1.15], [1.23, 0.22, 1.16], 0xc7b69c);
  box([-3.28, 9.14, -1.15], [0.70, 0.09, 0.64], 0x494344);

  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}
