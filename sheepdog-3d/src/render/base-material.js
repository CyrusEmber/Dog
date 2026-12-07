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

// ===== 雪覆盖 =====
float snowAmount(vec3 worldNormal, float snowCover, float frostLevel, float accumFactor) {
  float upness = max(normalize(worldNormal).y, 0.0);
  return clamp(upness * upness * snowCover * accumFactor + frostLevel * (0.08 + 0.25 * upness), 0.0, 1.0);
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
      '#include <defaultnormal_vertex>',
      `#include <defaultnormal_vertex>
      vWorldNormal = inverseTransformDirection(transformedNormal, viewMatrix);`
    );
    
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      varying vec3 vWorldNormal;`
    );
    
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      ${options.customWetness ? '' : 'diffuseColor.rgb *= 1.0 - uWetness * uWetDark;'}
      ${options.customSnow ? '' : `float snowCoat = snowAmount(vWorldNormal, uSnowCover, uFrostLevel, uSnowAccum);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.76, 0.81), snowCoat);`}`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      ${options.customWetness ? '' : 'roughnessFactor = mix(roughnessFactor, min(roughnessFactor, 0.53), clamp(uWetness * uWetSpec, 0.0, 1.0));'}
      ${options.customSnow ? '' : 'roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.9), snowCoat);'}`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
        if (uWetness > 0.001 && uSnowCover < 0.45) {
          float waterFilm = ${options.customWetness ? 'wetFilm' : 'uWetness * uWetSpec * 3.0'};
          ${options.customSnow ? '' : 'waterFilm *= 1.0 - snowCoat;'}
          waterFilm *= 1.0 - smoothstep(0.05, 0.45, uSnowCover);
          float facing = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
          float fresnel = 0.024 + 0.976 * pow(1.0 - facing, 3.2);
          vec3 reflected = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
          // 水膜的模糊天空亮带随反射方向移动。
          float skyBand = smoothstep(-0.16, 0.18, reflected.y) * mix(1.0, 0.38, smoothstep(0.42, 0.95, reflected.y));
          vec3 skyReflection = radiance / (vec3(0.52) + radiance);
          float sheen = min(waterFilm * fresnel * skyBand, 0.44);
          reflectedLight.indirectSpecular += skyReflection * vec3(0.62, 0.88, 0.91) * sheen;
        }
      #endif`
    );
  };

  material.userData.weatherUniforms = weatherUniforms;
  material.userData.isWeatherMaterial = true;

  return material;
}
