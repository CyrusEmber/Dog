import * as THREE from 'three';
import { lerp } from '../core/math.js';

const DAWN_COLOR = new THREE.Color(0xff7a3d);
const NOON_COLOR = new THREE.Color(0xfff5e6);
const DUSK_COLOR = new THREE.Color(0xff6b2b);

export function createTimeSystem(context) {
  const { scene } = context;
  
  let timeOfDay = 0.5;
  let preset = null;
  
  // 启动时查找一次太阳光源
  let sunLight = null;
  scene.traverse((obj) => {
    if (obj.isDirectionalLight && !sunLight) {
      sunLight = obj;
    }
  });
  
  function updateSun(time) {
    if (!sunLight) return;
    
    const angle = (time - 0.5) * Math.PI;
    sunLight.position.set(
      Math.cos(angle) * 50,
      Math.sin(angle) * 30 + 20,
      17.5
    );
    sunLight.target.position.set(0, 0, 0);
    
    if (time < 0.3) {
      const t = Math.max(0, (time - 0.2) / 0.1);
      sunLight.color.lerpColors(DAWN_COLOR, NOON_COLOR, t);
    } else if (time > 0.7) {
      const t = (time - 0.7) / 0.1;
      sunLight.color.lerpColors(NOON_COLOR, DUSK_COLOR, Math.min(1, t));
    } else {
      sunLight.color.copy(NOON_COLOR);
    }
    
    sunLight.intensity = 0.4 + 0.6 * Math.sin(time * Math.PI);
  }
  
  function getSkyColors(time) {
    if (time < 0.3) {
      const t = Math.max(0, (time - 0.2) / 0.1);
      return {
        zenith: lerp(0x5a7fa8, 0x5dabde, t),
        horizon: lerp(0xffb88c, 0xf2d7ba, t),
        horizonAway: lerp(0x8fa3bf, 0xa8c5e0, t)
      };
    } else if (time > 0.7) {
      const t = (time - 0.7) / 0.1;
      return {
        zenith: lerp(0x5dabde, 0x3a5f8f, Math.min(1, t)),
        horizon: lerp(0xf2d7ba, 0xff8c5a, Math.min(1, t)),
        horizonAway: lerp(0xa8c5e0, 0x6a8aaa, Math.min(1, t))
      };
    }
    return { zenith: 0x5dabde, horizon: 0xf2d7ba, horizonAway: 0xa8c5e0 };
  }
  
  function getHemiColors(time) {
    const ambient = 0.3 + 0.3 * Math.sin(time * Math.PI);
    return {
      sky: new THREE.Color(0x8db3d9).multiplyScalar(ambient + 0.3),
      ground: new THREE.Color(0x4a6b3a).multiplyScalar(ambient + 0.2)
    };
  }
  
  updateSun(timeOfDay);
  
  return {
    get time() { return timeOfDay; },
    get preset() { return preset; },

    setTime(t, name = null) {
      const nextTime = Math.max(0, Math.min(1, t));
      if (timeOfDay === nextTime && preset === name) return;
      timeOfDay = nextTime;
      preset = name;
      if (!preset) updateSun(timeOfDay);
    },
    
    getSkyColors: () => getSkyColors(timeOfDay),
    getHemiColors: () => getHemiColors(timeOfDay),
    
    getSunDirection() {
      if (!sunLight) return new THREE.Vector3(0.5, 0.95, 0.35).normalize();
      return new THREE.Vector3()
        .subVectors(sunLight.target.position, sunLight.position)
        .normalize();
    },
    
    update(dt) {
      // 自动推进可选（暂时静态）
    }
  };
}
