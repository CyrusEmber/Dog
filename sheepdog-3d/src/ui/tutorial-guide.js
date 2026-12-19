import { Group, Mesh, RingGeometry, Vector3, DynamicDrawUsage } from 'three';
import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';
import { createTutorialMarkers } from './tutorial-markers.js';

function groundRing(inner, outer, color, opacity) {
  const material = createWeatherMaterial('fabric', {
    baseColor: color, snowAccumulation: 0, wetDarkening: 0
  });
  material.emissive.set(color);
  material.emissiveIntensity = 1.2;
  material.transparent = true;
  material.opacity = opacity;
  material.depthWrite = false;
  registerMaterial(material);
  const geometry = new RingGeometry(inner, outer, 36, inner ? 1 : 3);
  geometry.rotateX(-Math.PI / 2);
  geometry.attributes.position.setUsage(DynamicDrawUsage);
  return new Mesh(geometry, material);
}

// Keep the ring on the pasture, but project a fixed-size pin above it so
// tall grass and the opening wide shot cannot hide the destination.
export function createTutorialGuide(context, marker) {
  const { scene, terrain, camera } = context;
  const radius = context.tutorial.stanceRadius;
  const point = new Vector3();
  const sheepTop = new Vector3();
  const ring = new Group();
  ring.name = 'Tutorial guide';
  ring.add(groundRing(0, radius - .11, 0xffae22, .32), groundRing(radius - .11, radius, 0xffcd42, .94));
  ring.visible = false;
  scene.add(ring);
  const updateMarkers = createTutorialMarkers(context);

  return function update(hidden) {
    updateMarkers(hidden);
    const target = context.tutorial.target;
    const gate = target?.kind === 'gate';
    ring.visible = !hidden && !!target && !gate;
    if (hidden || !target) {
      if (!marker.hidden) marker.hidden = true;
      return;
    }

    const { x, z } = target;
    const ground = terrain.getHeightAt(x, z);
    camera.updateMatrixWorld();
    point.set(x, ground + (gate ? 2.45 : .42), z).project(camera);
    const offscreen = Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
    // The gate and sheep overlap when the player drives straight ahead.
    if (gate && !offscreen) {
      sheepTop.copy(context.sheep.list[0].position);
      sheepTop.y += 2.6;
      sheepTop.project(camera);
      const overlap = Math.min(1, Math.max(0, 2 - Math.abs(sheepTop.x - point.x) / .1));
      if (Math.abs(sheepTop.z) <= 1) point.y += overlap * Math.max(0, Math.min(.72, sheepTop.y + .035) - point.y);
    }
    if (marker.hidden !== offscreen) marker.hidden = offscreen;
    if (!marker.hidden) {
      marker.classList.toggle('gate', gate);
      marker.style.transform = `translate(${(1 + point.x) * window.innerWidth / 2}px, ${(1 - point.y) * window.innerHeight / 2}px) translate(-50%, -100%)`;
    }

    if (gate || (ring.position.x === x && ring.position.z === z)) return;
    ring.position.set(x, ground, z);
    for (const { geometry } of ring.children) {
      const { position } = geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        position.setY(i, terrain.getHeightAt(x + position.getX(i), z + position.getZ(i)) - ground + .36);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
    }
  };
}
