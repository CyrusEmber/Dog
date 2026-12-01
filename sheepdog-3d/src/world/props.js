import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createToonMaterial } from '../render/toon-material.js';
import { createStoneWallLayout } from './enclosure-layout.js';
import { renderStoneWall } from './enclosure-visuals.js';
import { defaultProps, makePropParts, placeGeometry } from './prop-layout.js';

const ball = new THREE.SphereGeometry(1, 20, 14);

export function createProps(context, level = {}) {
  const { scene, terrain, pen } = context;
  const rng = context.rng.fork();
  const h = (x, z) => terrain.getHeightAt(x, z);
  const parts = { hay: [], rock: [], trunk: [], leaf: [], hill: [] };
  const penPos = pen.position.toArray();
  const meshes = renderStoneWall(context, createStoneWallLayout(terrain.bounds));

  const layout = level.props ?? defaultProps(terrain.bounds, penPos, rng);
  const trees = [];
  for (const prop of layout) {
    const [x, z] = prop.pos;
    if (prop.type === 'tree') trees.push(prop.pos);
    for (const [part, geometry] of makePropParts(prop, h(x, z))) {
      parts[part].push(geometry);
      terrain.cover.stamp(geometry);
    }
  }
  terrain.cover.paint(level.bareGround ?? []);

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng.range(-0.15, 0.15);
    const d = rng.range(72, 90);
    const r = rng.range(20, 32);
    parts.hill.push(placeGeometry(ball, [Math.cos(a) * d, -r * 0.55, Math.sin(a) * d * 0.8], [r, r * 0.6, r]));
  }

  const mats = {
    hay: createToonMaterial(0xe0bb52),
    rock: createToonMaterial(0x9a968c),
    trunk: createToonMaterial(0x7a5a3a),
    leaf: createToonMaterial(0x5fa83a),
    hill: createToonMaterial(0x7ab84a),
  };
  for (const [key, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), mats[key]);
    mesh.castShadow = key !== 'hill';
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshes.push(mesh);
  }

  return { meshes, vegetation: { trees } };
}
