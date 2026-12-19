import { BufferGeometry, Float32BufferAttribute, Mesh, RingGeometry, DynamicDrawUsage } from 'three';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';

function markerMesh(scene, geometry, name, color, opacity) {
  const material = createWeatherMaterial('fabric', {
    baseColor: color, snowAccumulation: 0, wetDarkening: 0
  });
  material.emissive.set(color);
  material.emissiveIntensity = 1.2;
  material.transparent = true;
  material.opacity = opacity;
  material.depthWrite = false;
  registerMaterial(material);
  geometry.attributes.position.setUsage(DynamicDrawUsage);
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.visible = false;
  scene.add(mesh);
  return mesh;
}

function refreshGeometry(geometry) {
  geometry.attributes.position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

// Three chevrons in one mesh, each following the pasture's height.
function createDirection(scene) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(new Float32Array(18 * 3), 3));
  const indices = [];
  for (let i = 0; i < 18; i += 6) {
    indices.push(i, i + 5, i + 1, i + 1, i + 5, i + 4,
      i + 1, i + 3, i + 2, i + 1, i + 4, i + 3);
  }
  geometry.setIndex(indices);
  return markerMesh(scene, geometry, 'Tutorial direction', 0xffcf43, .96);
}

const chevron = [[-.55, -.32], [0, .04], [.55, -.32], [.55, .06], [0, .42], [-.55, .06]];

export function createTutorialMarkers(context) {
  const { scene, terrain } = context;
  let direction, rangeRing, unitCircle;
  let lastSheepX = Infinity, lastSheepZ = Infinity;
  let lastDogX = Infinity, lastDogZ = Infinity, lastRadius;

  return function update(hidden) {
    const { tutorial, sheep, dog, pen } = context;
    const showDirection = !hidden && tutorial.direction;
    const showRange = !hidden && tutorial.range > 0;
    if (direction) direction.visible = false;
    if (rangeRing) rangeRing.visible = false;
    if (!showDirection && !showRange) return;
    const animal = sheep.list[0];
    const target = animal.position;

    if (showDirection && animal.state !== 'penned') {
      const dx = pen.position.x - target.x, dz = pen.position.z - target.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 2.1) {
        direction ??= createDirection(scene);
        direction.visible = true;
        if (Math.hypot(target.x - lastSheepX, target.z - lastSheepZ) > .05) {
          const forwardX = dx / distance, forwardZ = dz / distance;
          // Stop the trail short of the entrance and leave room around the sheep.
          const length = Math.min(5.4, distance - 2);
          const positions = direction.geometry.attributes.position;
          for (let i = 0; i < 3; i++) {
            const offset = 1.95 + length * (i + .5) / 3;
            const scale = 1.4 * length / 5.4;
            for (let j = 0; j < chevron.length; j++) {
              const [side, forward] = chevron[j];
              const x = target.x + forwardX * (offset + forward * scale) + forwardZ * side * scale;
              const z = target.z + forwardZ * (offset + forward * scale) - forwardX * side * scale;
              positions.setXYZ(i * 6 + j, x, terrain.getHeightAt(x, z) + .55, z);
            }
          }
          refreshGeometry(direction.geometry);
          lastSheepX = target.x;
          lastSheepZ = target.z;
        }
      }
    }

    if (showRange) {
      if (!rangeRing) {
        const geometry = new RingGeometry(.98, 1, 96);
        geometry.rotateX(-Math.PI / 2);
        unitCircle = geometry.attributes.position.array.slice();
        rangeRing = markerMesh(scene, geometry, 'Tutorial bark range', 0xffcf43, .9);
      }
      rangeRing.visible = true;
      const radius = tutorial.range;
      const { x, z } = tutorial.rangeOrigin ?? dog.position;
      if (radius !== lastRadius || Math.hypot(x - lastDogX, z - lastDogZ) > .05) {
        const positions = rangeRing.geometry.attributes.position;
        for (let i = 0; i < positions.count; i++) {
          const ux = unitCircle[i * 3], uz = unitCircle[i * 3 + 2];
          // Keep the stroke readable at each of the four bark ranges.
          const scale = Math.hypot(ux, uz) < .99 ? (radius - Math.min(.24, radius * .15)) / .98 : radius;
          const px = x + ux * scale, pz = z + uz * scale;
          positions.setXYZ(i, px, terrain.getHeightAt(px, pz) + .42, pz);
        }
        refreshGeometry(rangeRing.geometry);
        lastDogX = x;
        lastDogZ = z;
        lastRadius = radius;
      }
      const reaches = tutorial.rangeOrigin ? tutorial.rangeHit : dog.position.distanceTo(target) <= radius;
      const color = reaches ? 0x7bf5a0 : 0xffcf43;
      rangeRing.material.color.setHex(color);
      rangeRing.material.emissive.setHex(color);
    }
  };
}
