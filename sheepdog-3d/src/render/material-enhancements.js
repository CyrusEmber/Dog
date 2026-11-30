import * as THREE from 'three';

export function createWoolNormalMap(size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(size, size);
  const data = imageData.data;
  
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      
      const u = x / size;
      const v = y / size;
      const n1 = Math.sin(u * 7 * Math.PI * 2) * Math.sin(v * 11 * Math.PI * 2);
      const n2 = Math.sin(u * 13 * Math.PI * 2 + n1) * Math.sin(v * 17 * Math.PI * 2);
      
      const dx = (Math.cos(u * 7 * Math.PI * 2) * 7 * Math.PI * 2 / size) * 0.6;
      const dy = (Math.cos(v * 11 * Math.PI * 2) * 11 * Math.PI * 2 / size) * 0.6;
      
      const nx = -dx * 0.3;
      const ny = -dy * 0.3;
      const nz = 1;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
      
      data[idx] = ((nx / len) * 0.5 + 0.5) * 255;
      data[idx + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      data[idx + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      data[idx + 3] = 255;
    }
  }
  
  ctx.putImageData(imageData, 0, 0);
  
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function addRimLightToMaterial(material) {
  const originalCompile = material.onBeforeCompile;
  
  material.onBeforeCompile = (shader) => {
    if (originalCompile) originalCompile(shader);
    
    if (!shader.uniforms.uRimPower) {
      shader.uniforms.uRimPower = { value: 3.0 };
      shader.uniforms.uRimIntensity = { value: 0.4 };
      
      const rimDeclaration = `
uniform float uRimPower;
uniform float uRimIntensity;`;
      
      const rimCode = `
      vec3 viewDirRim = normalize(vViewPosition);
      float rim = pow(1.0 - abs(dot(vNormal, -viewDirRim)), uRimPower);
      diffuseColor.rgb += vec3(1.0, 0.98, 0.95) * rim * uRimIntensity;`;
      
      if (!shader.fragmentShader.includes('uRimPower')) {
        shader.fragmentShader = rimDeclaration + shader.fragmentShader;
      }
      
      if (!shader.fragmentShader.includes('viewDirRim')) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>' + rimCode
        );
      }
    }
  };
  
  material.needsUpdate = true;
}

export function addSSSToMaterial(material) {
  const originalCompile = material.onBeforeCompile;
  
  material.onBeforeCompile = (shader) => {
    if (originalCompile) originalCompile(shader);
    
    if (!shader.uniforms.uSSSIntensity) {
      shader.uniforms.uSSSIntensity = { value: 0.25 };
      
      const sssDeclaration = `
uniform float uSSSIntensity;`;
      
      const sssCode = `
      float backLight = max(-dot(vWorldNormal, uSunDir), 0.0);
      diffuseColor.rgb += uSunColor * backLight * uSSSIntensity * 0.8;`;
      
      if (!shader.fragmentShader.includes('uSSSIntensity')) {
        shader.fragmentShader = sssDeclaration + shader.fragmentShader;
      }
      
      if (!shader.fragmentShader.includes('backLight')) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>' + sssCode
        );
      }
    }
  };
  
  material.needsUpdate = true;
}
