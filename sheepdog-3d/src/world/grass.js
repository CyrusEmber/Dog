import * as THREE from 'three';
import { createGrassTrail } from './grass-trail.js';
import { plantMeadowLeaves } from './meadow-ecology.js';
import { createGrassMaterial } from '../render/grass-material.js';
import { registerMaterial } from '../weather/weather.js';
import { saturate } from '../core/math.js';
import { FIELD_DEPTH, FIELD_WIDTH } from './field.js';
import { getDogs } from '../entities/dogs.js';

const CHUNK_SIZE = 5;
const DETAIL_RANGE = [9, 16];
const MEADOW_RANGE = [33, 46];
const LARGE_DETAIL_RANGE = [7, 12];
const LARGE_MEADOW_RANGE = [24, 34];
const WIND_HEADING = new THREE.Vector2(0.93, 0.37).normalize();

function buildBlade(detailed, lowQuality) {
  const sections = detailed && !lowQuality ? [0, 0.18, 0.36, 0.55, 0.73, 0.89]
    : [0, 0.33, 0.66];
  const edges = detailed ? [-1, 0, 1] : [-1, 1];
  const positions = [];
  const normals = [];
  const detail = [];
  const indices = [];

  for (const t of sections) {
    for (const edge of edges) {
      positions.push(edge, t, 0);
      normals.push(0, 1, 0);
      detail.push(Number(detailed));
    }
  }
  const tip = positions.length / 3;
  positions.push(0, 1, 0);
  normals.push(0, 1, 0);
  detail.push(Number(detailed));

  const stride = edges.length;
  for (let row = 0; row < sections.length - 1; row++) {
    for (let col = 0; col < stride - 1; col++) {
      const i = row * stride + col;
      indices.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1);
    }
  }
  for (let col = 0; col < stride - 1; col++) {
    indices.push(tip - stride + col, tip, tip - stride + col + 1);
  }

  return {
    index: new THREE.Uint16BufferAttribute(indices, 1),
    position: new THREE.Float32BufferAttribute(positions, 3),
    normal: new THREE.Float32BufferAttribute(normals, 3),
    aDetail: new THREE.Float32BufferAttribute(detail, 1)
  };
}

export function createGrass(context) {
  const { scene, terrain, params, camera } = context;
  if (params.grass === '0') return { mesh: null, count: 0, update() {}, setWindStrength() {} };

  const rng = context.rng.fork();
  const trail = createGrassTrail(terrain);
  const { grazing, cover } = terrain;
  const areaRatio = terrain.width * terrain.depth / (FIELD_WIDTH * FIELD_DEPTH);
  const largeField = areaRatio > 1;
  const meadowRange = largeField ? LARGE_MEADOW_RANGE : MEADOW_RANGE;
  const detailRange = largeField ? LARGE_DETAIL_RANGE : DETAIL_RANGE;
  const { material, time, wind, heights, rootShade, snowWhiteness, ranges } = createGrassMaterial(
    trail, grazing, cover, WIND_HEADING, meadowRange, detailRange, context.render?.outlineMask
  );
  registerMaterial(material);

  const mesh = new THREE.Group();
  mesh.name = 'meadow';
  scene.add(mesh);
  const lowQuality = context.quality.name === 'low';
  const layers = [buildBlade(false, lowQuality), buildBlade(true, lowQuality || largeField)];
  // Spread the grass budget between more chunks while keeping every area planted.
  const spacing = Math.max(1, areaRatio ** 0.30);
  const field = plantMeadowLeaves(terrain, context.props?.vegetation, rng, WIND_HEADING, lowQuality, CHUNK_SIZE, spacing);
  const chunks = [];
  let count = 0;

  for (const samples of field.values()) {
    for (const [i, blade] of layers.entries()) {
      const { roots, shapes, leaves, tints, habitat } = samples[i];
      if (!roots.length) continue;
      const geo = new THREE.InstancedBufferGeometry();
      geo.setIndex(blade.index);
      for (const key of ['position', 'normal', 'aDetail']) geo.setAttribute(key, blade[key]);
      geo.setAttribute('aRoot', new THREE.InstancedBufferAttribute(new Float32Array(roots), 3));
      geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(new Float32Array(shapes), 4));
      geo.setAttribute('aLeaf', new THREE.InstancedBufferAttribute(new Float32Array(leaves), 4));
      geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 3));
      geo.setAttribute('aHabitat', new THREE.InstancedBufferAttribute(new Float32Array(habitat), 2));
      geo.instanceCount = roots.length / 3;
      count += geo.instanceCount;

      const rootBounds = new THREE.Box3().setFromBufferAttribute(geo.getAttribute('aRoot'));
      // 极限草高、阵风和踩踏叠加时，叶尖也须保留在裁剪边界内。
      geo.boundingBox = rootBounds.clone().expandByScalar(5.5);
      geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
      const patch = new THREE.Mesh(geo, material);
      patch.receiveShadow = true;
      mesh.add(patch);
      chunks.push({ patch, rootBounds, detailed: i === 1 });
    }
  }

  function updateChunkVisibility() {
    for (const { patch, rootBounds, detailed } of chunks) {
      const distance = detailed ? ranges.w : ranges.y;
      patch.visible = rootBounds.distanceToPoint(camera.position) < distance;
    }
  }

  const sources = [];
  return {
    mesh,
    count,
    trail,

    setWindStrength(v) { wind.value = THREE.MathUtils.clamp(v, 0, 2); },

    get appearance() {
      return {
        minHeight: heights.value.x, maxHeight: heights.value.y,
        rootShade: rootShade.value, snowWhiteness: snowWhiteness.value, viewDistance: ranges.y
      };
    },

    setAppearance({
      minHeight, maxHeight, rootShade: shade,
      snowWhiteness: white = snowWhiteness.value, viewDistance = ranges.y
    }) {
      const min = THREE.MathUtils.clamp(minHeight, 0.08, 1.15);
      heights.value.set(min, THREE.MathUtils.clamp(maxHeight, min, 1.15));
      rootShade.value = THREE.MathUtils.clamp(shade, 0, 0.8);
      snowWhiteness.value = THREE.MathUtils.clamp(white, 0, 1);
      const distance = THREE.MathUtils.clamp(viewDistance, 20, 70);
      if (distance !== ranges.y) {
        ranges.x = Math.max(ranges.w, distance * meadowRange[0] / meadowRange[1]);
        ranges.y = distance;
        updateChunkVisibility();
      }
    },

    update(dt) {
      time.value += dt;
      updateChunkVisibility();
      const { sheep } = context;
      sources.length = 0;
      for (const dog of getDogs(context)) {
        const run = saturate(dog.speed / 9);
        sources.push({ x: dog.position.x, z: dog.position.z, radius: 1.3 + run * 0.5, strength: 0.7 + run * 0.3 });
      }
      for (const s of sheep.list) {
        if (s.state === 'penned') continue;
        sources.push({ x: s.position.x, z: s.position.z, radius: 0.68 * s.model.scale.x, strength: 0.75 });
      }
      trail.update(dt, sources);
    }
  };
}
