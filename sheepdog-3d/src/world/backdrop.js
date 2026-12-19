import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../core/random.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';
import { createBarnGeometry } from './barn.js';
import { createCottageGeometry } from './cottage.js';
import { createFarmyardGeometry } from './farmyard.js';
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
  const { barn, cottage, groves, shelfHeight: y } = preset;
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

  function building(name, geometry, { edge, at, offset, yaw }) {
    const [x, z] = anchor(bounds, edge, at, offset);
    const mesh = sceneryMesh(name, geometry, 'wood');
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = mesh.receiveShadow = true;
    meshes.push(mesh);
    return mesh;
  }

  const cottageX = cottage && anchor(bounds, cottage.edge, cottage.at, cottage.offset)[0];
  if (barn) {
    const { edge, at, offset } = barn;
    const store = building('Pasture barn', createBarnGeometry(), barn);
    // A tall pair and a smaller tree frame the roof without hiding the doors.
    tree(anchor(bounds, edge, at, offset + 1, -15), 10);
    tree(anchor(bounds, edge, at, offset - 3, -20), 6.5);
    tree(anchor(bounds, edge, at, offset + 6, 13), 7);
    const hedges = cottage ? [-20, -18, -16, 9, 11, 14] : [-18, -15, -13, -10, 9, 11, 14];
    for (const shift of hedges) {
      bush(anchor(bounds, edge, at, offset - 8, shift), rng.range(1.4, 2.4));
    }
    if (cottage) {
      const house = building('Farm cottage', createCottageGeometry(), cottage);
      const yard = sceneryMesh('Farmyard', createFarmyardGeometry(store, house, preset.farmGateX, bounds.minZ), 'wood');
      yard.castShadow = yard.receiveShadow = true;
      meshes.push(yard);
      // Uneven, slender poplars mark the lane between the two roofs.
      const x = cottageX;
      tree([x + 13, bounds.minZ - 31], 13);
      tree([x + 9, bounds.minZ - 30], 8);
      for (const [dx, height] of [[-12, 13], [-9, 10], [11, 11]]) {
        const z = bounds.minZ - rng.range(33, 38);
        piece(trunk, 0x685439, x + dx, height * .24, z, .32, height * .52, .32);
        piece(crown, rng.pick(greens), x + dx, height * .61, z, 1.65, height * .43, 1.55);
      }
      for (const dx of [-7, -6, -4, 5, 7, 8]) {
        bush([x + dx, house.position.z + 5 + dx * .25], rng.range(.95, 1.5));
      }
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
          if (cottage && Math.abs(point[along] - cottageX) < 10) continue;
        }
        tree(point, rng.range(4.6, cottage ? 12 : 9));
      }
      const span = rng.int(4, 8);
      for (let i = 0; i < span; i++) {
        const point = anchor(bounds, edge, at, rng.range(10.5, 12.5), (i - span / 2) * 2.2);
        if (cottage && edge === 'north' && (Math.abs(point[0] - preset.farmGateX) < 4 ||
            Math.abs(point[0] - cottageX) < 6)) continue;
        bush(point, rng.range(1.1, 2.1));
      }
    }
  }
  // Smaller groups continue beyond the field corners. Vary their depth
  // and keep breaks in the treeline so the receding ridges remain visible.
  if (cottage) {
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        for (let i = 0; i < 9; i++) {
          const x = side * (bounds.maxX + i * 3.2);
          const z = end * (bounds.maxZ + rng.range(31, 44));
          tree([x, z], rng.range(4, 9));
          bush([x, z - end * 4], rng.range(1.4, 2.8));
        }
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
