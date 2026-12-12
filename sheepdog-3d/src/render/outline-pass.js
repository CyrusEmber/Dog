import * as THREE from 'three';

const outlineVert = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const outlineFrag = `
uniform sampler2D tDepth;
uniform sampler2D tScene;
uniform vec2 uTexelSize;
uniform float uDepthThreshold;
uniform float uNearEdgeWidth;
uniform float uFarEdgeWidth;
uniform vec3 uEdgeColor;
uniform float uEdgeOpacity;
uniform float uNear;
uniform float uFar;
varying vec2 vUv;

float getDepth(vec2 uv) {
  return texture2D(tDepth, uv).r;
}

float linearizeDepth(float d) {
  return (2.0 * uNear) / (uFar + uNear - d * (uFar - uNear));
}

void main() {
  vec2 texel = uTexelSize;
  
  // Sobel 深度边缘检测
  float d0 = getDepth(vUv);
  
  // 草叶和地表不用描边，在场景颜色的 alpha 通道中标为 0。
  float mask = texture2D(tScene, vUv).a;
  if (d0 > 0.9999 || mask < 0.5) {
    gl_FragColor = vec4(0.0);
    return;
  }
  
  float d1 = getDepth(vUv + vec2(-texel.x, -texel.y));
  float d2 = getDepth(vUv + vec2(0.0, -texel.y));
  float d3 = getDepth(vUv + vec2(texel.x, -texel.y));
  float d4 = getDepth(vUv + vec2(-texel.x, 0.0));
  float d6 = getDepth(vUv + vec2(texel.x, 0.0));
  float d7 = getDepth(vUv + vec2(-texel.x, texel.y));
  float d8 = getDepth(vUv + vec2(0.0, texel.y));
  float d9 = getDepth(vUv + vec2(texel.x, texel.y));
  
  // Sobel 算子
  float sobelX = -d1 - 2.0*d4 - d7 + d3 + 2.0*d6 + d9;
  float sobelY = -d1 - 2.0*d2 - d3 + d7 + 2.0*d8 + d9;
  float depthEdge = sqrt(sobelX * sobelX + sobelY * sobelY);
  
  // 深度相关线宽
  float z = linearizeDepth(d0);
  float edgeWidth = mix(uNearEdgeWidth, uFarEdgeWidth, smoothstep(0.0, 0.3, z));
  
  float edge = smoothstep(uDepthThreshold * 0.5, uDepthThreshold + edgeWidth * 0.01, depthEdge);
  
  bool sheep = abs(mask - 0.75) < 0.04;
  gl_FragColor = vec4(uEdgeColor, edge * (sheep ? 0.15 : uEdgeOpacity));
}
`;

export function createOutlinePass(renderer, depthTexture, sceneTexture) {
  const outlineMaterial = new THREE.ShaderMaterial({
    vertexShader: outlineVert,
    fragmentShader: outlineFrag,
    uniforms: {
      tDepth: { value: depthTexture },
      tScene: { value: sceneTexture },
      uTexelSize: { value: new THREE.Vector2(1 / window.innerWidth, 1 / window.innerHeight) },
      uDepthThreshold: { value: 0.015 },
      uNearEdgeWidth: { value: 1.5 },
      uFarEdgeWidth: { value: 0.8 },
      uEdgeColor: { value: new THREE.Color(0x1a1a1a) },
      uEdgeOpacity: { value: 0.7 },
      uNear: { value: 0.1 },
      uFar: { value: 1000.0 }
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NormalBlending
  });
  
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    outlineMaterial
  );
  const outlineScene = new THREE.Scene();
  outlineScene.add(quad);
  const outlineCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  
  function resize(width, height) {
    outlineMaterial.uniforms.uTexelSize.value.set(1 / width, 1 / height);
  }
  
  function render() {
    renderer.render(outlineScene, outlineCamera);
  }
  
  return {
    resize,
    render,
    get enabled() { return quad.visible; },
    set enabled(value) { quad.visible = value; },
    get depthThreshold() { return outlineMaterial.uniforms.uDepthThreshold.value; },
    set depthThreshold(value) { outlineMaterial.uniforms.uDepthThreshold.value = value; },
    setCamera(camera) {
      outlineMaterial.uniforms.uNear.value = camera.near;
      outlineMaterial.uniforms.uFar.value = camera.far;
    },
    dispose() {
      outlineMaterial.dispose();
      quad.geometry.dispose();
    }
  };
}
