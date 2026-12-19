import * as THREE from 'three';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';
import { createGrazingMap, sampleMeadowColor } from './meadow.js';
import { createMeadowCover } from './meadow-cover.js';
import { FIELD_BOUNDS, FIELD_WIDTH } from './field.js';
import { createTerrainHeights } from './terrain-heights.js';
import { SHELF_START, SHELF_END } from './backdrop-presets.js';

function landscapeBands(preset) {
  if (!preset) return [0, 12, 36, 95, 210, 420, 800].map(distance => ({ distance, height: -1.6 }));
  const terrace = preset.farmGateX != null
    ? [0, SHELF_START, 11, 13, 15, 17, 19, 22, 25, 28, SHELF_END] : [0, SHELF_START, SHELF_END];
  const bands = terrace.map(distance => ({ distance, height: preset.shelfHeight }));
  for (const ridge of preset.ridges) {
    const color = new THREE.Color(ridge.color);
    const radius = ridge.distance * 0.16;
    for (const side of [-1, 0, 1]) {
      bands.push({
        distance: ridge.distance + side * radius, color,
        height: ridge.height - Math.abs(side) * radius * 0.19, relief: ridge.relief, phase: ridge.distance
      });
    }
    bands.push({ distance: ridge.distance + 2 * radius, color, height: 0 });
  }
  return bands;
}

function createSurroundingLandscape(position, segmentsX, segmentsZ, width, depth, material, preset) {
  const cols = segmentsX + 1;
  const edge = [];
  for (let col = 0; col < segmentsX; col++) edge.push(col);
  for (let row = 0; row < segmentsZ; row++) edge.push(row * cols + segmentsX);
  for (let col = segmentsX; col > 0; col--) edge.push(segmentsZ * cols + col);
  for (let row = segmentsZ; row > 0; row--) edge.push(row * cols);

  const vertices = [];
  const colors = [];
  const indices = [];
  const color = new THREE.Color();
  const bands = landscapeBands(preset);
  const centerX = position.getX(0) + width / 2;
  const centerZ = position.getZ(0) + depth / 2;
  const soil = new THREE.Color(preset?.soilColor);
  const gate = preset?.farmGateX;
  for (const [band, { distance, height, color: tint, relief, phase }] of bands.entries()) {
    for (const [i, vertex] of edge.entries()) {
      let x = position.getX(vertex) + (position.getX(vertex) - centerX) * 2 * distance / width;
      let z = position.getZ(vertex) + (position.getZ(vertex) - centerZ) * 2 * distance / depth;
      let y = band === 0 ? position.getY(vertex) : height;
      // Round off the outer rings to keep the rectangular field corners
      // from forming a straight crease all the way up the mountainside.
      if (tint && preset.roundRidges) {
        const scale = Math.hypot(width / 2 + distance, depth / 2 + distance) / Math.hypot(x - centerX, z - centerZ);
        x = centerX + (x - centerX) * scale;
        z = centerZ + (z - centerZ) * scale;
      }
      if (relief) {
        // Use the same angle for the crest and both shoulders, including the corner seams.
        const a = Math.atan2(position.getZ(vertex) - centerZ, position.getX(vertex) - centerX);
        y += relief * (0.56 * Math.sin(6 * a + phase) + 0.32 * Math.sin(11 * a - phase) + 0.12 * Math.cos(19 * a));
      }
      vertices.push(x, y, z);
      const surface = tint ?? sampleMeadowColor(x, z, color);
      if (gate != null && i < segmentsX && distance < preset.barn.offset - 6) {
        // Paint the yard into the terrain itself, including the rising bank.
        const entrance = centerX + (preset.barn.at - .5) * width + Math.sin(preset.barn.yaw) * 8;
        const porch = centerX + (preset.cottage.at - .5) * width;
        const lane = THREE.MathUtils.lerp(gate, entrance, Math.min(1, distance / 20));
        const spur = Math.hypot(x - THREE.MathUtils.clamp(x, lane, porch), distance - 15 - Math.sin(x * .25));
        const track = Math.min(Math.abs(x - lane), spur, Math.hypot(x - porch, distance - 17));
        surface.lerp(soil, 1 - THREE.MathUtils.smoothstep(track, .48, 2.15));
      }
      colors.push(surface.r, surface.g, surface.b);
      if (band === 0) continue;
      const next = (i + 1) % edge.length;
      const inner = (band - 1) * edge.length;
      const outer = band * edge.length;
      indices.push(inner + i, inner + next, outer + i, inner + next, outer + next, outer + i);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Surrounding landscape';
  mesh.receiveShadow = true;
  return {
    mesh,
    syncEdge() {
      const outside = geometry.getAttribute('position');
      for (const [i, vertex] of edge.entries()) outside.setY(i, position.getY(vertex));
      outside.needsUpdate = true;
      geometry.computeVertexNormals();
    }
  };
}

export function createTerrain(context, rng = context.rng.fork()) {
  const { scene, fieldBounds: bounds = FIELD_BOUNDS } = context;
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const grazing = createGrazingMap(bounds);
  const cover = createMeadowCover(bounds);
  const { heights, segmentsX, segmentsZ, getHeightAt } = createTerrainHeights(rng, bounds);

  const geo = new THREE.PlaneGeometry(width, depth, segmentsX, segmentsZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);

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

  const material = createWeatherMaterial('grass', { roughness: 0.96, customWetness: true });
  material.vertexColors = true;
  const applyWeather = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    applyWeather(shader);
    shader.uniforms.uGrazing = { value: grazing.texture };
    shader.uniforms.uStaticCover = { value: cover.texture };
    shader.uniforms.uMeadowRect = { value: grazing.rect };
    shader.uniforms.uSoilColor = { value: new THREE.Color(context.backdropPreset?.soilColor ?? 0x644c35) };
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
        float inField = step(0.0, min(surfaceUv.x, surfaceUv.y)) * step(max(surfaceUv.x, surfaceUv.y), 1.0);
        float remainingGrass = mix(1.0, texture2D(uGrazing, surfaceUv).r, inField);
        float covered = texture2D(uStaticCover, surfaceUv).r * inField;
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
  const preset = context.backdropPreset;
  const landscape = preset || width > FIELD_WIDTH
    ? createSurroundingLandscape(pos, segmentsX, segmentsZ, width, depth, material, preset)
    : null;
  if (landscape) scene.add(landscape.mesh);

  // Camera and weather can cross the wall. Follow the slope and terrace without
  // changing the ground sampled by players, physics or the editor.
  function getVisualHeightAt(x, z) {
    const distance = Math.max(x - bounds.maxX, bounds.minX - x, z - bounds.maxZ, bounds.minZ - z);
    if (distance <= 0 || !preset) return getHeightAt(x, z);
    if (distance >= SHELF_START) return preset.shelfHeight;
    const edgeX = x * width / (width + 2 * distance);
    const edgeZ = z * depth / (depth + 2 * distance);
    return THREE.MathUtils.lerp(getHeightAt(edgeX, edgeZ), preset.shelfHeight, distance / SHELF_START);
  }

  return {
    mesh,
    width,
    depth,
    bounds,
    grazing,
    cover,
    getHeightAt,
    getVisualHeightAt,
    rebuild(heightData) {
      for (let i = 0; i < pos.count; i++) {
        heights[i] = heightData[i];
        pos.setY(i, heights[i]);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      landscape?.syncEdge();
    }
  };
}
