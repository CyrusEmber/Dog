import {
  ACESFilmicToneMapping,
  Color,
  DepthTexture,
  DirectionalLight,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  NearestFilter,
  NoToneMapping,
  PCFShadowMap,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedIntType,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
} from 'three';
import { SUN_LIGHT } from '../core/saltline-config.js';
import { createNoiseTexture, Hy, Vy } from './sky.js';
import { Gy, installSoftShadows } from './shadows.js';
import { createPostprocessing } from './saltline-post.js';
import { createOutlinePass } from './outline-pass.js';

// 场地范围（米），用于太阳阴影视锥
const FIELD_MIN = new Vector3(-48, -1, -40);
const FIELD_MAX = new Vector3(48, 8, 40);
const CASTER_MIN = new Vector3(-48, -1, -70);
const CASTER_MAX = new Vector3(48, 24, 40);

export function createRenderer(context) {
  const { scene, camera, params } = context;

  const gl = new WebGLRenderer({
    antialias: false,
    powerPreference: 'high-performance',
    alpha: false,
    depth: true,
    stencil: false,
  });
  gl.outputColorSpace = SRGBColorSpace;
  gl.toneMapping = NoToneMapping;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = PCFShadowMap;
  gl.shadowMap.autoUpdate = false;
  gl.autoClear = false;
  gl.info.autoReset = false;
  gl.setClearColor(0, 1);
  document.body.appendChild(gl.domElement);

  // --- sky + environment ---
  const noise = createNoiseTexture();
  const sky = Hy(noise);
  scene.add(sky.mesh);
  try {
    const env = Vy(gl, sky);
    scene.environment = env.texture;
    scene.environmentIntensity = 1;
  } catch (err) {
    console.error('[render] environment capture failed:', err);
  }

  // --- sun + soft shadows ---
  // HemisphereLight补偿 toon 材质无法接收 IBL 的问题（MeshToonMaterial 忽略 scene.environment）
  const hemi = new HemisphereLight(0x88aadd, 0x4a7c35, 0.6);
  hemi.name = 'hemi';
  scene.add(hemi);

  const sun = new DirectionalLight(SUN_LIGHT.color, SUN_LIGHT.intensity);
  sun.name = 'sun';
  sun.castShadow = true;
  const frustum = Gy(sun, FIELD_MIN, FIELD_MAX, CASTER_MIN, CASTER_MAX);
  const shadowSize = () => Math.min(context.quality.shadow || 2048, gl.capabilities.maxTextureSize);
  sun.shadow.mapSize.set(shadowSize(), shadowSize());
  sun.shadow.bias = -12e-5;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 1;
  scene.add(sun, sun.target);

  let softShadows = false;
  try {
    softShadows = installSoftShadows(frustum, {
      taps: context.quality.name === 'low' ? 10 : 16,
      searchTaps: 8,
    });
  } catch (err) {
    console.warn('[render] soft shadows unavailable:', err);
  }

  // --- HDR target + post chain ---
  const depthTex = new DepthTexture(4, 4);
  depthTex.type = UnsignedIntType;
  depthTex.minFilter = depthTex.magFilter = NearestFilter;
  const hdr = new WebGLRenderTarget(4, 4, {
    type: HalfFloatType,
    format: RGBAFormat,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: depthTex,
    samples: context.quality.msaa | 0,
    generateMipmaps: false,
  });

  const fx = { damage: 0, lowHealth: 0, ads: 0, flash: 0, fade: 0, saturation: 1, focusDist: 0, shake: 0, wet: 0 };
  let advanced = params.post !== '0';
  let post = null;
  let outlinePass = null;
  
  if (advanced) {
    try {
      post = createPostprocessing(gl, context, { noiseTex: noise });
    } catch (err) {
      advanced = false;
      console.error('[render] post chain failed, using forward fallback:', err);
    }
  }
  
  // 轮廓线 pass（独立于 Saltline 管线）
  try {
    outlinePass = createOutlinePass(gl, depthTex);
    outlinePass.enabled = params.outline !== '0';
    outlinePass.setCamera(camera);
  } catch (err) {
    console.error('[render] outline pass failed:', err);
  }

  let time = 0;
  let lastStats = { calls: 0, tris: 0 };
  let lastTimeOfDay = -1;

  // 时间预设：方向 = 太阳位置方向（指向太阳）
  const TIME_PRESETS = {
    dawn:      { dir: new Vector3( 0.85, 0.12, 0.30).normalize(), sunR:1.00, sunG:0.55, sunB:0.22, zenR:0.18, zenG:0.22, zenB:0.52, horR:0.95, horG:0.65, horB:0.42, horAR:0.80, horAG:0.50, horAB:0.35, intensity:1.8,  bright:0.90 },
    morning:   { dir: new Vector3( 0.50, 0.60, 0.30).normalize(), sunR:1.00, sunG:0.90, sunB:0.72, zenR:0.15, zenG:0.35, zenB:0.78, horR:0.80, horG:0.90, horB:1.00, horAR:0.60, horAG:0.76, horAB:0.95, intensity:3.2,  bright:1.15 },
    noon:      { dir: new Vector3( 0.50, 0.95, 0.35).normalize(), sunR:1.00, sunG:0.95, sunB:0.82, zenR:0.12, zenG:0.32, zenB:0.75, horR:0.78, horG:0.88, horB:0.97, horAR:0.55, horAG:0.72, horAB:0.92, intensity:4.0,  bright:1.25 },
    afternoon: { dir: new Vector3(-0.40, 0.65, 0.35).normalize(), sunR:1.00, sunG:0.88, sunB:0.65, zenR:0.14, zenG:0.30, zenB:0.70, horR:0.85, horG:0.88, horB:0.95, horAR:0.62, horAG:0.74, horAB:0.90, intensity:3.0,  bright:1.10 },
    dusk:      { dir: new Vector3(-0.85, 0.10, 0.30).normalize(), sunR:1.00, sunG:0.42, sunB:0.18, zenR:0.10, zenG:0.14, zenB:0.38, horR:0.90, horG:0.48, horB:0.28, horAR:0.70, horAG:0.35, horAB:0.22, intensity:1.5,  bright:0.80 },
    night:     { dir: new Vector3(-0.20, 0.40, -0.30).normalize(), sunR:0.40, sunG:0.50, sunB:0.80, zenR:0.02, zenG:0.04, zenB:0.12, horR:0.06, horG:0.08, horB:0.18, horAR:0.04, horAG:0.06, horAB:0.15, intensity:0.3,  bright:0.40 },
  };

  function renderForward() {
    gl.toneMapping = ACESFilmicToneMapping;
    gl.toneMappingExposure = 0.6;
    gl.setRenderTarget(null);
    gl.clear();
    gl.shadowMap.needsUpdate = true;
    gl.render(scene, camera);
  }

  function renderAdvanced(dt) {
    gl.toneMapping = NoToneMapping;
    gl.toneMappingExposure = 1;
    gl.setRenderTarget(hdr);
    gl.clear(true, true, false);
    gl.shadowMap.needsUpdate = true;
    gl.render(scene, camera);
    post.run({ hdr, camera, sun, dt, post: fx, exposure: 1, time, fast: false, thunder: 0 });
    
    if (outlinePass && outlinePass.enabled) {
      outlinePass.render();
    }
    
    gl.setRenderTarget(null);
  }

  const api = {
    gl,
    sun,
    sky: sky.mesh,
    post: fx,
    get advanced() { return advanced; },
    get softShadows() { return softShadows; },
    get outline() { return outlinePass; },

    resize() {
      const w = Math.max(2, window.innerWidth);
      const h = Math.max(2, window.innerHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const scale = context.quality.scale || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (advanced) {
        gl.setPixelRatio(dpr);
        gl.setSize(w, h);
        const rw = Math.max(16, Math.round(w * dpr * scale));
        const rh = Math.max(16, Math.round(h * dpr * scale));
        hdr.setSize(rw, rh);
        if (depthTex.image.width !== rw || depthTex.image.height !== rh) {
          depthTex.image.width = rw;
          depthTex.image.height = rh;
          depthTex.needsUpdate = true;
        }
        post.resize(rw, rh);
      } else {
        gl.setPixelRatio(dpr * scale);
        gl.setSize(w, h);
      }
      if (outlinePass) {
        outlinePass.resize(Math.round(w * dpr), Math.round(h * dpr));
      }
    },

    setPostEnabled(on) {
      if (!post) return;
      advanced = !!on;
      api.resize();
    },

    setTimeOfDay(preset) {
      const p = TIME_PRESETS[preset];
      if (!p) return;
      sun.color.setRGB(p.sunR, p.sunG, p.sunB);
      sun.intensity = p.intensity;
      sun.position.copy(p.dir).multiplyScalar(80);
      sun.target.position.set(0, 0, 0);
      sun.target.updateMatrixWorld();
      sun.shadow.needsUpdate = true;
      // 半球光：天空色 = 天顶，地面色 = 偏绿草地，强度随时段亮度缩放
      hemi.color.setRGB(p.zenR, p.zenG, p.zenB);
      hemi.groundColor.setRGB(0.18 * p.bright, 0.28 * p.bright, 0.12 * p.bright);
      hemi.intensity = 0.6 * p.bright;
      const u = sky.material.uniforms;
      u.uSunDir.value.copy(p.dir);
      u.uSunCol.value.setRGB(p.sunR, p.sunG, p.sunB);
      u.uZen.value.setRGB(p.zenR, p.zenG, p.zenB);
      u.uHor.value.setRGB(p.horR, p.horG, p.horB);
      u.uHorAway.value.setRGB(p.horAR, p.horAG, p.horAB);
      if (context.grass) {
        context.grass.setBrightness(p.bright);
        context.grass.setLighting({
          sunDir: p.dir,
          sunColor: sun.color,
          sunIntensity: p.intensity * 0.25,
          hemiSky: hemi.color,
          hemiGround: hemi.groundColor,
        });
      }
    },

    setQuality(q) {
      context.quality = q;
      const size = shadowSize();
      if (sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
      const samples = q.msaa | 0;
      if (hdr.samples !== samples) {
        hdr.samples = samples;
        hdr.dispose();
        hdr.setSize(hdr.width, hdr.height);
      }
      if (post) post.applyQuality();
      api.resize();
    },

    frame(dt) {
      gl.info.reset();
      time += dt;
      sky.material.uniforms.uTime.value = time;
      
      if (context.timeOfDay) {
        const currentTime = context.timeOfDay.time;
        if (currentTime !== lastTimeOfDay) {
          lastTimeOfDay = currentTime;
          const sunDir = context.timeOfDay.getSunDirection();
          const skyColors = context.timeOfDay.getSkyColors();
          const hemiColors = context.timeOfDay.getHemiColors();
          
          const u = sky.material.uniforms;
          u.uSunDir.value.copy(sunDir);
          u.uZen.value.setHex(skyColors.zenith);
          u.uHor.value.setHex(skyColors.horizon);
          u.uHorAway.value.setHex(skyColors.horizonAway);
          
          hemi.color.copy(hemiColors.sky);
          hemi.groundColor.copy(hemiColors.ground);
          
          if (context.grass && context.grass.setLighting) {
            context.grass.setLighting({
              sunDir,
              sunColor: sun.color,
              sunIntensity: sun.intensity,
              hemiSky: hemiColors.sky,
              hemiGround: hemiColors.ground
            });
          }
        }
      }
      
      camera.updateMatrixWorld(true);
      if (advanced) {
        try {
          renderAdvanced(dt);
        } catch (err) {
          advanced = false;
          gl.setRenderTarget(null);
          console.error('[render] advanced pipeline disabled, forward fallback:', err);
          api.resize();
        }
      }
      if (!advanced) renderForward();
      lastStats = { calls: gl.info.render.calls, tris: gl.info.render.triangles };
    },

    stats() {
      return { ...lastStats, geos: gl.info.memory.geometries, tex: gl.info.memory.textures, advanced, softShadows };
    },
  };

  api.resize();

  return api;
}
