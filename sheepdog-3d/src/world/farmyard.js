import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { colorGeometry } from './enclosure-visuals.js';
import { placeGeometry } from './prop-layout.js';

const timber = new THREE.BoxGeometry();
const bale = new THREE.CylinderGeometry(1, 1, 1, 12);

// The yard is beyond the closed north gate. Batch the small silhouettes
// together and leave a lane from the gate to the two front doors.
export function createFarmyardGeometry(barn, house, gateX, north) {
  const parts = [];
  const ground = barn.position.y;
  function block(x, y, z, w, h, d, tint, yaw = 0, pitch = 0) {
    const piece = placeGeometry(timber, [x, ground + y, z], [w, h, d], [pitch, yaw, 0]);
    parts.push(colorGeometry(piece, tint));
  }
  function fence(x, z, endX, endZ, tint) {
    const width = Math.hypot(endX - x, endZ - z);
    const spans = Math.ceil(width / 2.7);
    const yaw = Math.atan2(z - endZ, endX - x);
    for (let i = 0; i <= spans; i++) {
      block(x + (endX - x) * i / spans, .74, z + (endZ - z) * i / spans, .22, 1.55, .22, tint, yaw);
    }
    for (const y of [.54, 1.18]) block((x + endX) / 2, y, (z + endZ) / 2, width, .21, .14, tint, yaw);
  }
  const laneZ = north - 10;
  const porch = house.localToWorld(new THREE.Vector3(2.85, 0, 5.3));
  const garden = 0xe2c495;
  fence(gateX + 3, laneZ, porch.x - 1.4, laneZ - 1.2, garden);
  fence(porch.x + 1.4, laneZ - 1.2, house.position.x + 10, laneZ - 1.9, garden);
  fence(house.position.x + 10, laneZ - 1.9, house.position.x + 10, house.position.z, garden);
  const shedX = barn.position.x - 10;
  const shedZ = barn.position.z + 11;
  fence(shedX - 8, laneZ - 2, gateX - 3, laneZ, 0x92653f);
  // Open-front hay store. Let the sloped roof and stacked rolls read at
  // playing distance without loading the full interactive bale geometry.
  for (const dx of [-3.9, 3.9]) {
    for (const dz of [-2.3, 2.3]) {
      block(shedX + dx, 2.1 + dz * .09, shedZ + dz, .36, 4.3 + dz * .18, .36, 0x835334);
    }
  }
  block(shedX, 1.9, shedZ - 2.3, 8, 3.8, .2, 0x71482f);
  block(shedX, 4.32, shedZ, 9.2, .32, 5.9, 0x586069, 0, -.18);
  block(shedX, 4.35, shedZ + 2.35, 8.8, .42, .25, 0xb07c50);
  for (const [dx, h] of [[-2.32, 1.13], [0, 1.13], [2.32, 1.13], [-1.16, 3.08], [1.16, 3.08]]) {
    for (const [radius, depth, color] of [[1.14, 2.9, 0xd9a344], [.9, 2.93, 0xf5c569], [.41, 2.96, 0xc38a36]]) {
      parts.push(colorGeometry(placeGeometry(bale, [shedX + dx, ground + h, shedZ + .35],
        [radius, depth, radius], [Math.PI / 2, 0, 0]), color));
    }
  }
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}
