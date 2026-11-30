import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType
} from '../vendor/three-r180.js';
import { clamp, lerp, smoothstep } from '../core/math.js';

function hash(x, y, s) {
  let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

// 可平铺值噪声：per 为晶格周期（整数）
function vnoise(x, y, s, per) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const w = (i) => ((i % per) + per) % per;
  const x0 = w(xi), x1 = w(xi + 1), y0 = w(yi), y1 = w(yi + 1);
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(u, v, freq, oct, seed) {
  let sum = 0, amp = 0.5, tot = 0, f = freq;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(u * f, v * f, seed + i * 17, f);
    tot += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / tot;
}

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// 每套返回 [r, g, b, 高度]，均为 0..1（sRGB）
const SETS = {
  grass: {
    bump: 3,
    shade(u, v) {
      const big = fbm(u, v, 4, 4, 1), mid = fbm(u, v, 24, 3, 2), fine = fbm(u, v, 128, 2, 3);
      let c = mix3([0.27, 0.58, 0.18], [0.52, 0.8, 0.28], smoothstep(0.3, 0.7, big));
      c = mix3(c, [0.15, 0.4, 0.12], smoothstep(0.55, 0.3, fine) * 0.55);
      c = mix3(c, [0.7, 0.88, 0.4], smoothstep(0.62, 0.8, fine) * 0.5);
      const clover = smoothstep(0.78, 0.84, mid) * smoothstep(0.4, 0.6, fbm(u, v, 8, 2, 4));
      c = mix3(c, [0.2, 0.52, 0.2], clover * 0.6);
      return [c[0], c[1], c[2], mid * 0.4 + fine * 0.6];
    }
  },
  dirt: {
    bump: 4,
    shade(u, v) {
      const big = fbm(u, v, 3, 4, 11), mid = fbm(u, v, 20, 3, 12), fine = fbm(u, v, 120, 2, 13);
      let c = mix3([0.42, 0.3, 0.19], [0.58, 0.43, 0.27], big);
      c = mix3(c, [0.3, 0.2, 0.13], smoothstep(0.6, 0.8, mid) * 0.6);
      c = mix3(c, [0.68, 0.58, 0.45], smoothstep(0.72, 0.85, fine) * 0.5);
      return [c[0], c[1], c[2], mid * 0.5 + fine * 0.5];
    }
  },
  rock: {
    bump: 6,
    shade(u, v) {
      const big = fbm(u, v, 3, 4, 21), mid = fbm(u, v, 14, 4, 22), fine = fbm(u, v, 96, 2, 23);
      const ridge = 1 - Math.abs(2 * fbm(u, v, 5, 3, 24) - 1);
      let c = mix3([0.44, 0.44, 0.46], [0.66, 0.65, 0.62], big);
      c = mix3(c, [0.28, 0.28, 0.3], smoothstep(0.86, 0.96, ridge) * 0.8);
      c = mix3(c, [0.5, 0.56, 0.4], smoothstep(0.62, 0.82, mid) * 0.35);
      const lum = 0.9 + (fine - 0.5) * 0.25;
      return [c[0] * lum, c[1] * lum, c[2] * lum, mid * 0.5 + fine * 0.3 - smoothstep(0.86, 0.96, ridge) * 0.3];
    }
  },
  wood: {
    bump: 3,
    shade(u, v) {
      const wob = fbm(u, v, 2, 3, 31);
      const ring = (u * 14 + (wob - 0.5) * 2.4) % 1;
      const late = smoothstep(0.45, 0.9, ring) * (1 - smoothstep(0.9, 1, ring));
      const fib = fbm(u, v, 96, 2, 32);
      let c = mix3([0.7, 0.5, 0.3], [0.5, 0.33, 0.19], late * 0.8);
      const lum = 0.88 + (fib - 0.5) * 0.3;
      return [c[0] * lum, c[1] * lum, c[2] * lum, 0.5 + late * 0.2 + (fib - 0.5) * 0.3];
    }
  }
};

function makeTexture(data, size, srgb, aniso) {
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function bake(name, size, aniso) {
  const { shade, bump } = SETS[name];
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const [r, g, b, h] = shade((x + 0.5) / size, (y + 0.5) / size);
      albedo[i * 4]     = Math.round(clamp(r, 0, 1) * 255);
      albedo[i * 4 + 1] = Math.round(clamp(g, 0, 1) * 255);
      albedo[i * 4 + 2] = Math.round(clamp(b, 0, 1) * 255);
      albedo[i * 4 + 3] = 255;
      height[i] = h;
    }
  }

  const normal = new Uint8Array(size * size * 4);
  const wrap = (i) => (i + size) % size;
  const k = bump * size / 64;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (height[y * size + wrap(x + 1)] - height[y * size + wrap(x - 1)]) * k;
      const dy = (height[wrap(y + 1) * size + x] - height[wrap(y - 1) * size + x]) * k;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      normal[i]     = Math.round((-dx / len * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round((-dy / len * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round((1 / len * 0.5 + 0.5) * 255);
      normal[i + 3] = 255;
    }
  }

  return {
    name,
    albedo: makeTexture(albedo, size, true, aniso),
    normal: makeTexture(normal, size, false, aniso)
  };
}

const cache = new Map();

export function getTextureSet(name, size = 512, aniso = 4) {
  const key = name + '|' + size;
  if (!cache.has(key)) cache.set(key, bake(name, size, aniso));
  return cache.get(key);
}
