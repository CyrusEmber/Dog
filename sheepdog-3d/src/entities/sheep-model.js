import * as THREE from 'three';
import { createToonMaterial } from '../render/toon-material.js';

export function createSheepModel(variant) {
  const group = new THREE.Group();

  const wool  = createToonMaterial(variant.woolColor);
  const skin  = createToonMaterial(0x2d1f18);
  const black = createToonMaterial(0x181818);
  const white = createToonMaterial(0xffffff);
  const ink   = createToonMaterial(0x0d0d0d);

  function part(parent, geo, mat, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  // ── 羊毛基球（稍压扁、纵向拉长）──
  const body = part(group, new THREE.SphereGeometry(0.32, 14, 12), wool, 0, 0.46, 0);
  body.scale.set(1.0, 0.86, 1.12);

  // ── 多圈小毛簇覆盖整个球体，制造蓬松感 ──
  // 每圈参数：数量 / 高度 / 径向距离 / 毛簇半径 / 起始角偏移
  const rings = [
    { n: 1,  y: 0.80, r: 0.00, br: 0.145, off: 0.00 },   // 顶部
    { n: 5,  y: 0.69, r: 0.21, br: 0.130, off: 0.00 },   // 第 1 圈
    { n: 7,  y: 0.56, r: 0.31, br: 0.125, off: 0.45 },   // 第 2 圈
    { n: 8,  y: 0.44, r: 0.33, br: 0.118, off: 0.20 },   // 第 3 圈（腰）
    { n: 6,  y: 0.32, r: 0.26, br: 0.108, off: 0.55 },   // 第 4 圈（下腹）
  ];
  for (const { n, y, r, br, off } of rings) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + off;
      part(group, new THREE.SphereGeometry(br, 9, 8), wool,
        Math.sin(a) * r, y, Math.cos(a) * r);
    }
  }

  // ── 脸部：在羊毛正前方、略偏下 ──
  const head = new THREE.Group();
  group.add(head);
  head.position.set(0, 0.50, 0.52);

  // 脸球（深色皮肤）
  const faceMesh = new THREE.Mesh(new THREE.SphereGeometry(0.185, 12, 10), skin);
  faceMesh.scale.set(0.84, 0.88, 1.0);
  faceMesh.castShadow = true;
  head.add(faceMesh);

  // 眼白 + 瞳孔（大眼睛，Shaun 风格）
  for (const sx of [-1, 1]) {
    part(head, new THREE.SphereGeometry(0.072, 9, 9), white, sx * 0.090, 0.068,  0.158);
    part(head, new THREE.SphereGeometry(0.042, 8, 8), ink,   sx * 0.090, 0.068,  0.188);
    // 高光点
    part(head, new THREE.SphereGeometry(0.014, 6, 6), white, sx * 0.080, 0.085,  0.198);
  }

  // 鼻子（扁椭圆黑鼻）
  const nose = part(head, new THREE.SphereGeometry(0.055, 8, 7), ink, 0, -0.055, 0.175);
  nose.scale.set(1.2, 0.55, 0.9);

  // 鼻孔
  for (const sx of [-1, 1]) {
    part(head, new THREE.SphereGeometry(0.018, 5, 5), skin, sx * 0.028, -0.052, 0.195);
  }

  // ── 耳朵（扁平横拉，贴脸侧面）──
  for (const sx of [-1, 1]) {
    const ear = part(group, new THREE.SphereGeometry(0.115, 10, 8), skin,
      sx * 0.42, 0.62, 0.30);
    ear.scale.set(0.28, 1.0, 0.62);
    ear.rotation.z = sx * 0.52;
    ear.rotation.y = -sx * 0.25;
  }

  // ── 短粗黑腿 + 蹄子 ──
  for (const [lx, lz] of [[-0.16, 0.18], [0.16, 0.18], [-0.16, -0.17], [0.16, -0.17]]) {
    part(group, new THREE.CylinderGeometry(0.055, 0.058, 0.32, 7), black, lx, 0.16, lz);
    const hoof = part(group, new THREE.SphereGeometry(0.068, 8, 7), black, lx, 0.00, lz);
    hoof.scale.set(1.05, 0.52, 1.12);
  }

  // ── 尾巴小毛球 ──
  part(group, new THREE.SphereGeometry(0.100, 8, 7), wool, 0, 0.46, -0.44);

  group.scale.setScalar(variant.scale);
  return group;
}

export function generateVariant(rng) {
  return {
    scale:     rng.range(0.92, 1.08),
    woolColor: new THREE.Color().setHSL(0.08, 0.12, rng.range(0.82, 0.96))
  };
}
