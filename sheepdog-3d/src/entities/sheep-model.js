import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import lambUrl from '../assets/models/lamb-url.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { clamp, lerp } from '../core/math.js';
import { createFootstep } from './footstep.js';
import { BODY_WIDTH_VARIATION, sampleSheepScale, sheepContactBody } from '../world/sheep-size.js';

// 把美术源文件换算到草场尺度，保留 model.scale 作为关卡体型倍率。
const UNIT = 1.6;
export const HOOF_HEIGHT = .066 * UNIT;
const LIMBS = ['FR', 'FL', 'BR', 'BL'];
let template;
let sampleBackSurface;

function fabric(color) {
  const material = createWeatherMaterial('fabric', { baseColor: color });
  material.vertexColors = true;
  const applyWeather = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    applyWeather(shader);
    // 场景颜色的 alpha 同时标记后处理对象，0.75 让羊使用较轻的遮蔽和描边。
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      outgoingLight += diffuseColor.rgb * vec3(0.16, 0.121, 0.082);
      #include <opaque_fragment>
      gl_FragColor.a = 0.75;
    `);
  };
  return material;
}

// 同一关节上的色块烘进顶点色，保留 Blender 的羊毛遮蔽色。每个刚体只画一次。
function preparePart(part, material) {
  const meshes = part.isMesh ? [part] : part.children.filter(child => child.isMesh);
  const geometries = meshes.map(mesh => {
    const { geometry, material: source } = mesh;
    const tint = geometry.attributes.color;
    const colors = new THREE.BufferAttribute(new Float32Array(geometry.attributes.position.count * 3), 3);
    const color = source.color;
    for (let i = 0; i < colors.count; i++) {
      colors.setXYZ(i,
        color.r * lerp(1, tint?.getX(i) ?? 1, .38),
        color.g * lerp(1, tint?.getY(i) ?? 1, .38),
        color.b * lerp(1, tint?.getZ(i) ?? 1, .38));
    }
    geometry.setAttribute('color', colors);
    return geometry.scale(UNIT, UNIT, UNIT);
  });
  if (part.isMesh) {
    part.material = material;
  } else {
    part.remove(...meshes);
    part.add(new THREE.Mesh(mergeGeometries(geometries), material));
  }
}

export async function loadSheepModel() {
  if (template) return;
  const { scene } = await new GLTFLoader().loadAsync(lambUrl);
  const lamb = scene.getObjectByName('Lamb');
  const root = lamb.getObjectByName('Root');
  // 将髋高偏移放到子节点，身体倾斜和落蹄解算都以地面为原点。
  for (const part of root.children) part.position.add(root.position);
  root.position.setScalar(0);
  const material = fabric(0xffffff);
  lamb.traverse(o => o.position.multiplyScalar(UNIT));
  for (const name of ['Body', 'Head', 'Tail', 'Ear_L', 'Ear_R',
    ...LIMBS.flatMap(id => ['Leg_' + id, 'Knee_' + id, 'Paw_' + id])]) {
    preparePart(lamb.getObjectByName(name), material);
  }
  lamb.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  sampleBackSurface = createBackHeightMap(lamb.getObjectByName('Body'));
  template = lamb;
}

function createBackHeightMap(wool) {
  // 在同一份羊毛网格上栅格化最高表面，运行时四脚只需查表。
  const { geometry } = wool;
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

export function createSheepModel({ scale, woolColor, bodyWidth = 1 }) {
  const group = template.clone();
  const part = name => group.getObjectByName(name);
  const body = part('Root');
  const wool = part('Body');
  const head = part('Head');
  const tail = part('Tail');
  const ears = [part('Ear_L'), part('Ear_R')];
  const mouth = part('Mouth');
  const torso = new THREE.Group();
  body.add(torso);
  torso.add(head);
  const solid = wool.material;
  wool.material = tail.material = fabric(woolColor);
  wool.scale.x = bodyWidth;
  const legs = LIMBS.map(id => {
    const hip = part('Leg_' + id);
    const knee = part('Knee_' + id);
    const hoof = part('Paw_' + id);
    body.add(hoof);
    const upperLength = -knee.position.y;
    const lowerLength = hip.position.y - upperLength - hoof.position.y;
    return { hip, knee, hoof, upperLength, lowerLength, step: createFootstep() };
  });
  group.scale.setScalar(scale);
  const { max } = wool.geometry.boundingBox;
  const height = (max.y + wool.position.y) * scale;
  group.userData = {
    body, torso, wool, legs, head, ears, tail, mouth, headRest: head.position.clone(),
    materials: [solid, wool.material],
    footprint: {
      // 保留原有避让尺寸的完整精度，舍入会改变窄门排队次序。毛尖和耳尾不参与寻路。
      side: 0.7679299378395081 * bodyWidth * scale,
      front: 1.2545250782072543 * scale,
      back: 1.0804749217927456 * scale,
      height
    },
    contactBody: sheepContactBody(scale, bodyWidth),
    back: {
      side: 0.35 * 1.04 * bodyWidth * scale,
      length: 0.57 * 1.135 * scale,
      sample: (x, z) => (sampleBackSurface(x / (bodyWidth * scale), z / scale) + wool.position.y) * scale
    }
  };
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
