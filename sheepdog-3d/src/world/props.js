import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { createToonMaterial } from '../render/toon-material.js';
import { registerMaterial } from '../weather/weather.js';
import { createStoneWallLayout } from './enclosure-layout.js';
import { FIELD_BOUNDS } from './field.js';
import { renderStoneWall } from './enclosure-visuals.js';
import { styleStoneMaterial } from './obstacle-models.js';
import { defaultProps, getPropCollider, getPropGroundFootprint, makePropParts, placeGeometry } from './prop-layout.js';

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
  const colliders = [];
  for (const prop of layout) {
    const groundY = h(...prop.pos);
    const pieces = makePropParts(prop, groundY);
    for (const [part, geometry] of pieces) parts[part].push(geometry);
    if (prop.type === 'tree') {
      trees.push(prop.pos);
      if ((prop.elevation ?? 0) <= 0.10) {
        for (const [, geometry] of pieces) terrain.cover.stamp(geometry);
      }
    } else {
      const collider = getPropCollider(prop, groundY);
      colliders.push(collider);
      const footprint = getPropGroundFootprint(prop, groundY, h, collider);
      if (footprint.length >= 3) {
        const base = new THREE.BufferGeometry();
        base.setAttribute('position', new THREE.Float32BufferAttribute(footprint.flatMap(([x, z]) => [x, 0, z]), 3));
        terrain.cover.stamp(base);
        base.dispose();
      }
    }
  }
  terrain.cover.paint(level.bareGround ?? []);

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rng.range(-0.15, 0.15);
    const d = rng.range(72, 90);
    const r = rng.range(20, 32);
    const dx = Math.cos(a);
    const dz = Math.sin(a) * 0.8;
    const { maxX, maxZ } = terrain.bounds;
    const edge = Math.max(Math.abs(dx) / (maxX + r), Math.abs(dz) / (maxZ + r));
    const distance = maxX > FIELD_BOUNDS.maxX ? Math.max(d, 1 / edge + d - 72) : d;
    parts.hill.push(placeGeometry(ball, [dx * distance, -r * 0.55, dz * distance], [r, r * 0.6, r]));
  }

  const mats = {
    hay: createWeatherMaterial('fabric', { roughness: 0.91 }),
    rock: styleStoneMaterial(createWeatherMaterial('stone', { roughness: 0.94, snowAccumulation: 0.62 })),
    trunk: createToonMaterial(0x7a5a3a),
    leaf: createToonMaterial(0x5fa83a),
    hill: createToonMaterial(0x7ab84a),
  };
  for (const material of [mats.hay, mats.rock]) {
    material.vertexColors = true;
    registerMaterial(material);
  }
  for (const [key, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), mats[key]);
    for (const piece of list) piece.dispose();
    mesh.name = key;
    mesh.castShadow = key !== 'hill';
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshes.push(mesh);
  }

  return { meshes, vegetation: { trees }, colliders };
}
