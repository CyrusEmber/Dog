import { DoubleSide, ShaderChunk, Vector2, Vector4 } from 'three';
import { createWeatherMaterial } from './base-material.js';

const VERTEX_INPUTS = `
  attribute vec3 aRoot;
  attribute vec4 aShape;
  attribute vec4 aLeaf;
  attribute vec3 aTint;
  attribute vec2 aHabitat;
  attribute float aDetail;
  uniform float uTime;
  uniform float uWind;
  uniform vec2 uGrassHeights;
  uniform float uRootShade;
  uniform vec2 uWindHeading;
  uniform sampler2D uTrail;
  uniform sampler2D uGrazing;
  uniform vec4 uMeadowRect;
  uniform vec4 uGrassRanges;
  varying vec4 vBlade;
  varying vec3 vBladeTint;
  varying float vFilmPhase;
  varying vec2 vCoverUv;
`;

const BEND_BLADE = `
  #include <beginnormal_vertex>
  float t = position.y;
  float edge = position.x;
  vec2 forward = vec2(cos(aShape.x), sin(aShape.x));
  vec2 acrossWind = vec2(-uWindHeading.y, uWindHeading.x);
  vec2 meadowUv = (aRoot.xz - uMeadowRect.xy) / uMeadowRect.zw;
  vec3 trail = texture2D(uTrail, meadowUv).rgb;
  float growth = smoothstep(0.07, 1.0, texture2D(uGrazing, meadowUv).r);
  float leafHeight = mix(uGrassHeights.x, uGrassHeights.y, aShape.y);
  float height = mix(0.068 * (1.0 - aDetail), leafHeight, growth);
  float dist = distance(cameraPosition, aRoot);
  vec2 range = mix(uGrassRanges.xy, uGrassRanges.zw, aDetail);
  float cover = 1.0 - smoothstep(range.x, range.y, dist);
  float farWidth = 1.0 + (1.0 - aDetail) * smoothstep(uGrassRanges.z, uGrassRanges.w, dist) * 0.60;

  float downwind = dot(aRoot.xz, uWindHeading);
  float crosswind = dot(aRoot.xz, acrossWind);
  float front = sin(downwind * 0.48 - uTime * 1.8 + sin(crosswind * 0.39));
  float gust = smoothstep(-0.44, 0.93, front);
  float eddy = sin(downwind * 1.02 + crosswind * 0.75 - uTime * 2.8);
  float flutter = sin(uTime * 5.7 - downwind * 2.9 + aLeaf.w * 6.28318);
  vec2 wind = uWind * aHabitat.x * (
    uWindHeading * (0.15 + gust * 0.76 + eddy * 0.10)
    + acrossWind * (eddy * 0.18 + flutter * 0.044)
  );
  vec2 pressed = trail.b > 0.0 ? (trail.rg - 0.5) * 2.3 : vec2(0.0);
  vec2 flex = (wind * mix(1.16, 0.36, aLeaf.y) + pressed) * height * growth;
  vec2 lean = forward * aShape.w * height;
  float sag = min(0.56, length(flex) / max(height, 0.05) * 0.14 + trail.b * 0.44);

  // 三次贝塞尔主脉与解析切线。改变控制点时叶根仍留在地表。
  vec3 p1 = vec3(lean.x * 0.11, height * 0.40, lean.y * 0.11);
  vec2 middleBend = lean * 0.52 + flex * 0.32;
  vec2 tipBend = lean + flex;
  vec3 p2 = vec3(middleBend.x, height * (0.83 - sag * 0.38), middleBend.y);
  vec3 p3 = vec3(tipBend.x, height * (1.0 - sag), tipBend.y);
  float s = 1.0 - t;
  vec3 midrib = 3.0 * s * s * t * p1 + 3.0 * s * t * t * p2 + t * t * t * p3;
  vec3 tangent = normalize(s * s * p1 + 2.0 * s * t * (p2 - p1) + t * t * (p3 - p2)
    + vec3(0.0, 0.0001, 0.0));
  vec3 lateral = vec3(-forward.y, 0.0, forward.x);
  lateral = normalize(lateral - dot(lateral, tangent) * tangent);
  vec3 face = normalize(cross(tangent, lateral));
  float twist = t * (aLeaf.x + flutter * 0.12 * growth * uWind * aHabitat.x);
  vec3 rolled = lateral * cos(twist) + face * sin(twist);
  face = normalize(cross(tangent, rolled));
  float fold = mix(0.16, 0.41, aLeaf.z) * (1.0 - t * 0.58);
  float ripple = sin(t * 27.0 + edge * 1.8 + aLeaf.w * 6.28) * 0.09 * aDetail;
  float halfWidth = aShape.z * pow(s, 0.68) * (0.77 + 0.23 * smoothstep(0.01, 0.19, t));
  halfWidth *= mix(0.38, 1.0, sqrt(growth)) * farWidth;
  vec3 section = halfWidth * (rolled * edge + face * edge * edge * (fold + ripple));
  vec3 bladePosition = aRoot + (midrib + section) * cover;
  vCoverUv = ((modelMatrix * vec4(bladePosition, 1.0)).xz - uMeadowRect.xy) / uMeadowRect.zw;
  objectNormal = normalize(cross(tangent, rolled + face * 2.0 * edge * (fold + ripple)));

  float rootOcclusion = uRootShade * growth * (1.0 - smoothstep(0.0, 0.80, t)) * (0.67 + aHabitat.y * 0.43);
  vBladeTint = aTint * (1.0 - rootOcclusion) * mix(vec3(0.72, 0.93, 0.82), vec3(1.0), growth);
  vBlade = vec4(t, edge, aLeaf.z * growth, aDetail);
  vFilmPhase = aLeaf.w;
`;

const PIGMENT = `
  #include <color_fragment>
  float leafT = vBlade.x;
  float edgeDist = abs(vBlade.y);
  float age = vBlade.z;
  float veinAA = max(fwidth(vBlade.y), 0.021);
  float vein = 1.0 - smoothstep(0.026, 0.088 + veinAA, edgeDist);
  vein *= (1.0 - smoothstep(0.17, 0.65, veinAA)) * vBlade.w;
  float pleat = cos(leafT * 34.0 - edgeDist * 5.2);
  float fineDetail = 1.0 - smoothstep(0.12, 0.56, fwidth(leafT * 6.0));
  vec3 pigment = vBladeTint * (0.95 + leafT * 0.22 + vein * 0.24 + pleat * fineDetail * vBlade.w * 0.044);
  float dryTip = smoothstep(0.87, 0.99, age) * smoothstep(0.66, 1.0, leafT);
  diffuseColor.rgb *= mix(pigment, pigment * vec3(1.49, 0.97, 0.55), dryTip);

  // 霜雪覆盖由叶面朝向和叶片位置决定，避免视线掠过时突然出现一圈白边。
  float up = abs(normalize(vWorldNormal).y);
  float snow = uSnowCover * uSnowAccum * (0.28 + 0.72 * up * up);
  float frost = uFrostLevel * (0.19 + 0.36 * leafT);
  float coat = clamp(snow + frost, 0.0, 1.0);
  float leafWetness = uWetness * (1.0 - coat);
  float wetFilm = 0.0;
  if (uWetness > 0.001 && uSnowCover < 0.45) {
    float streakStart = mix(0.15, 0.48, vFilmPhase);
    float wetStreak = smoothstep(streakStart, streakStart + 0.12, leafT)
      * (1.0 - smoothstep(streakStart + 0.22, streakStart + 0.39, leafT));
    float streakWidth = 0.30 + 0.32 * vFilmPhase;
    float streakAcross = 1.0 - smoothstep(streakWidth, streakWidth + max(0.18, veinAA), edgeDist);
    wetFilm = leafWetness * (0.025 + 2.75 * wetStreak * mix(0.48, streakAcross, vBlade.w))
      * mix(1.0, 0.66, age);
  }
  vec3 bareLeafColor = diffuseColor.rgb * mix(vec3(1.0), vec3(0.72, 0.86, 0.75), leafWetness);
  diffuseColor.rgb = mix(bareLeafColor, vec3(0.64, 0.70, 0.75), coat * uSnowWhiteness);
`;

function foliageLighting() {
  const lights = ShaderChunk.lights_fragment_begin;
  const directional = lights.indexOf('getDirectionalLightInfo(');
  const direct = lights.indexOf('RE_Direct(', directional);
  // 在太阳光乘过阴影之后计算叶片透射，沿用这一光源的遮挡。
  return lights.slice(0, direct) + `
    {
      float fromBack = max(0.0, -dot(geometryNormal, directLight.direction));
      float scatter = pow(max(0.0, dot(geometryViewDir, -directLight.direction)), 2.1);
      float thickness = mix(0.35, 0.82, vBlade.z) * (1.16 - vBlade.x * 0.58);
      vec3 absorption = mix(vec3(2.25, 0.59, 3.05), vec3(1.60, 0.98, 2.75), vBlade.z);
      vec3 transmitted = exp(-absorption * thickness / max(0.27, fromBack));
      float leafTransmission = (1.0 - smoothstep(0.0, 0.52, coat)) * (1.0 - 0.68 * leafWetness);
      reflectedLight.directDiffuse += directLight.color * bareLeafColor * transmitted
        * pow(fromBack, 0.67) * (0.53 + scatter * 0.74) * leafTransmission;
    }
  ` + lights.slice(direct);
}

export function createGrassMaterial(trail, grazing, cover, windHeading, meadowRange, detailRange, outlineMask = { value: 0 }) {
  const time = { value: 0 };
  const wind = { value: 1 };
  const heights = { value: new Vector2(0.18, 0.76) };
  const rootShade = { value: 0.46 };
  const snowWhiteness = { value: 0.65 };
  const ranges = new Vector4(...meadowRange, ...detailRange);
  const material = createWeatherMaterial('grass', {
    roughness: 0.80,
    customWetness: true,
    snowAccumulation: 0.55,
    customSnow: true
  });
  material.side = DoubleSide;
  const applyWeather = material.onBeforeCompile;
  const lighting = foliageLighting();

  material.onBeforeCompile = (shader) => {
    applyWeather(shader);
    Object.assign(shader.uniforms, {
      uTime: time,
      uWind: wind,
      uGrassHeights: heights,
      uRootShade: rootShade,
      uSnowWhiteness: snowWhiteness,
      uWindHeading: { value: windHeading },
      uTrail: { value: trail.texture },
      uGrazing: { value: grazing.texture },
      uStaticCover: { value: cover.texture },
      uMeadowRect: { value: trail.rect },
      uGrassRanges: { value: ranges },
      uMeadowOutlineMask: outlineMask
    });
    shader.vertexShader = (VERTEX_INPUTS + shader.vertexShader)
      .replace('#include <beginnormal_vertex>', BEND_BLADE)
      .replace('#include <begin_vertex>', 'vec3 transformed = bladePosition;');
    shader.fragmentShader = `
      uniform float uMeadowOutlineMask;
      uniform float uSnowWhiteness;
      uniform sampler2D uStaticCover;
      varying vec4 vBlade;
      varying vec3 vBladeTint;
      varying float vFilmPhase;
      varying vec2 vCoverUv;
      ${shader.fragmentShader}
    `
      // 用叶片当前的位置裁掉跨进覆盖区的部分，阵风与踩踏后同样生效。
      .replace('#include <clipping_planes_fragment>', `
        #include <clipping_planes_fragment>
        if (texture2D(uStaticCover, vCoverUv).r >= 0.5) discard;
      `)
      .replace('#include <color_fragment>', PIGMENT)
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.43, leafWetness);
      `)
      .replace('#include <lights_fragment_begin>', lighting)
      // HDR alpha 仅标记描边类别，保留草叶正常的深度遮挡。
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 1.0 - uMeadowOutlineMask;');
  };
  return { material, time, wind, heights, rootShade, snowWhiteness, ranges };
}
