import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { clamp, lerp } from '../core/math.js';
import { createWoolNormalMap, addRimLightToMaterial, addSSSToMaterial } from '../render/material-enhancements.js';
import { applySheepFur } from '../render/shell-fur.js';
import { createFootstep } from './footstep.js';
import { BODY_WIDTH_VARIATION, sampleSheepScale, sheepContactBody } from '../world/sheep-size.js';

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
const HEAD_ORIGIN = [0, 0.53, 0.32];
const WIDTH_SCALE = 1.5 * 1.04;
const TORSO_LENGTH_SCALE = 1.7 * 1.135;
const SHEEP_LENGTH = 2.335;
const SHEEP_HEIGHT = 1.4105;
const BELLY_HEIGHT = 0.395;
const HEAD_SCALE = 1.2;
const HEAD_HEIGHT = 0.903;
const LEG_SCALE = 1.66;
export const UPPER_LEG_LENGTH = 0.2125 * LEG_SCALE;
export const LOWER_LEG_LENGTH = 0.1275 * LEG_SCALE;
export const HOOF_HEIGHT = 0.062 * 0.55;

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
  wool.push(placed(puff, [0, 0.48, -0.46], [0.7, 0.7, 0.7]));

  const skin = [
    placed(sph(0.19, 24, 18), [0, 0.5, 0.52], [0.9, 0.95, 1.05]),
    placed(sph(0.1, 18, 12), [0, 0.45, 0.66], [1, 0.8, 1.1]),
  ];
  const white = [];
  const pupil = [];
  const nose = placed(sph(0.045, 12, 8), [0, 0.47, 0.765], [1.3, 0.75, 0.9]);

  const lid = new THREE.SphereGeometry(0.078, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.36);
  for (const sx of [-1, 1]) {
    skin.push(placed(sph(0.12, 16, 12), [sx * 0.27, 0.56, 0.5], [1.5, 0.35, 0.7], [0, 0, -sx * 0.35]));
    skin.push(placed(lid, [sx * 0.09, 0.56, 0.65], [1, 1, 1], [0.45, 0, 0]));
    white.push(placed(sph(0.07, 16, 12), [sx * 0.09, 0.56, 0.65]));
    white.push(placed(sph(0.012, 6, 6), [sx * 0.075, 0.585, 0.74]));
    pupil.push(placed(sph(0.038, 12, 10), [sx * 0.088, 0.555, 0.7]));
  }

  const head = {
    wool: placed(fluff(0.16, 3, 0.15), [0, 0.74, 0.4], [1, 0.8, 1]),
    skin: mergeGeometries(skin),
    white: mergeGeometries(white),
    pupil: mergeGeometries(pupil),
    dark: nose,
  };
  const [hx, hy, hz] = HEAD_ORIGIN;
  for (const geometry of Object.values(head)) geometry.translate(-hx, -hy, -hz);

  const torso = mergeGeometries(wool);
  torso.computeBoundingBox();
  head.dark.computeBoundingBox();
  const { min, max } = torso.boundingBox;
  const woolHeightScale = (SHEEP_HEIGHT - BELLY_HEIGHT) / (max.y - min.y);
  const woolOffset = BELLY_HEIGHT - min.y * woolHeightScale;
  const headZ = min.z * TORSO_LENGTH_SCALE + SHEEP_LENGTH - head.dark.boundingBox.max.z * HEAD_SCALE;

  const kneeRadius = 0.047 * 1.04;
  return {
    wool: torso,
    woolHeightScale,
    woolOffset,
    head,
    headZ,
    neck: placed(sph(0.224, 20, 14), [0, 0, 0], [1.09, 1.08, 1.48]),
    upperLeg: new THREE.CylinderGeometry(0.05 * 1.04, kneeRadius, UPPER_LEG_LENGTH, 10)
      .translate(0, -UPPER_LEG_LENGTH / 2, 0),
    lowerLeg: new THREE.CylinderGeometry(kneeRadius, 0.045 * 1.04, LOWER_LEG_LENGTH, 10)
      .translate(0, -LOWER_LEG_LENGTH / 2, 0),
    hoof: placed(sph(0.062, 12, 8), [0, 0, 0], [1.05, 0.55, 1.15]),
  };
}

let geos = null;
let mats = null;
let woolNormalMap = null;
let sampleBackSurface = null;

function createBackHeightMap(shell) {
  // 在同一份羊毛网格上栅格化最高表面，运行时四脚只需查表。
  const { geometry } = shell;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const positions = geometry.getAttribute('position');
  const indices = geometry.index;
  const side = 49;
  const height = new Float32Array(side * side);
  height.fill(-Infinity);
  const xScale = (side - 1) / (max.x - min.x);
  const zScale = (side - 1) / (max.z - min.z);
  const vertex = i => indices ? indices.getX(i) : i;
  for (let i = 0; i < (indices?.count ?? positions.count); i += 3) {
    const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
    const ax = (positions.getX(a) - min.x) * xScale;
    const az = (positions.getZ(a) - min.z) * zScale;
    const bx = (positions.getX(b) - min.x) * xScale;
    const bz = (positions.getZ(b) - min.z) * zScale;
    const cx = (positions.getX(c) - min.x) * xScale;
    const cz = (positions.getZ(c) - min.z) * zScale;
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(area) < 0.000001) continue;
    const ay = positions.getY(a);
    const by = positions.getY(b) - ay;
    const cy = positions.getY(c) - ay;
    for (let z = Math.ceil(Math.min(az, bz, cz)); z <= Math.floor(Math.max(az, bz, cz)); z++) {
      for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= Math.floor(Math.max(ax, bx, cx)); x++) {
        const wb = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area;
        const wc = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area;
        if (wb < -0.000001 || wc < -0.000001 || wb + wc > 1.000001) continue;
        const index = z * side + x;
        height[index] = Math.max(height[index], ay + by * wb + cy * wc);
      }
    }
  }
  for (let i = 0; i < height.length; i++) {
    if (!Number.isFinite(height[i])) height[i] = 0.53;
  }
  return (x, z) => {
    const u = clamp((x - min.x) * xScale, 0, side - 1);
    const v = clamp((z - min.z) * zScale, 0, side - 1);
    const left = Math.min(Math.floor(u), side - 2);
    const lower = Math.min(Math.floor(v), side - 2);
    const index = lower * side + left;
    return lerp(lerp(height[index], height[index + 1], u - left),
      lerp(height[index + side], height[index + side + 1], u - left), v - lower);
  };
}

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
  const torso = new THREE.Group();
  group.add(body);
  body.add(torso);
  
  const add = (geo, mat, parent) => {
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
  
  const furGroup = applySheepFur(geos.wool, woolMat, 'medium');
  const woolWidth = variant.bodyWidth ?? 1;
  furGroup.scale.set(WIDTH_SCALE * woolWidth, geos.woolHeightScale, TORSO_LENGTH_SCALE);
  furGroup.position.y = geos.woolOffset;
  body.add(furGroup);

  const legs = LEGS.map(([x, z]) => {
    const hip = new THREE.Group();
    hip.position.set(x * WIDTH_SCALE, UPPER_LEG_LENGTH + LOWER_LEG_LENGTH, z * 1.7 * 1.13);
    body.add(hip);
    add(geos.upperLeg, mats.skin, hip);

    const knee = new THREE.Group();
    knee.position.y = -UPPER_LEG_LENGTH;
    hip.add(knee);
    add(geos.lowerLeg, mats.skin, knee);
    const hoof = add(geos.hoof, mats.dark, body);
    hoof.position.set(hip.position.x, HOOF_HEIGHT, hip.position.z);
    return { hip, knee, hoof, step: createFootstep() };
  });
  
  const neck = add(geos.neck, woolMat, torso);
  neck.position.set(0, 0.908, geos.headZ - 0.192);

  const head = new THREE.Group();
  head.position.set(0, HEAD_HEIGHT, geos.headZ);
  head.scale.setScalar(HEAD_SCALE);
  torso.add(head);
  add(geos.head.wool, woolMat, head);
  add(geos.head.skin, mats.skin, head);
  add(geos.head.white, mats.white, head);
  add(geos.head.pupil, mats.pupil, head);
  add(geos.head.dark, mats.dark, head);
  const mouth = new THREE.Object3D();
  mouth.position.set(-HEAD_ORIGIN[0], 0.41 - HEAD_ORIGIN[1], 0.755 - HEAD_ORIGIN[2]);
  head.add(mouth);

  group.scale.setScalar(variant.scale);
  const { min, max } = geos.wool.boundingBox;
  const outerShell = furGroup.children.at(-1).geometry;
  outerShell.computeBoundingBox();
  sampleBackSurface ??= createBackHeightMap(furGroup.children.findLast(
    child => child.material.opacity > child.material.alphaTest));
  group.userData.footprint = {
    side: Math.max(-min.x, max.x) * furGroup.scale.x * variant.scale,
    front: (geos.headZ + geos.head.dark.boundingBox.max.z * HEAD_SCALE) * variant.scale,
    back: -min.z * TORSO_LENGTH_SCALE * variant.scale,
    height: (outerShell.boundingBox.max.y * geos.woolHeightScale + geos.woolOffset) * variant.scale
  };
  group.userData.contactBody = sheepContactBody(variant.scale, woolWidth);
  group.userData.back = {
    side: 0.35 * 1.04 * woolWidth * variant.scale,
    length: 0.57 * 1.135 * variant.scale,
    sample: (x, z) => (sampleBackSurface(x / (furGroup.scale.x * variant.scale),
      z / (furGroup.scale.z * variant.scale)) * geos.woolHeightScale + geos.woolOffset) * variant.scale
  };
  group.userData.materials = [woolMat, mats.skin, mats.white, mats.pupil, mats.dark];
  group.userData.legs = legs;
  group.userData.head = head;
  group.userData.headRest = head.position.clone();
  group.userData.neck = neck;
  group.userData.neckRest = neck.position.clone();
  group.userData.mouth = mouth;
  group.userData.body = body;
  group.userData.torso = torso;
  return group;
}

export function generateVariant(rng, level, entry) {
  return {
    scale:     sampleSheepScale(rng, level, entry),
    woolColor: new THREE.Color().setHSL(0.08, 0.12, rng.range(0.82, 0.96))
  };
}

export function generateBodyWidth(rng) {
  const sample = () => rng.range(1 - BODY_WIDTH_VARIATION, 1 + BODY_WIDTH_VARIATION);
  return (sample() + sample()) / 2;
}
