import * as THREE from 'three';
import { createToonMaterial } from '../render/toon-material.js';
import { getTextureSet } from '../render/textures.js';
import { gatePosts } from './field.js';

export function createPen(context, config = {}) {
  const { scene, params } = context;

  const px       = config.pos?.[0] ?? 40;
  const py       = config.pos?.[1] ?? 0;
  const pz       = config.pos?.[2] ?? -20;
  const width    = config.width    ?? 3.0;
  const rotation = ((config.rotation ?? 90) * Math.PI) / 180;

  if (params.debug) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(width, 2, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x00ff00, transparent: true, opacity: 0.35 })
    );
    mesh.position.set(px, py + 1, pz);
    mesh.rotation.y = rotation;
    scene.add(mesh);
  }

  // gate posts
  const wood = getTextureSet('wood', 512, context.renderer.capabilities.getMaxAnisotropy());
  const postMat = createToonMaterial(0xffffff, { map: wood.albedo, normalMap: wood.normal });
  const postGeo = new THREE.CylinderGeometry(0.1, 0.1, 2.0, 8);
  for (const [x, z] of gatePosts({ pos: [px, py, pz], width, rotation: config.rotation ?? 90 })) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(x, py + 1, z);
    post.castShadow = true;
    post.receiveShadow = true;
    scene.add(post);
    context.terrain.cover.stamp(postGeo, post.position.x, post.position.z);
  }

  const penPos    = new THREE.Vector3(px, py, pz);
  const invMatrix = new THREE.Matrix4()
    .makeRotationY(rotation)
    .setPosition(px, py, pz)
    .invert();
  const roamStart = new THREE.Vector3();
  const roamEnd = new THREE.Vector3();

  return {
    position: penPos,

    blocksRoaming(from, to) {
      const start = roamStart.copy(from).applyMatrix4(invMatrix);
      const end = roamEnd.copy(to).applyMatrix4(invMatrix);
      const halfWidth = width / 2 + 0.6;
      if (start.z === 0 && end.z < 0) return false;
      if (start.z * end.z > 0) return false;
      if (start.z === end.z) {
        return Math.min(start.x, end.x) <= halfWidth && Math.max(start.x, end.x) >= -halfWidth;
      }
      const crossX = start.x + (end.x - start.x) * (-start.z / (end.z - start.z));
      return Math.abs(crossX) <= halfWidth;
    },

    hasCrossed(sheepPos, prevPos) {
      const local     = sheepPos.clone().applyMatrix4(invMatrix);
      const prevLocal = prevPos.clone().applyMatrix4(invMatrix);
      return prevLocal.z < 0 && local.z >= 0 &&
             Math.abs(local.x) <= width / 2;
    }
  };
}
