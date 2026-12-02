import * as THREE from 'three';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';
import { createGrazingMap, sampleMeadowColor } from './meadow.js';
import { createMeadowCover } from './meadow-cover.js';
import { FIELD_WIDTH as WIDTH, FIELD_DEPTH as DEPTH, FIELD_BOUNDS } from './field.js';
import { createTerrainHeights, SEGS_X, SEGS_Z } from './terrain-heights.js';

export function createTerrain(context) {
  const { scene } = context;
  const bounds = FIELD_BOUNDS;
  const grazing = createGrazingMap(bounds);
  const cover = createMeadowCover(bounds);
  // fork 隔离：地形消耗的 rng 序列不影响羊群等后续模块
  const { heights, getHeightAt } = createTerrainHeights(context.rng.fork());

  const geo = new THREE.PlaneGeometry(WIDTH, DEPTH, SEGS_X, SEGS_Z);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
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

  const material = createWeatherMaterial('grass', { roughness: 0.96, wetSpecular: 0.12 });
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
        diffuseColor.rgb = mix(mix(turf, groundDetail, grainDetail), soil, smoothstep(0.02, 0.62, covered));
      `)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.a = 1.0 - uMeadowOutlineMask;');
  };
  registerMaterial(material);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  scene.add(mesh);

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
