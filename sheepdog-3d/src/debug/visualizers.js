import { NEIGHBOR_COUNT } from '../entities/sheep-flock.js';
import { barkProfile } from '../entities/bark.js';

export function createDebugVisualizers(context) {
  if (!context.params.debug) return { update() {} };

  const { THREE, scene } = context;
  const flockGeometry = new THREE.BufferGeometry();
  const flockLines = new THREE.LineSegments(flockGeometry, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.55
  }));
  flockLines.frustumCulled = false;
  scene.add(flockLines);

  const calm = new THREE.Color(0x4aff99);
  const stressed = new THREE.Color(0xff4825);
  const color = new THREE.Color();

  function updateFlock() {
    const { list, neighbors } = context.sheep;
    const capacity = list.length * NEIGHBOR_COUNT * 2;
    if ((flockGeometry.getAttribute('position')?.count ?? 0) < capacity) {
      flockGeometry.dispose();
      for (const name of ['position', 'color']) {
        flockGeometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(capacity * 3), 3));
      }
    }
    const points = flockGeometry.getAttribute('position');
    const colors = flockGeometry.getAttribute('color');
    let index = 0;
    for (const sheep of list) {
      if (sheep.state === 'penned') continue;
      color.copy(calm).lerp(stressed, sheep.behavior.stress);
      const a = sheep.position;
      for (const { other } of neighbors[sheep.id] ?? []) {
        const neighbor = list[other.id];
        if (neighbor.state === 'penned') continue;
        const b = neighbor.position;
        points.setXYZ(index, a.x, a.y + 0.9, a.z);
        colors.setXYZ(index++, color.r, color.g, color.b);
        points.setXYZ(index, b.x, b.y + 0.9, b.z);
        colors.setXYZ(index++, color.r, color.g, color.b);
      }
    }
    flockGeometry.setDrawRange(0, index);
    if (index) {
      points.needsUpdate = true;
      colors.needsUpdate = true;
    }
  }

  const barkGeo = new THREE.RingGeometry(0.99, 1, 64);
  barkGeo.rotateX(-Math.PI / 2);
  const barkMesh = new THREE.Mesh(
    barkGeo,
    new THREE.MeshBasicMaterial({ color: 0xffff00, side: THREE.DoubleSide, transparent: true, opacity: 0.4 })
  );
  barkMesh.visible = false;
  scene.add(barkMesh);

  let barkTimer = 0;
  context.events.on('dog:bark', ({ pos, stage }) => {
    barkMesh.position.copy(pos);
    barkMesh.scale.setScalar(barkProfile(stage).range);
    barkMesh.visible = true;
    barkTimer = 0.4;
  });

  return {
    update(dt = 0) {
      updateFlock();
      if (barkTimer > 0) {
        barkTimer -= dt;
        if (barkTimer <= 0) barkMesh.visible = false;
      }
    }
  };
}
