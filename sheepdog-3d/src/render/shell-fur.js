import * as THREE from 'three';

const shellGeometries = new WeakMap();
const densityTextures = new Map();

function getShellGeometry(geometry, offset) {
  if (!shellGeometries.has(geometry)) shellGeometries.set(geometry, new Map());
  const shells = shellGeometries.get(geometry);
  if (shells.has(offset)) return shells.get(offset);

  const shell = geometry.clone();
  const { position, normal } = shell.attributes;
  for (let i = 0; i < position.count; i++) {
    position.setXYZ(
      i,
      position.getX(i) + normal.getX(i) * offset,
      position.getY(i) + normal.getY(i) * offset,
      position.getZ(i) + normal.getZ(i) * offset
    );
  }
  shells.set(offset, shell);
  return shell;
}

/**
 * Shell 毛发渲染：多层透明网格，沿法线外移，纹理截断模拟毛发体积
 */
export function createShellFur(geometry, material, options = {}) {
  const {
    layers = 8,              // 毛发层数（8-12 层）
    furLength = 0.12,        // 毛发总长度
    density = 0.8,           // 毛发密度（0-1）
    taper = 0.6,             // 渐缩系数（尖端更稀疏）
    color = 0xffffff,
    alpha = 0.3              // 单层透明度
  } = options;
  
  const group = new THREE.Group();
  if (!densityTextures.has(density)) densityTextures.set(density, createFurTexture(256, density));
  const furTexture = densityTextures.get(density);
  
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);  // 0 到 1
    const shellGeo = getShellGeometry(geometry, furLength * t);
    
    // 创建 shell 材质
    const shellMat = new THREE.MeshStandardMaterial({
      color: material.color || color,
      roughness: 0.9,
      metalness: 0,
      transparent: true,
      opacity: alpha * (1 - t * taper),  // 外层更透明
      alphaMap: furTexture,
      alphaTest: t * taper,              // 外层截断更多
      side: THREE.DoubleSide,
      depthWrite: i === 0                // 只有基础层写深度
    });
    
    const shellMesh = new THREE.Mesh(shellGeo, shellMat);
    shellMesh.castShadow = i === 0;      // 只有基础层投影
    shellMesh.receiveShadow = i === 0;
    
    group.add(shellMesh);
    group.userData.shellLayers = group.userData.shellLayers || [];
    group.userData.shellLayers.push({ mesh: shellMesh, t });
  }
  
  group.userData.isFur = true;
  return group;
}

/**
 * 生成毛发纹理（噪声密度图）
 */
function createFurTexture(size, density) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(size, size);
  const data = imageData.data;
  
  // 程序化噪声生成毛发密度
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      
      // 多频噪声叠加
      const u = x / size;
      const v = y / size;
      const n1 = Math.sin(u * 23 * Math.PI) * Math.sin(v * 17 * Math.PI);
      const n2 = Math.sin(u * 47 * Math.PI + n1) * Math.sin(v * 31 * Math.PI);
      const noise = (n1 * 0.5 + n2 * 0.5 + 1) * 0.5;
      
      // 密度阈值
      const hair = noise > (1 - density) ? 255 : 0;
      
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = hair;
    }
  }
  
  ctx.putImageData(imageData, 0, 0);
  
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * 为羊毛几何应用 Shell 毛发
 */
export function applySheepFur(woolGeometry, woolMaterial, quality = 'medium') {
  const layerCount = {
    low: 6,
    medium: 8,
    high: 12
  }[quality] || 8;
  
  return createShellFur(woolGeometry, woolMaterial, {
    layers: layerCount,
    furLength: 0.08,       // 羊毛长度
    density: 0.75,
    taper: 0.5,
    alpha: 0.25
  });
}
