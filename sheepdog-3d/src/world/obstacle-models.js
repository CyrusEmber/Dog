import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

const HAY_SEGMENTS = 32;
const HAY_RADIUS = 0.6;
const HAY_CENTER = 0.566;
const HAY_PROFILE = [
  [-0.55, 0.93], [-0.53, 0.979], [-0.42, 0.995], [-0.28, 1],
  [-0.08, 1.001], [0.11, 1.006], [0.29, 1], [0.42, 0.995],
  [0.53, 0.982], [0.55, 0.93]
];
const TAU = Math.PI * 2;

function noise(x, y, z) {
  const value = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

function layeredMesh(triangles, shade) {
  const positions = [];
  const colors = [];
  for (const [a, b, c, face] of triangles) {
    for (const p of [a, b, c]) {
      positions.push(...p);
      shade(p, face).toArray(colors, colors.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function hayRing(sample, z, taper, row) {
  const angle = sample / HAY_SEGMENTS * TAU;
  const variation = Math.cos(angle * 8 + 0.7) * 0.006 + (noise(sample, row, 4) - 0.5) * 0.014;
  const radius = HAY_RADIUS * taper + variation;
  return [Math.cos(angle) * radius, HAY_CENTER + Math.sin(angle) * radius, z];
}

function rolledHay() {
  const rings = HAY_PROFILE.map(([z, taper], row) => (
    Array.from({ length: HAY_SEGMENTS }, (_, sample) => hayRing(sample, z, taper, row))
  ));
  const shell = [];
  const face = [];
  const strand = new THREE.Color(0xedb34a);
  const cutStraw = new THREE.Color(0xd99b37);
  const core = new THREE.Color(0xaa6a23);
  const groove = new THREE.Color(0xb7792b);
  const litEdge = new THREE.Color(0xefb04c);
  const color = new THREE.Color();
  for (let row = 0; row < rings.length - 1; row++) {
    const near = rings[row];
    const far = rings[row + 1];
    for (let i = 0; i < HAY_SEGMENTS; i++) {
      const j = (i + 1) % HAY_SEGMENTS;
      const base = 0.89 + noise(i, row, 8) * 0.18;
      shell.push([near[i], near[j], far[j], base], [near[i], far[j], far[i], base]);
    }
  }
  for (const sign of [-1, 1]) {
    const outside = sign === -1 ? rings[0] : rings.at(-1);
    const origin = [0, HAY_CENTER, sign * 0.551];
    const winding = (a, b, c, tint) => sign < 0 ? [a, c, b, tint] : [a, b, c, tint];
    const ringPoint = ([x, y], amount, z) => [x * amount, HAY_CENTER + (y - HAY_CENTER) * amount, z];
    // A compact cut end with a darker pressed core and the final outer roll.
    for (let i = 0; i < HAY_SEGMENTS; i++) {
      const j = (i + 1) % HAY_SEGMENTS;
      let innerA = origin;
      let innerB = origin;
      for (const [amount, z, tint] of [[0.17, 0.552, core], [0.66, 0.555, cutStraw], [0.93, 0.555, cutStraw], [1, 0.55, strand]]) {
        const outerA = ringPoint(outside[i], amount, sign * z);
        const outerB = ringPoint(outside[j], amount, sign * z);
        const shade = tint.clone().multiplyScalar(0.93 + noise(i, amount, sign) * 0.13);
        if (innerA !== innerB) face.push(winding(innerA, outerA, innerB, shade));
        face.push(winding(outerA, outerB, innerB, shade));
        [innerA, innerB] = [outerA, outerB];
      }
    }
    const segments = 102;
    for (let i = 0; i < segments; i++) {
      function curl(sample, edge) {
        const t = sample / segments;
        const angle = TAU * 3.3 * t + sign * 0.8;
        const radius = 0.031 + 0.503 * t + Math.sin(angle * 1.66) * 0.009 + Math.sin(angle * 5.4) * 0.003 + edge;
        return [radius * Math.cos(angle), HAY_CENTER + radius * Math.sin(angle), sign * (0.557 + edge * 0.13)];
      }
      const a = curl(i, -0.009);
      const b = curl(i + 1, -0.009);
      const c = curl(i + 1, 0);
      const d = curl(i, 0);
      const e = curl(i + 1, 0.009);
      const f = curl(i, 0.009);
      face.push(winding(a, d, b, groove), winding(b, d, c, groove),
        winding(d, f, c, litEdge), winding(c, f, e, litEdge));
    }
  }
  const straw = layeredMesh(shell, (p, shade) => color.copy(strand)
    .multiplyScalar(shade * (0.86 + 0.17 * THREE.MathUtils.smoothstep(p[1], 0.04, 0.5))));
  const end = layeredMesh(face, (_, shade) => shade);
  const twine = [-0.26, 0.23].map(z => {
    const rope = new THREE.TorusGeometry(0.604, 0.016, 5, HAY_SEGMENTS).toNonIndexed();
    rope.translate(0, HAY_CENTER, z);
    return colorize(rope, 0xefcc86, 0.08);
  });
  const body = new ConvexGeometry(rings.flat().map(p => new THREE.Vector3(...p)));
  return { body, pieces: [straw, end, ...twine] };
}

function colorize(geometry, hex, variation = 0) {
  const color = new THREE.Color();
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  const { position } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const shade = 1 + (noise(position.getX(i), position.getY(i), position.getZ(i)) - 0.5) * variation;
    color.setHex(hex).multiplyScalar(shade).toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function stoneCoords(geometry, height) {
  const { position } = geometry.attributes;
  const coords = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) {
    coords.set([position.getX(i), position.getY(i), position.getZ(i), height], i * 4);
  }
  geometry.setAttribute('stoneCoords', new THREE.BufferAttribute(coords, 4));
  return geometry;
}

function weatheredRock(points, height) {
  const body = new ConvexGeometry(points.map(p => new THREE.Vector3(...p)));
  const { position } = body.attributes;
  const colors = new Float32Array(position.count * 3);
  const face = new THREE.Color();
  for (let i = 0; i < position.count; i += 3) {
    face.setHex(0xa49b89).multiplyScalar(0.91 + 0.16 * noise(i, 12, 5));
    for (let j = i; j < i + 3; j++) face.toArray(colors, j * 3);
  }
  body.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return { body, pieces: [stoneCoords(body, height)] };
}

export function styleLegacyRock(geometry) {
  return stoneCoords(colorize(geometry, 0x9a968c), 1);
}

export function styleStoneMaterial(material) {
  const applyWeather = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    applyWeather(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 stoneCoords;\nvarying vec4 vStoneCoords;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStoneCoords = stoneCoords;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec4 vStoneCoords;
      float stoneHash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.13, 0.47, 0.81)) * 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float stoneNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        vec4 v = mix(
          vec4(stoneHash(i), stoneHash(i + vec3(0, 1, 0)), stoneHash(i + vec3(0, 0, 1)), stoneHash(i + vec3(0, 1, 1))),
          vec4(stoneHash(i + vec3(1, 0, 0)), stoneHash(i + vec3(1, 1, 0)), stoneHash(i + vec3(1, 0, 1)), stoneHash(i + vec3(1, 1, 1))),
          f.x);
        return mix(mix(v.x, v.y, f.y), mix(v.z, v.w, f.y), f.z);
      }
    `).replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 stoneP = vStoneCoords.xyz;
      float relativeHeight = stoneP.y / vStoneCoords.w;
      float weatheredAreas = stoneNoise(stoneP * 3.6);
      float gravel = stoneNoise(stoneP * 24.0);
      float bedding = relativeHeight - 0.27 * stoneP.x / vStoneCoords.w + 0.10 * stoneP.z / vStoneCoords.w;
      bedding += 0.031 * weatheredAreas;
      float broadMottle = stoneNoise(stoneP * 1.73 + vec3(0.7, 1.2, 0.0));
      float mainBed = min(abs(bedding - 0.34), abs(bedding - 0.54));
      float erosion = smoothstep(0.27, 0.65, broadMottle + 0.22 * weatheredAreas);
      float seam = (1.0 - smoothstep(0.006, 0.019 + fwidth(bedding), mainBed)) * erosion;
      float ledge = smoothstep(0.009, 0.021, mainBed) * (1.0 - smoothstep(0.024, 0.055, mainBed));
      float bed = abs(fract(bedding * 9.9 + 0.15 * broadMottle) - 0.5);
      float fineBeds = (1.0 - smoothstep(0.025, 0.11 + fwidth(bed), bed)) * smoothstep(0.47, 0.74, weatheredAreas);
      float grainMask = 1.0 - smoothstep(0.40, 1.2, length(fwidth(stoneP * 24.0)));
      diffuseColor.rgb *= (0.82 + 0.31 * weatheredAreas + 0.21 * (gravel - 0.5) * grainMask);
      diffuseColor.rgb *= 1.0 - 0.38 * seam + 0.16 * ledge * erosion - 0.18 * fineBeds;
      float lichen = (1.0 - smoothstep(0.035, 0.30, relativeHeight))
        * smoothstep(0.38, 0.69, 0.75 * weatheredAreas + 0.25 * gravel);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.20, 0.065), lichen * 0.82);
    `);
  };
  return material;
}

export const HAY_MODEL = rolledHay();

// Low, partly buried fragments and a broad exposed bedrock outcrop.
export const ROCK_MODELS = {
  'rock-small': weatheredRock([
    [-0.42, -0.08, -0.18], [-0.30, -0.10, 0.30], [0.17, -0.09, 0.31],
    [0.40, -0.10, 0.06], [0.31, -0.10, -0.29], [-0.13, -0.10, -0.30],
    [-0.40, 0.07, 0.04], [-0.16, 0.16, 0.28], [0.12, 0.22, 0.14],
    [0.30, 0.185, -0.07], [0.05, 0.29, -0.16], [-0.19, 0.215, -0.15]
  ], 0.29),
  'rock-medium': weatheredRock([
    [-1.02, -0.22, -0.40], [-0.73, -0.22, 0.56], [0.17, -0.19, 0.64],
    [0.76, -0.19, 0.42], [0.89, -0.25, -0.30], [0.39, -0.24, -0.72], [-0.50, -0.24, -0.65],
    [-0.88, 0.31, 0.12], [-0.58, 0.52, 0.44], [0.27, 0.54, 0.57],
    [0.82, 0.47, 0.07], [0.64, 0.81, -0.25], [0.26, 1.06, -0.24],
    [-0.25, 0.91, -0.40], [-0.56, 0.55, -0.47], [0.04, 0.84, 0.37]
  ], 1.06),
  // A steep outcrop for the campaign. Keep the first ledge above a normal
  // jump on both faces, with the same geometry for rendering and contact.
  'rock-crag': weatheredRock([
    [-2.06, -0.39, -0.90], [-2.18, -0.41, 0.34], [-1.63, -0.46, 1.31],
    [-0.46, -0.44, 1.55], [0.90, -0.50, 1.28], [2.01, -0.36, 0.61],
    [2.10, -0.49, -0.49], [1.63, -0.54, -1.35], [-0.01, -0.43, -1.55],
    [-2.20, 2.01, -0.96], [-2.34, 1.87, 0.37], [-1.69, 2.25, 1.46],
    [-0.48, 2.18, 1.64], [0.97, 2.46, 1.33], [2.09, 2.64, 0.68],
    [2.26, 2.21, -0.52], [1.70, 2.75, -1.47], [0.01, 2.10, -1.62],
    [1.12, 3.12, -0.63], [0.48, 2.82, 0.88], [-1.47, 2.52, 0.61]
  ], 3.12),
  'rock-large': weatheredRock([
    [-2.20, -0.39, -0.96], [-2.34, -0.41, 0.37], [-1.69, -0.46, 1.46],
    [-0.48, -0.44, 1.64], [0.97, -0.50, 1.33], [2.09, -0.36, 0.68],
    [2.26, -0.49, -0.52], [1.70, -0.54, -1.47], [0.01, -0.43, -1.62],
    [-1.83, 0.82, 0.92], [-1.50, 1.35, -0.88], [-0.91, 1.49, 1.43],
    [0.74, 1.69, 1.48], [1.79, 2.06, 0.89], [2.33, 1.66, -0.35],
    [2.12, 2.78, -0.65], [1.43, 2.94, -1.04], [0.58, 2.57, -1.30],
    [0.91, 2.60, 0.64], [-0.38, 2.09, 0.27], [-0.68, 1.86, -1.04],
    [1.86, 2.58, 0.43]
  ], 2.94)
};
