import { createWeatherMaterial } from '../render/base-material.js';
import { registerMaterial } from '../weather/weather.js';

export function createPartyTerrain(context, level) {
  const { THREE, terrain, scene, pen } = context;
  const h = terrain.getHeightAt;
  if (level.river) {
    const { z, width, bridgeX, bridgeWidth } = level.river;
    const { minX, maxX } = terrain.bounds;
    function strip(x1, x2, color, lift) {
      const geometry = new THREE.PlaneGeometry(x2 - x1, width, Math.ceil(x2 - x1), 8);
      geometry.rotateX(-Math.PI / 2);
      geometry.translate((x1 + x2) / 2, 0, z);
      const points = geometry.getAttribute('position');
      for (let i = 0; i < points.count; i++) points.setY(i, h(points.getX(i), points.getZ(i)) + lift);
      geometry.computeVertexNormals();
      const material = createWeatherMaterial(color === 0xa17145 ? 'wood' : 'stone', { baseColor: color, roughness: .55 });
      registerMaterial(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.receiveShadow = true;
      scene.add(mesh);
      terrain.cover.paint([{ points: [[x1, z], [x2, z]], radius: width / 2 }]);
    }
    const left = bridgeX - bridgeWidth / 2;
    const right = bridgeX + bridgeWidth / 2;
    strip(minX, left, 0x368aa9, .045);
    strip(right, maxX, 0x368aa9, .045);
    strip(left, right, 0xa17145, .075);
    const banks = [[minX, left - width / 2], [right + width / 2, maxX]].map(([x1, x2]) =>
      ({ x1, x2, z1: z, z2: z, thickness: width, height: 3.4, kind: 'water' }));
    pen.barriers = [...pen.barriers, ...banks];
  }
  const points = [...(level.food ?? []), ...(level.chaosFood ?? [])];
  if (!points.length) return { river: level.river, update() {} };
  const shape = new THREE.CylinderGeometry(.13, .2, .18, 8);
  const material = createWeatherMaterial('grass', { baseColor: 0xe7a932 });
  registerMaterial(material);
  const markers = points.map(([x, z], index) => {
    const patch = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3;
      const food = new THREE.Mesh(shape, material);
      food.position.set(x + Math.cos(angle) * .42, h(x, z) + .09, z + Math.sin(angle) * .42);
      patch.add(food);
    }
    scene.add(patch);
    return [patch, index < (level.food?.length ?? 0)];
  });
  return {
    river: level.river,
    update() {
      for (const [patch, permanent] of markers) patch.visible = permanent || context.party.phase >= 2;
    }
  };
}
