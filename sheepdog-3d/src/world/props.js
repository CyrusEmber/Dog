import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { defaultProps, FENCE_POST_RADIUS, fenceLayout, makePropParts, placeGeometry } from './prop-layout.js';

const post = new THREE.CylinderGeometry(0.09, FENCE_POST_RADIUS, 1.1, 12);
const cap = new THREE.SphereGeometry(FENCE_POST_RADIUS, 12, 8);
const ball = new THREE.SphereGeometry(1, 20, 14);

export function createProps(context, level = {}) {
  const { scene, terrain, pen, weather } = context;
  const rng = context.rng.fork();
  const h = (x, z) => terrain.getHeightAt(x, z);
  const parts = { wood: [], hay: [], rock: [], trunk: [], leaf: [], hill: [] };
  const penPos = pen.position.toArray();
  const { posts, rails } = fenceLayout(terrain.bounds, penPos);
  for (const [x, z] of posts) {
    const y = h(x, z);
    const pole = placeGeometry(post, [x, y + 0.55, z]);
    parts.wood.push(pole, placeGeometry(cap, [x, y + 1.1, z]));
    terrain.cover.stamp(pole);
  }
  for (const { x, z, length, yaw } of rails) {
    const rail = new THREE.BoxGeometry(0.07, 0.09, length);
    for (const ry of [0.45, 0.85]) {
      parts.wood.push(placeGeometry(rail, [x, h(x, z) + ry, z], [1, 1, 1], [0, yaw, 0]));
    }
    rail.dispose();
  }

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

  const surfaces = {
    wood: ['wood', { baseColor: 0xb98a5a, snowAccumulation: 0.62 }],
    hay: ['grass', { baseColor: 0xe0bb52, roughness: 0.95, wetSpecular: 0.09, snowAccumulation: 0.72 }],
    rock: ['stone', { baseColor: 0x9a968c, wetSpecular: 0.65, snowAccumulation: 0.7 }],
    trunk: ['wood', { baseColor: 0x7a5a3a, roughness: 0.95, wetSpecular: 0.11, snowAccumulation: 0.24 }],
    leaf: ['grass', { baseColor: 0x5fa83a, wetSpecular: 0.24, snowAccumulation: 0.64 }],
    hill: ['grass', { baseColor: 0x7ab84a, roughness: 0.96, wetSpecular: 0.13, snowAccumulation: 0.77 }],
  };
  const meshes = [];
  for (const [key, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const material = createWeatherMaterial(...surfaces[key]);
    weather.registerMaterial(material);
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.castShadow = key !== 'hill';
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshes.push(mesh);
  }

  return { meshes, vegetation: { trees } };
}
