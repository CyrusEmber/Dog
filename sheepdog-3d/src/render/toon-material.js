import { DataTexture, MeshToonMaterial, NearestFilter, RedFormat, UnsignedByteType } from '../vendor/three-r180.js';

let gradient = null;

function getGradient() {
  if (!gradient) {
    gradient = new DataTexture(new Uint8Array([110, 190, 255]), 3, 1, RedFormat, UnsignedByteType);
    gradient.minFilter = gradient.magFilter = NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

export function createToonMaterial(color, { map, normalMap, normalScale = 0.6 } = {}) {
  const mat = new MeshToonMaterial({ color, gradientMap: getGradient(), map, normalMap });
  if (normalMap) mat.normalScale.set(normalScale, normalScale);
  return mat;
}
