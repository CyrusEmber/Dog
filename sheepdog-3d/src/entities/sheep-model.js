import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { createWoolNormalMap, addRimLightToMaterial, addSSSToMaterial } from '../render/material-enhancements.js';
import { applySheepFur } from '../render/shell-fur.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

function placed(geo, [x, y, z], [sx, sy, sz] = [1, 1, 1], [rx, ry, rz] = [0, 0, 0]) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute('uv');
  g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
  return g;
}

function sph(r, w = 20, h = 14) {
  return new THREE.SphereGeometry(r, w, h);
}

// 蓬松毛团：细分二十面体 + 按位置确定的噪声位移（同位置同位移，无裂缝）
function fluff(radius, detail, amp) {
  let g = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / radius, y = p.getY(i) / radius, z = p.getZ(i) / radius;
    const n = Math.sin(x * 7.1 + y * 3.7) * Math.sin(z * 6.3 + x * 4.1) + 0.5 * Math.sin(y * 11.3 + z * 9.7);
    const k = 1 + amp * n;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

const LEGS = [[-0.16, 0.18], [0.16, 0.18], [-0.16, -0.17], [0.16, -0.17]];

function buildGeometries() {
  const body = fluff(0.34, 4, 0.1);
  const puff = fluff(0.14, 2, 0.15);

  const wool = [placed(body, [0, 0.5, 0], [1, 0.88, 1.15])];
  const N = 20;
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 2;
    const r = Math.sqrt(1 - y * y);
    const t = i * 2.399963;
    const px = Math.cos(t) * r * 0.33;
    const py = 0.5 + y * 0.3;
    const pz = Math.sin(t) * r * 0.38;
    if (pz > 0.22 && py < 0.64) continue;
    const s = 0.9 + 0.3 * Math.abs(Math.sin(i * 1.7));
    wool.push(placed(puff, [px, py, pz], [s, s, s], [i, i * 0.7, 0]));
  }
  wool.push(placed(fluff(0.16, 3, 0.15), [0, 0.74, 0.4], [1, 0.8, 1]));
  wool.push(placed(puff, [0, 0.48, -0.46], [0.7, 0.7, 0.7]));

  const skin = [
    placed(sph(0.19, 24, 18), [0, 0.5, 0.52], [0.9, 0.95, 1.05]),
    placed(sph(0.1, 18, 12), [0, 0.45, 0.66], [1, 0.8, 1.1]),
  ];
  const white = [];
  const pupil = [];
  const dark = [placed(sph(0.045, 12, 8), [0, 0.47, 0.765], [1.3, 0.75, 0.9])];

  const lid = new THREE.SphereGeometry(0.078, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.36);
  for (const sx of [-1, 1]) {
    skin.push(placed(sph(0.12, 16, 12), [sx * 0.27, 0.56, 0.5], [1.5, 0.35, 0.7], [0, 0, -sx * 0.35]));
    skin.push(placed(lid, [sx * 0.09, 0.56, 0.65], [1, 1, 1], [0.45, 0, 0]));
    white.push(placed(sph(0.07, 16, 12), [sx * 0.09, 0.56, 0.65]));
    white.push(placed(sph(0.012, 6, 6), [sx * 0.075, 0.585, 0.74]));
    pupil.push(placed(sph(0.038, 12, 10), [sx * 0.088, 0.555, 0.7]));
  }

  const leg = new THREE.CylinderGeometry(0.05, 0.045, 0.34, 10);
  const hoof = sph(0.062, 12, 8);
  for (const [lx, lz] of LEGS) {
    skin.push(placed(leg, [lx, 0.17, lz]));
    dark.push(placed(hoof, [lx, 0.025, lz], [1.05, 0.55, 1.15]));
  }

  return {
    wool: mergeGeometries(wool),
    skin: mergeGeometries(skin),
    white: mergeGeometries(white),
    pupil: mergeGeometries(pupil),
    dark: mergeGeometries(dark),
  };
}

let geos = null;
let mats = null;
let woolNormalMap = null;

function getWoolNormalMap() {
  if (!woolNormalMap) {
    woolNormalMap = createWoolNormalMap(128);
  }
  return woolNormalMap;
}

function glossy(color, roughness) {
  const m = createWeatherMaterial('fabric', {
    baseColor: color,
    roughness: roughness
  });
  return m;
}

export function createSheepModel(variant) {
  geos ??= buildGeometries();
  mats ??= {
    skin: createWeatherMaterial('fabric', { baseColor: 0xe6cfa8, roughness: 0.85 }),
    white: glossy(0xffffff, 0.2),
    pupil: glossy(0x0d0d0d, 0.15),
    dark: createWeatherMaterial('fabric', { baseColor: 0x2a2018, roughness: 0.85 }),
  };

  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  
  const add = (geo, mat, parent = body) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  
  const woolMat = createWeatherMaterial('fabric', {
    baseColor: variant.woolColor,
    roughness: 0.85,
    wetDarkening: 0.3,
    snowAccumulation: 0.6,
    normalMap: getWoolNormalMap(),
    normalScale: 0.4
  });
  
  addRimLightToMaterial(woolMat);
  addSSSToMaterial(woolMat);
  
  // 使用 Shell 毛发替代原始羊毛
  const furGroup = applySheepFur(geos.wool, woolMat, 'medium');
  furGroup.scale.setScalar(1);
  body.add(furGroup);
  
  add(geos.skin, mats.skin);
  add(geos.white, mats.white);
  add(geos.pupil, mats.pupil);
  add(geos.dark, mats.dark);

  const legs = [];
  for (let i = 0; i < 4; i++) {
    const leg = new THREE.Group();
    leg.position.set(LEGS[i][0], 0.34, LEGS[i][1]);
    body.add(leg);
    legs.push(leg);
  }
  
  const head = new THREE.Group();
  head.position.set(0, 0.5, 0.52);
  body.add(head);

  group.scale.setScalar(variant.scale);
  group.userData.materials = [woolMat, mats.skin, mats.white, mats.pupil, mats.dark];
  group.userData.legs = legs;
  group.userData.head = head;
  group.userData.body = body;
  return group;
}

export function generateVariant(rng) {
  return {
    scale:     rng.range(0.92, 1.08),
    woolColor: new THREE.Color().setHSL(0.08, 0.12, rng.range(0.82, 0.96))
  };
}
