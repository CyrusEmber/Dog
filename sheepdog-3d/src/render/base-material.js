import * as THREE from 'three';

const weatherChunk = `
uniform float uWetness;
uniform float uSnowCover;
uniform float uFrostLevel;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunIntensity;
uniform float uWetSpec;
uniform float uWetDark;
uniform float uSnowAccum;

// ===== 雨天湿润 =====
vec3 applyWetness(vec3 color, vec3 normal, vec3 viewDir, vec3 sunDir, 
                  float wetness, float roughness, float wetSpec, float wetDark) {
  vec3 R = reflect(-viewDir, normal);
  float spec = pow(max(dot(R, sunDir), 0.0), 16.0 + roughness * 32.0);
  color += vec3(1.0, 0.95, 0.82) * spec * wetness * wetSpec;
  color *= 1.0 - wetness * wetDark * (0.8 + 0.2 * roughness);
  return color;
}

// ===== 雪覆盖 =====
vec3 applySnow(vec3 color, vec3 worldNormal, vec3 normal, vec3 viewDir, 
               float snowCover, float frostLevel, float accumFactor, inout float roughness) {
  float upness = max(worldNormal.y, 0.0);
  float snowMask = pow(upness, 2.0) * snowCover * accumFactor;
  float frost = pow(1.0 - abs(dot(normal, viewDir)), 3.0) * frostLevel * 0.5;
  vec3 snowColor = vec3(0.95, 0.96, 0.98);
  color = mix(color, snowColor, snowMask + frost);
  roughness = mix(roughness, 0.3, snowMask);
  return color;
}
`;

const presets = {
  grass:  { wetDarkening: 0.25, wetSpecular: 0.4, snowAccumulation: 0.7 },
  fabric: { wetDarkening: 0.3,  wetSpecular: 0.15, snowAccumulation: 0.6 },
  wood:   { wetDarkening: 0.4,  wetSpecular: 0.2, snowAccumulation: 0.5 },
  stone:  { wetDarkening: 0.35, wetSpecular: 0.5, snowAccumulation: 0.3 },
  dirt:   { wetDarkening: 0.5,  wetSpecular: 0.3, snowAccumulation: 0.8 },
  metal:  { wetDarkening: 0.1,  wetSpecular: 0.8, snowAccumulation: 0.2 }
};

export function createWeatherMaterial(baseType, options = {}) {
  const params = { ...presets[baseType], ...options };
  
  const weatherUniforms = {
    uWetness:      { value: 0 },
    uSnowCover:    { value: 0 },
    uFrostLevel:   { value: 0 },
    uTimeOfDay:    { value: 0.5 },
    uAmbient:      { value: 0.6 },
    uSunDir:       { value: new THREE.Vector3(0.5, 0.95, 0.35).normalize() },
    uSunColor:     { value: new THREE.Color(1, 0.95, 0.82) },
    uSunIntensity: { value: 1.0 },
    uWetSpec:      { value: params.wetSpecular },
    uWetDark:      { value: params.wetDarkening },
    uSnowAccum:    { value: params.snowAccumulation }
  };

  const material = new THREE.MeshStandardMaterial({
    color: options.baseColor || 0xffffff,
    roughness: options.roughness !== undefined ? options.roughness : 0.85,
    metalness: options.metalness !== undefined ? options.metalness : 0,
    map: options.map ?? null,
    normalMap: options.normalMap ?? null
  });

  if (options.normalMap && options.normalScale) {
    material.normalScale.set(options.normalScale, options.normalScale);
  }

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, weatherUniforms);
    
    shader.fragmentShader = weatherChunk + shader.fragmentShader;
    
    // 添加 varying 传递世界法线
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vWorldNormal;`
    );
    
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      vWorldNormal = normalize((modelMatrix * vec4(normal, 0.0)).xyz);`
    );
    
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vWorldNormal;`
    );
    
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      vec3 viewDir = normalize(vViewPosition);
      float rough = roughness;
      diffuseColor.rgb = applyWetness(diffuseColor.rgb, vNormal, -viewDir, uSunDir, 
                                       uWetness, rough, uWetSpec, uWetDark);
      diffuseColor.rgb = applySnow(diffuseColor.rgb, vWorldNormal, vNormal, -viewDir,
                                    uSnowCover, uFrostLevel, uSnowAccum, rough);`
    );
  };

  material.userData.weatherUniforms = weatherUniforms;
  material.userData.isWeatherMaterial = true;

  return material;
}
