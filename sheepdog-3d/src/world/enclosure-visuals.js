import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRandom } from '../core/random.js';
import { createWeatherMaterial } from '../render/base-material.js';
import { getTextureSet } from '../render/textures.js';
import { registerMaterial } from '../weather/weather.js';
import { placeGeometry } from './prop-layout.js';
import { GATE_POST_WIDTH } from './sheep-size.js';

function bevelBlock(points, bevel, depth) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: 1 - depth * 2, bevelSize: bevel, bevelThickness: depth, bevelSegments: 1, steps: 1
  }).translate(0, 0, depth - 0.5);
}

const timber = bevelBlock([[-0.46, -0.46], [0.46, -0.46], [0.46, 0.46], [-0.46, 0.46]], 0.04, 0.12);
const box = new THREE.BoxGeometry();
const bolt = new THREE.SphereGeometry(1, 8, 6);
const stones = [
  [[-0.43, -0.28], [-0.31, -0.42], [0.32, -0.39], [0.43, -0.25], [0.34, 0.42], [-0.36, 0.38]],
  [[-0.42, -0.33], [0.30, -0.42], [0.43, -0.22], [0.41, 0.29], [0.20, 0.42], [-0.40, 0.36]],
  [[-0.43, -0.25], [-0.19, -0.42], [0.38, -0.34], [0.43, 0.27], [0.25, 0.42], [-0.38, 0.34]]
].map(points => bevelBlock(points, 0.07, 0.15));
const stoneColors = [0x97968a, 0xaaa99c, 0xb6b3a7, 0x939895, 0xa6aa9d, 0x9c938a];

export function colorGeometry(geometry, tint) {
  const color = new THREE.Color(tint);
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function addBatch(scene, name, pieces, material) {
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function segmentAxes({ x1, z1, x2, z2 }) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const length = Math.hypot(dx, dz);
  return { length, yaw: Math.atan2(-dz, dx), at: distance => [x1 + dx * distance / length, z1 + dz * distance / length] };
}

function timberPiece(position, size, rotation, rng, upright = false) {
  const geometry = placeGeometry(timber, position, size, rotation);
  const profile = timber.attributes.position;
  const uv = new Float32Array(profile.count * 2);
  const u = rng();
  const v = rng();
  for (let i = 0; i < profile.count; i++) {
    const across = upright ? profile.getX(i) : profile.getY(i);
    const along = upright ? profile.getY(i) * size[1] : profile.getX(i) * size[0];
    uv[i * 2] = u + (across + profile.getZ(i) * 0.6) * 0.46;
    uv[i * 2 + 1] = v + along * 0.48;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const value = rng.range(0.85, 1.16);
  return colorGeometry(geometry, new THREE.Color(value, value, value));
}

function sheepEmblem() {
  const shape = new THREE.Shape();
  shape.moveTo(-0.34, 0.03);
  shape.quadraticCurveTo(-0.35, 0.09, -0.26, 0.10);
  shape.quadraticCurveTo(-0.27, 0.21, -0.16, 0.15);
  shape.quadraticCurveTo(-0.11, 0.21, -0.06, 0.14);
  shape.quadraticCurveTo(0.01, 0.21, 0.07, 0.14);
  shape.quadraticCurveTo(0.14, 0.19, 0.18, 0.12);
  shape.quadraticCurveTo(0.27, 0.15, 0.30, 0.08);
  shape.quadraticCurveTo(0.37, 0.10, 0.31, 0.00);
  shape.quadraticCurveTo(0.31, -0.09, 0.23, -0.11);
  shape.lineTo(0.22, -0.20);
  shape.lineTo(0.18, -0.20);
  shape.lineTo(0.18, -0.12);
  shape.lineTo(0.09, -0.13);
  shape.lineTo(0.08, -0.21);
  shape.lineTo(0.04, -0.21);
  shape.lineTo(0.04, -0.13);
  shape.lineTo(-0.10, -0.11);
  shape.lineTo(-0.12, -0.19);
  shape.lineTo(-0.16, -0.19);
  shape.lineTo(-0.15, -0.10);
  shape.quadraticCurveTo(-0.21, -0.08, -0.22, 0.00);
  shape.quadraticCurveTo(-0.33, -0.02, -0.34, 0.03);
  return new THREE.ShapeGeometry(shape, 4);
}

const emblem = sheepEmblem();

export function renderPen({ scene, terrain, renderer }, { width, yaw, segments, posts, toWorld }, team) {
  const rng = createRandom(31527);
  const wood = [];
  const sign = [];
  const [signPostX, signPostZ] = toWorld(-width / 2, 0);
  for (const { x, z, height, gate } of posts) {
    const size = gate ? GATE_POST_WIDTH : 0.23;
    const base = terrain.getHeightAt(x, z);
    const post = timberPiece([x, base + height / 2 - 0.06, z], [size, height + 0.12, size], [0, yaw, 0], rng, true);
    wood.push(post);
    terrain.cover?.stamp(post);
  }
  for (const segment of segments) {
    const { length, yaw, at } = segmentAxes(segment);
    const span = length / segment.spans;
    for (let i = 0; i < segment.spans; i++) {
      const [x0, z0] = at(i * span);
      const [x1, z1] = at((i + 1) * span);
      const y0 = terrain.getHeightAt(x0, z0);
      const y1 = terrain.getHeightAt(x1, z1);
      const pitch = Math.atan2(y1 - y0, span);
      for (const level of [0.36, 0.77]) {
        wood.push(timberPiece([(x0 + x1) / 2, (y0 + y1) / 2 + segment.height * level, (z0 + z1) / 2],
          [Math.hypot(span, y1 - y0), rng.range(0.15, 0.18), segment.thickness * 0.65], [0, yaw, pitch], rng));
      }
    }
  }

  const signX = -width / 2 - 0.43;
  const signY = terrain.getHeightAt(signPostX, signPostZ) + 1.44;
  const [boardX, boardZ] = toWorld(signX, -0.18);
  for (const offset of [-0.22, 0, 0.22]) {
    wood.push(timberPiece([boardX, signY + offset, boardZ], [1.15, 0.222, 0.105], [0, yaw, 0], rng));
  }
  const [markX, markZ] = toWorld(signX, -0.238);
  sign.push(colorGeometry(placeGeometry(emblem, [markX, signY, markZ], [1.13, 1.13, 1], [0, yaw + Math.PI, 0]), 0xfff8e7));
  for (const x of [-0.48, 0.48]) {
    const [boltX, boltZ] = toWorld(signX + x, -0.231);
    for (const y of [-0.22, 0.22]) {
      sign.push(colorGeometry(placeGeometry(bolt, [boltX, signY + y, boltZ], [0.028, 0.028, 0.018], [0, yaw, 0]), 0x594637));
    }
  }

  const texture = getTextureSet('wood', 128, renderer?.capabilities.getMaxAnisotropy() ?? 4);
  const woodMaterial = createWeatherMaterial('wood', {
    map: texture.albedo, normalMap: texture.normal, normalScale: 0.6, snowAccumulation: 0.62
  });
  const signMaterial = createWeatherMaterial('wood', { roughness: 0.9, baseColor: team === 'red' ? 0xe76155 : team === 'blue' ? 0x579dea : 0xffffff });
  for (const material of [woodMaterial, signMaterial]) {
    material.vertexColors = true;
    registerMaterial(material);
  }
  return [addBatch(scene, 'Sheep pen timber', wood, woodMaterial), addBatch(scene, 'Sheep pen sign', sign, signMaterial)];
}

function followGround(geometry, terrain) {
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    positions.setY(i, positions.getY(i) + terrain.getHeightAt(positions.getX(i), positions.getZ(i)));
  }
  geometry.computeVertexNormals();
  return geometry;
}

function closedFarmGate(scene, terrain, x, z, width) {
  const pieces = [];
  function plank(dx, y, dz, w, h, d, tint, tilt = 0) {
    const board = placeGeometry(box, [x + dx, y, z + dz], [w, h, d], [0, 0, tilt]);
    pieces.push(colorGeometry(followGround(board, terrain), tint));
  }
  for (const side of [-1, 1]) {
    plank(side * width / 2, .8, 0, .42, 2, .72, 0x795235);
    plank(side * width / 2, 1.81, 0, .49, .13, .79, 0xbf996a);
    plank(side * .12, .79, .08, .17, 1.48, .16, 0x865338);
    const span = width / 2 - .32;
    plank(side * (width / 4 - .04), .8, .19, Math.hypot(span, 1.18), .17, .12, 0xc69a63,
      side * Math.atan2(1.18, span));
  }
  for (const y of [.2, .59, 1, 1.41]) plank(0, y, -.07, width, .22, .21, 0xac7445);
  const wood = createWeatherMaterial('wood', { roughness: .92 });
  wood.vertexColors = true;
  registerMaterial(wood);
  return addBatch(scene, 'Closed farm gate', pieces, wood);
}

export function renderStoneWall({ scene, terrain, backdropPreset }, { segments }) {
  const rng = createRandom(78631);
  const material = createWeatherMaterial('stone', { roughness: 0.94, snowAccumulation: 0.7 });
  material.vertexColors = true;
  registerMaterial(material);

  if (terrain.cover) {
    for (const segment of segments) {
      const { length, yaw, at } = segmentAxes(segment);
      const { thickness } = segment;
      const [x, z] = at(length / 2);
      const footprint = placeGeometry(box, [x, 0, z], [length + thickness, 1, thickness], [0, yaw, 0]);
      terrain.cover.stamp(footprint);
      footprint.dispose();
    }
  }
  const gateX = backdropPreset?.farmGateX;
  const gateWidth = 4.8;
  // Replace only the north wall's visible masonry. The continuous stone
  // collision segment still bounds the pasture, including the closed gate.
  let runs = segments;
  if (gateX != null) {
    const [north, ...rest] = segments;
    runs = [{ ...north, x2: gateX - gateWidth / 2, endsAtGate: true }, ...rest,
      { ...north, x1: gateX + gateWidth / 2, startsAtGate: true }];
  }
  const walls = runs.map((segment, side) => {
    const { height, thickness } = segment;
    const { length, yaw, at } = segmentAxes(segment);
    const pieces = [];

    // The shaded hearting fills the gaps between the individual face stones.
    const coreCount = Math.ceil(length / 3);
    const coreSpan = length / coreCount;
    for (let i = 0; i < coreCount; i++) {
      const [x, z] = at((i + 0.5) * coreSpan);
      const core = placeGeometry(box, [x, height * 0.31, z], [coreSpan + 0.06, height * 0.92, thickness * 0.69], [0, yaw, 0]);
      pieces.push(colorGeometry(followGround(core, terrain), 0x66665d));
    }

    // Change which face runs through the corner on each course, like a bonded stone corner.
    const courseHeights = [-0.19, 0.20, 0.48, 0.75, 1];
    for (let row = 0; row < courseHeights.length - 1; row++) {
      const cap = row === courseHeights.length - 2;
      const corner = thickness * ((side + row) % 2 ? -0.41 : 0.50);
      const start = segment.startsAtGate ? 0 : -corner;
      const end = length + (segment.endsAtGate ? 0 : corner);
      const count = Math.ceil((end - start) / [1.12, 0.83, 1.03, 0.71][row]);
      const rise = (courseHeights[row + 1] - courseHeights[row]) * height;
      const middle = (courseHeights[row + 1] + courseHeights[row]) * height / 2;
      let foot = start;
      for (let i = 0; i < count; i++) {
        const next = i === count - 1 ? end : start + (i + 1) * (end - start) / count + rng.range(-0.16, 0.16);
        const [x, z] = at((foot + next) / 2);
        const slab = placeGeometry(rng.pick(stones), [x, middle + rng.range(-0.028, 0.028), z],
          [next - foot + 0.018, rise + rng.range(-0.01, 0.06), thickness * (cap ? 1.03 : rng.range(0.91, 1.01))],
          [0, yaw + rng.range(-0.045, 0.045), rng.range(-0.07, 0.07)]);
        const tint = new THREE.Color(rng.pick(stoneColors)).multiplyScalar(row === 0 ? 0.89 : 1);
        pieces.push(colorGeometry(followGround(slab, terrain), tint));
        foot = next;
      }
    }

    return addBatch(scene, `Field stone wall ${side + 1}`, pieces, material);
  });
  if (gateX != null) walls.push(closedFarmGate(scene, terrain, gateX, segments[0].z1, gateWidth));
  return walls;
}
