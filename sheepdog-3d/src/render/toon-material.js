import { MeshStandardMaterial } from 'three';

export function createToonMaterial(color, { map, normalMap, normalScale = 0.6 } = {}) {
  const mat = new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, map, normalMap });
  if (normalMap) mat.normalScale.set(normalScale, normalScale);
  return mat;
}
