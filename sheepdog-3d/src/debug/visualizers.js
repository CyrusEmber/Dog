export function createDebugVisualizers(context) {
  if (!context.params.debug) return { update() {} };

  const { THREE, scene, dog } = context;

  const barkGeo = new THREE.RingGeometry(10.9, 11, 32);
  barkGeo.rotateX(-Math.PI / 2);
  const barkMesh = new THREE.Mesh(
    barkGeo,
    new THREE.MeshBasicMaterial({ color: 0xffff00, side: THREE.DoubleSide, transparent: true, opacity: 0.4 })
  );
  barkMesh.visible = false;
  scene.add(barkMesh);

  let barkTimer = 0;
  context.events.on('dog:bark', () => {
    barkMesh.visible = true;
    barkTimer = 0.4;
  });

  return {
    update(dt = 0) {
      barkMesh.position.set(dog.position.x, dog.position.y + 0.1, dog.position.z);
      if (barkTimer > 0) {
        barkTimer -= dt;
        if (barkTimer <= 0) barkMesh.visible = false;
      }
    }
  };
}
