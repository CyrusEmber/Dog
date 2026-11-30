import * as THREE from 'three';
import { createGrassTrail } from './grass-trail.js';
import { saturate } from '../core/math.js';

const BLADES = 8;
const SEG = 5;
const STEP = 0.6;
const MARGIN = 0.5;

// 一簇草 = 8 片叶，自然渐缩叶尖；position.y 为 0..1 相对高度，供着色器弯曲用
function buildTuft(rng) {
  const pos = [];
  const idx = [];
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + rng.range(-0.35, 0.35);
    const r = rng.range(0.03, 0.18);
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const yaw = rng.range(0, Math.PI);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const hs = rng.range(0.65, 1.1);
    const lean = rng.range(0.06, 0.28);
    const lx = Math.cos(a) * lean;
    const lz = Math.sin(a) * lean;
    const base = pos.length / 3;
    for (let j = 0; j <= SEG; j++) {
      const t = j / SEG;
      // 叶片宽度：根部最宽，向尖端自然渐缩（幂曲线）
      const w = 0.055 * Math.pow(1 - t, 0.6) * (1 - t * 0.3);
      // 叶片弯曲：三次贝塞尔感的 ease-in 曲线
      const curve = t * t * (3 - 2 * t);
      for (const s of [-1, 1]) {
        pos.push(cx + s * w * cy + lx * curve, t * hs, cz + s * w * sy + lz * curve);
      }
    }
    for (let j = 0; j < SEG; j++) {
      const i = base + j * 2;
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    }
  }
  return { pos, idx };
}

const VERT = `
attribute vec3 aPos;
attribute vec4 aRand;
uniform float uTime;
uniform float uWindStr;
uniform sampler2D uTrail;
uniform vec4 uRect;
varying float vH;
varying float vHue;
varying float vPush;
varying vec3 vWorldPos;
void main() {
  float h = position.y;
  float c = cos(aRand.x);
  float s = sin(aRand.x);
  vec2 xz = vec2(position.x * c - position.z * s, position.x * s + position.z * c) * aRand.z;
  vec4 tr = texture2D(uTrail, (aPos.xz - uRect.xy) / uRect.zw);
  vec2 dir = (tr.rg - 0.5) * 2.0;
  float push = tr.b;
  float bend = h * h;
  float ph = aRand.w * 6.2831;
  // 多层风动：主摆 + 高频细节 + 低频阵风
  float gust  = sin(uTime * 0.38 + aPos.x * 0.11 + aPos.z * 0.08) * 0.5 + 0.5;
  float sway  = sin(uTime * 1.7  + aPos.x * 0.35 + aPos.z * 0.27 + ph * 0.3)
              + 0.45 * sin(uTime * 3.2  + aPos.x * 1.1  + ph)
              + 0.2  * sin(uTime * 0.75 + ph * 2.1);
  float wind = sway * (0.07 + gust * 0.06) * uWindStr * (1.0 - push * 0.8);
  vec3 wp = aPos;
  wp.xz += xz;
  wp.y  += h * aRand.y * (1.0 - push * 0.5);
  wp.xz += vec2(1.0, 0.4) * wind * bend * aRand.y * 2.0;
  wp.xz += dir * 1.2 * aRand.y * (bend + 0.15 * h);
  vH   = h;
  vHue = fract(aRand.w * 7.31);
  vPush = push;
  vWorldPos = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

const FRAG = `
uniform vec3 uBase;
uniform vec3 uTip;
uniform vec3 uAlt;
uniform float uBright;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform float uWetness;
uniform float uSnowCover;
uniform float uFrostLevel;
varying float vH;
varying float vHue;
varying float vPush;
varying vec3 vWorldPos;

void main() {
  float t = vH * vH * (3.0 - 2.0 * vH);
  vec3 col = mix(uBase, uTip, t);
  col = mix(col, uAlt, vHue * 0.28 * sqrt(vH));
  
  // 程序化颜色噪声（2 层 sin，模拟叶片色素分布）
  float n1 = sin(vWorldPos.x * 7.3 + vWorldPos.z * 5.1) * 0.5 + 0.5;
  float n2 = sin(vWorldPos.x * 13.7 - vWorldPos.z * 11.3 + n1 * 3.0) * 0.5 + 0.5;
  float noise = n1 * 0.6 + n2 * 0.4;
  col *= 0.92 + noise * 0.16;
  
  // 增强根部 AO（平方曲线，底部更暗）
  float ao = 0.35 + 0.65 * vH * vH;
  ao *= 1.0 - vHue * 0.15 * (1.0 - vH);
  col *= ao * (1.0 - vPush * 0.3);
  
  // 半球光 + 方向光
  float NdotL = max(uSunDir.y, 0.0);
  vec3 hemi = mix(uHemiGround, uHemiSky, vH * 0.5 + 0.5);
  vec3 lit = col * (hemi + uSunColor * uSunIntensity * NdotL * 0.6) * uBright;
  lit += uTip * pow(vH, 5.0) * 0.1 * uBright;
  
  // 雨天湿润（高光 + 暗化）
  float wetSpec = pow(max(uSunDir.y, 0.0), 24.0) * uWetness * 0.4;
  lit += uSunColor * wetSpec;
  lit *= 1.0 - uWetness * 0.25 * (0.8 + 0.2 * 0.9);
  
  // 雪覆盖（上表面）
  float upness = vH;
  float snowMask = pow(upness, 2.0) * uSnowCover * 0.7;
  vec3 snowColor = vec3(0.95, 0.96, 0.98);
  lit = mix(lit, snowColor, snowMask);
  
  gl_FragColor = vec4(lit, 1.0);
}`;

export function createGrass(context) {
  const { scene, terrain, params, weather } = context;
  if (params.grass === '0') return { mesh: null, count: 0, update() {}, setWindStrength() {}, setBrightness() {} };

  const rng = context.rng.fork();
  const trail = createGrassTrail(terrain);
  const { minX, maxX, minZ, maxZ } = terrain.bounds;
  const step = STEP / Math.sqrt(context.quality.name === 'low' ? 0.5 : 1);

  const tuft = buildTuft(rng);
  const posList = [];
  const randList = [];
  for (let z = minZ + MARGIN; z < maxZ - MARGIN; z += step) {
    for (let x = minX + MARGIN; x < maxX - MARGIN; x += step) {
      const px = Math.min(maxX - MARGIN, x + rng.range(0, step));
      const pz = Math.min(maxZ - MARGIN, z + rng.range(0, step));
      posList.push(px, terrain.getHeightAt(px, pz) - 0.03, pz);
      randList.push(rng.range(0, Math.PI), rng.range(0.35, 0.7), rng.range(0.8, 1.3), rng());
    }
  }
  const count = posList.length / 3;

  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(tuft.idx);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tuft.pos, 3));
  geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(posList), 3));
  geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(new Float32Array(randList), 4));
  geo.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uTime:     { value: 0 },
      uWindStr:  { value: 1.0 },
      uTrail:    { value: trail.texture },
      uRect:     { value: trail.rect },
      uBase:     { value: new THREE.Color('#3a8c24') },
      uTip:      { value: new THREE.Color('#aade4e') },
      uAlt:      { value: new THREE.Color('#d4cc55') },
      uBright:   { value: 1.25 },
      uSunDir:       { value: new THREE.Vector3(0.5, 0.95, 0.35).normalize() },
      uSunColor:     { value: new THREE.Color(1, 0.95, 0.82) },
      uSunIntensity: { value: 1.0 },
      uHemiSky:      { value: new THREE.Color(0.53, 0.67, 0.87) },
      uHemiGround:   { value: new THREE.Color(0.29, 0.49, 0.21) },
      uWetness:      { value: 0 },
      uSnowCover:    { value: 0 },
      uFrostLevel:   { value: 0 }
    }
  });
  
  material.userData.weatherUniforms = {
    uWetness: material.uniforms.uWetness,
    uSnowCover: material.uniforms.uSnowCover,
    uFrostLevel: material.uniforms.uFrostLevel
  };
  material.userData.isWeatherMaterial = true;

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  
  if (weather && weather.registerMaterial) {
    weather.registerMaterial(material);
  }

  const sources = [];

  return {
    mesh,
    count,
    trail,

    setWindStrength(v) { material.uniforms.uWindStr.value = v; },
    setBrightness(v)   { material.uniforms.uBright.value = v; },

    setLighting({ sunDir, sunColor, sunIntensity, hemiSky, hemiGround }) {
      const u = material.uniforms;
      u.uSunDir.value.copy(sunDir).normalize();
      u.uSunColor.value.copy(sunColor);
      u.uSunIntensity.value = sunIntensity;
      u.uHemiSky.value.copy(hemiSky);
      u.uHemiGround.value.copy(hemiGround);
    },

    update(dt) {
      material.uniforms.uTime.value += dt;
      const { dog, sheep } = context;
      sources.length = 0;
      const run = saturate(dog.speed / 9);
      sources.push({ x: dog.position.x, z: dog.position.z, radius: 1.3 + run * 0.5, strength: 0.7 + run * 0.3 });
      for (const s of sheep.list) {
        if (s.state === 'penned') continue;
        sources.push({ x: s.position.x, z: s.position.z, radius: 1.4, strength: 0.8 });
      }
      trail.update(dt, sources);
    }
  };
}
