import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../core/random.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';
import { createBarnGeometry } from './barn.js';
import { SHELF_END } from './backdrop-presets.js';
import { colorGeometry } from './enclosure-visuals.js';
import { placeGeometry } from './prop-layout.js';

const crown = new THREE.DodecahedronGeometry(1);
const shrub = new THREE.IcosahedronGeometry(1);
const trunk = new THREE.CylinderGeometry(0.7, 1, 1, 6);
const greens = [0x50743e, 0x648744, 0x739549, 0x476d47];

function anchor(bounds, edge, at, offset, shift = 0) {
  const { minX, minZ, maxX, maxZ } = bounds;
  const x = minX + (maxX - minX) * at + shift;
  const z = minZ + (maxZ - minZ) * at + shift;
  switch (edge) {
    case 'north': return [x, minZ - offset];
    case 'south': return [x, maxZ + offset];
    case 'east': return [maxX + offset, z];
    case 'west': return [minX - offset, z];
  }
}

function sceneryMesh(name, geometry, surface) {
  const material = createWeatherMaterial(surface, { roughness: 0.96, wetSpecular: 0.08 });
  material.vertexColors = true;
  registerMaterial(material);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

// Only visual meshes leave this function. No world props, collision hulls or grazing stamps.
export function createBackdrop({ scene, fieldBounds: bounds, backdropPreset: preset, rng: worldRng }) {
  const { barn, groves, shelfHeight: y } = preset;
  const rng = createRandom(worldRng.seed ^ 0x638a0db1);
  const meshes = [];
  const parts = [];
  function piece(shape, color, x, h, z, sx, sy, sz) {
    const geo = placeGeometry(shape, [x, y + h, z], [sx, sy, sz], [0, rng.range(0, Math.PI), 0]);
    parts.push(colorGeometry(geo, color));
  }

  function tree([x, z], height) {
    const r = height * rng.range(0.2, 0.31);
    const dx = r * rng.sign();
    piece(trunk, 0x715137, x, height * .26, z, r * .13, height * .56, r * .13);
    piece(crown, rng.pick(greens), x, height * .62, z, r, height * .34, r);
    piece(crown, rng.pick(greens), x + dx * .54, height * .76, z, r * .73, height * .26, r * .8);
    piece(shrub, 0x87a749, x - dx * .63, height * .61, z + r * .25, r * .68, r * .72, r * .75);
  }

  function bush([x, z], r) {
    piece(shrub, rng.pick(greens), x, r * .25, z, r, r * .86, r);
  }

  if (barn) {
    const { edge, at, offset, yaw } = barn;
    const [x, z] = anchor(bounds, edge, at, offset);
    const building = sceneryMesh('Pasture barn', createBarnGeometry(), 'wood');
    building.position.set(x, y, z);
    building.rotation.y = yaw;
    building.castShadow = building.receiveShadow = true;
    meshes.push(building);
    // A tall pair and a smaller tree frame the roof without hiding the doors.
    tree(anchor(bounds, edge, at, offset + 1, -15), 10);
    tree(anchor(bounds, edge, at, offset - 3, -20), 6.5);
    tree(anchor(bounds, edge, at, offset + 6, 13), 7);
    for (const shift of [-18, -15, -13, -10, 9, 11, 14]) {
      bush(anchor(bounds, edge, at, offset - 8, shift), rng.range(1.4, 2.4));
    }
  }

  for (const [edge, stops] of Object.entries(groves)) {
    for (const at of stops) {
      const size = rng.int(2, 4);
      for (let i = 0; i < size; i++) {
        const shift = (i - (size - 1) / 2) * 4 + rng.range(-1, 1);
        // Keep tall silhouettes beyond the 28 m co-op boom. Only low scrub borders the wall.
        const point = anchor(bounds, edge, at, rng.range(30, SHELF_END - 5), shift);
        if (barn && edge === barn.edge) {
          const along = edge === 'north' || edge === 'south' ? 0 : 1;
          const center = anchor(bounds, edge, barn.at, barn.offset);
          if (Math.abs(point[along] - center[along]) < 14) continue;
        }
        tree(point, rng.range(4.6, 9));
      }
      const span = rng.int(4, 8);
      for (let i = 0; i < span; i++) {
        const point = anchor(bounds, edge, at, rng.range(10.5, 12.5), (i - span / 2) * 2.2);
        bush(point, rng.range(1.1, 2.1));
      }
    }
  }
  if (parts.length) {
    meshes.push(sceneryMesh('Pasture groves', mergeGeometries(parts), 'grass'));
    for (const part of parts) part.dispose();
  }
  for (const mesh of meshes) scene.add(mesh);
  return meshes;
}
