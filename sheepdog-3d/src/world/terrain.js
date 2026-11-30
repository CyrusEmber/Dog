import * as THREE from 'three';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';
import { smoothstep, lerp } from '../core/math.js';
import { createGrazingMap, sampleMeadowColor } from './meadow.js';
import { createMeadowCover } from './meadow-cover.js';
import { FIELD_WIDTH as WIDTH, FIELD_DEPTH as DEPTH, FIELD_BOUNDS } from './field.js';

const SEGS_X = 192;
const SEGS_Z = 124;
const AMPLITUDE = 0.55;

// [x, z, 全平半径, 过渡外径]：圈门与犬出生点压平，栅栏柱贴地
const FLAT_ZONES = [
  [40, -20, 5, 11],
  [0, 0, 3, 9]
];

export function createTerrain(context) {
  const { scene } = context;
  const bounds = FIELD_BOUNDS;
  const grazing = createGrazingMap(bounds);
  const cover = createMeadowCover(bounds);
  // fork 隔离：地形消耗的 rng 序列不影响羊群等后续模块
  const rng = context.rng.fork();
  const phase = Array.from({ length: 5 }, () => rng() * Math.PI * 2);

  function sampleHeight(x, z) {
    let h =
      Math.sin(x * 0.11 + phase[0]) * 0.9 +
      Math.cos(z * 0.14 + phase[1]) * 0.8 +
      Math.sin((x + z) * 0.07 + phase[2]) * 0.7 +
      Math.sin(x * 0.31 + z * 0.23 + phase[3]) * 0.25 +
      Math.cos(x * 0.47 - z * 0.39 + phase[4]) * 0.12;
    h *= AMPLITUDE;
    for (const [fx, fz, r0, r1] of FLAT_ZONES) {
      h = lerp(0, h, smoothstep(r0, r1, Math.hypot(x - fx, z - fz)));
    }
    return h;
  }

  const geo = new THREE.PlaneGeometry(WIDTH, DEPTH, SEGS_X, SEGS_Z);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const heights = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    heights[i] = sampleHeight(pos.getX(i), pos.getZ(i));
    pos.setY(i, heights[i]);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    sampleMeadowColor(pos.getX(i), pos.getZ(i), color).toArray(colors, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = createWeatherMaterial('grass', { roughness: 0.96, customWetness: true });
  material.vertexColors = true;
  const applyWeather = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    applyWeather(shader);
    shader.uniforms.uGrazing = { value: grazing.texture };
    shader.uniforms.uStaticCover = { value: cover.texture };
    shader.uniforms.uMeadowRect = { value: grazing.rect };
    shader.uniforms.uSoilColor = { value: new THREE.Color('#644c35') };
    shader.uniforms.uMeadowOutlineMask = context.render?.outlineMask ?? { value: 0 };
    shader.vertexShader = `varying vec2 vMeadowPosition;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvMeadowPosition = (modelMatrix * vec4(transformed, 1.0)).xz;'
    );
    shader.fragmentShader = `
      uniform sampler2D uGrazing;
      uniform sampler2D uStaticCover;
      uniform vec4 uMeadowRect;
      uniform vec3 uSoilColor;
      uniform float uMeadowOutlineMask;
      varying vec2 vMeadowPosition;

      float groundHash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }

      float groundNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), f.x),
                   mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + 1.0), f.x), f.y);
      }

      ${shader.fragmentShader}
    `
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        vec2 surfaceUv = (vMeadowPosition - uMeadowRect.xy) / uMeadowRect.zw;
        float remainingGrass = texture2D(uGrazing, surfaceUv).r;
        float covered = texture2D(uStaticCover, surfaceUv).r;
        vec3 stubble = diffuseColor.rgb * vec3(0.57, 0.79, 0.68);
        vec3 turf = mix(stubble, diffuseColor.rgb, smoothstep(0.12, 0.9, remainingGrass));
        // 厘米级的草根和泥土间隙。像素覆盖不了细节时只保留草地综合色。
        vec2 grain = vMeadowPosition * 8.0;
        float flecks = groundNoise(grain + groundNoise(vMeadowPosition * 2.3));
        float footprint = max(length(dFdx(grain)), length(dFdy(grain)));
        float exposedSoil = smoothstep(0.68, 0.94, flecks) * 0.84;
        vec3 groundDetail = mix(turf * mix(0.86, 1.08, flecks), uSoilColor, exposedSoil);
        float grainDetail = 1.0 - smoothstep(0.35, 1.2, footprint);
        vec3 soil = uSoilColor * (1.0 + (flecks - 0.5) * 0.32 * grainDetail);
        float bareSoil = smoothstep(0.02, 0.62, covered);
        float soilAmount = mix(exposedSoil * grainDetail, 1.0, bareSoil);
        float pooling = 0.0;
        if (uWetness > 0.001) {
          pooling = smoothstep(0.39, 0.71, groundNoise(vMeadowPosition * 1.65))
            * smoothstep(0.94, 0.996, normalize(vWorldNormal).y) * soilAmount;
        }
        float wetFilm = uWetness * (0.07 + 0.18 * soilAmount + pooling * 1.14);
        diffuseColor.rgb = mix(mix(turf, groundDetail, grainDetail), soil, bareSoil);
        diffuseColor.rgb *= 1.0 - uWetness * mix(0.24, 0.52, soilAmount);
      `)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, mix(0.78, 0.32, pooling), uWetness);
      `)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 1.0 - uMeadowOutlineMask;');
  };
  registerMaterial(material);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  scene.add(mesh);

  const cols = SEGS_X + 1;
  const rows = SEGS_Z + 1;

  // bilinear sample of terrain height at world (x, z)
  function getHeightAt(wx, wz) {
    const fx = THREE.MathUtils.clamp((wx - bounds.minX) / WIDTH * (cols - 1), 0, cols - 1);
    const fz = THREE.MathUtils.clamp((wz - bounds.minZ) / DEPTH * (rows - 1), 0, rows - 1);
    const ix = Math.min(cols - 2, Math.floor(fx));
    const iz = Math.min(rows - 2, Math.floor(fz));
    const tx = fx - ix;
    const tz = fz - iz;

    const h00 = heights[iz       * cols + ix];
    const h10 = heights[iz       * cols + (ix + 1)];
    const h01 = heights[(iz + 1) * cols + ix];
    const h11 = heights[(iz + 1) * cols + (ix + 1)];

    return h00 * (1 - tx) * (1 - tz) +
           h10 *      tx  * (1 - tz) +
           h01 * (1 - tx) *      tz  +
           h11 *      tx  *      tz;
  }

  return {
    mesh,
    width: WIDTH,
    depth: DEPTH,
    bounds,
    grazing,
    cover,
    getHeightAt,
    rebuild(heightData) {
      for (let i = 0; i < pos.count; i++) {
        heights[i] = heightData[i];
        pos.setY(i, heights[i]);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  };
}
