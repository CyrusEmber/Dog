import * as THREE from 'three';

const roofProfile = [[-7, 6.12], [-4.42, 9.35], [0, 10.65], [4.42, 9.35], [7, 6.12]];
const siding = [0xb85745, 0xbb5949, 0xb25343, 0xbe5c4b, 0xb65644];
const sideSiding = [0xa74b3b, 0xaa503e, 0xa24a39, 0xae5140, 0xa94d3c];
const trim = 0xe9d1ab;
const white = 0xffeace;
const recess = 0x664035;

export function createBarnGeometry() {
  const positions = [];
  const colors = [];
  const color = new THREE.Color();

  function triangle(a, b, c, tint) {
    positions.push(...a, ...b, ...c);
    color.setHex(tint, THREE.SRGBColorSpace);
    for (let i = 0; i < 3; i++) color.toArray(colors, colors.length);
  }

  function quad(a, b, c, d, tint) {
    triangle(a, b, c, tint);
    triangle(a, c, d, tint);
  }

  function add(geometry, tint) {
    const points = geometry.getAttribute('position');
    const index = geometry.getIndex();
    const count = index ? index.count : points.count;
    for (let i = 0; i < count; i += 3) {
      const corners = [i, i + 1, i + 2].map(offset => {
        const vertex = index ? index.getX(offset) : offset;
        return [points.getX(vertex), points.getY(vertex), points.getZ(vertex)];
      });
      triangle(...corners, tint);
    }
    geometry.dispose();
  }

  function box(center, dimensions, tint) {
    add(new THREE.BoxGeometry(...dimensions).translate(...center), tint);
  }

  function roof(profile, depth, thickness, fascia, shades, centerZ = 0) {
    for (let i = 0; i < profile.length - 1; i++) {
      const [x1, y1] = profile[i];
      const [x2, y2] = profile[i + 1];
      const a = [x1, y1, centerZ + depth];
      const b = [x2, y2, centerZ + depth];
      const c = [x2, y2, centerZ - depth];
      const d = [x1, y1, centerZ - depth];
      const lower = ([x, y, z]) => [x, y - thickness, z];
      quad(a, b, c, d, shades[i]);
      quad(lower(d), lower(c), lower(b), lower(a), 0x373c43);
      quad(lower(a), lower(b), b, a, fascia);
      quad(lower(c), lower(d), d, c, fascia);
      if (i === 0) quad(lower(d), lower(a), a, d, fascia);
      if (i === profile.length - 2) quad(lower(b), lower(c), c, b, fascia);
    }
  }

  const halfWidth = 6.15;
  const halfDepth = 8.25;
  const roofThickness = 0.29;
  const wallBottom = 0.16;
  function wallTop(x) {
    const distance = Math.abs(x);
    if (distance <= 4.42) return 10.65 - (10.65 - 9.35) * distance / 4.42 - roofThickness;
    return 9.35 - (9.35 - 6.12) * (distance - 4.42) / (7 - 4.42) - roofThickness;
  }

  box([0, -0.29, 0], [12.55, 1.12, 16.74], 0x817569);

  const plankEdges = [-halfWidth, -4.42, 0, 4.42, halfWidth];
  let plank = 0;
  for (let section = 0; section < plankEdges.length - 1; section++) {
    const from = plankEdges[section];
    const to = plankEdges[section + 1];
    const count = Math.ceil((to - from) / 0.82);
    for (let i = 0; i < count; i++, plank++) {
      const left = THREE.MathUtils.lerp(from, to, i / count);
      const right = THREE.MathUtils.lerp(from, to, (i + 1) / count);
      const a = [left, wallBottom, halfDepth];
      const b = [right, wallBottom, halfDepth];
      const c = [right, wallTop(right), halfDepth];
      const d = [left, wallTop(left), halfDepth];
      const back = ([x, y]) => [x, y, -halfDepth];
      quad(a, b, c, d, siding[plank % siding.length]);
      quad(back(b), back(a), back(d), back(c), sideSiding[(plank + 2) % sideSiding.length]);
    }
  }

  const eave = wallTop(halfWidth);
  for (let i = 0; i < 19; i++) {
    const near = THREE.MathUtils.lerp(-halfDepth, halfDepth, i / 19);
    const far = THREE.MathUtils.lerp(-halfDepth, halfDepth, (i + 1) / 19);
    quad([halfWidth, wallBottom, far], [halfWidth, wallBottom, near],
      [halfWidth, eave, near], [halfWidth, eave, far], sideSiding[i % sideSiding.length]);
    quad([-halfWidth, wallBottom, near], [-halfWidth, wallBottom, far],
      [-halfWidth, eave, far], [-halfWidth, eave, near], sideSiding[(i + 2) % sideSiding.length]);
  }

  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      box([x * 6.02, (wallBottom + eave) / 2, z * 8.13], [0.46, eave - wallBottom, 0.46], trim);
    }
  }
  roof(roofProfile, 9, roofThickness, trim, [0x4d5861, 0x5a6671, 0x56626d, 0x48535d]);

  // The doorway frame and the single paint-colored crossing read at the field's scale.
  box([0, 2.76, 8.35], [6.00, 5.00, 0.36], trim);
  const doorColors = [0x853d33, 0x904134, 0x8c3d32, 0x943f34];
  for (let i = 0; i < 8; i++) {
    const left = -2.62 + i * 0.655;
    const right = -2.62 + (i + 1) * 0.655;
    quad([left, 0.57, 8.57], [right, 0.57, 8.57],
      [right, 4.95, 8.57], [left, 4.95, 8.57], doorColors[i % doorColors.length]);
  }
  const w = 2.57;
  const h = 2.16;
  const dx = 0.48;
  const dy = 0.40;
  const crossing = [
    [-w, h], [-w, h - dy], [-dx, 0], [-w, -h + dy], [-w, -h], [-w + dx, -h],
    [0, -dy], [w - dx, -h], [w, -h], [w, -h + dy], [dx, 0], [w, h - dy],
    [w, h], [w - dx, h], [0, dy], [-w + dx, h]
  ];
  const brace = new THREE.Shape(crossing.map(([x, y]) => new THREE.Vector2(x, y)));
  brace.closePath();
  add(new THREE.ExtrudeGeometry(brace, { depth: 0.12, bevelEnabled: false }).translate(0, 2.76, 8.56), white);

  box([0, 7.43, 8.34], [2.52, 1.96, 0.30], trim);
  box([0, 7.43, 8.54], [1.92, 1.36, 0.14], recess);
  box([0, 7.43, 8.62], [0.23, 1.36, 0.10], trim);

  box([0, 2.16, -8.34], [2.70, 3.78, 0.27], trim);
  box([0, 2.15, -8.51], [2.10, 3.15, 0.15], 0x894136);
  box([0, 7.09, -8.35], [2.14, 1.45, 0.25], trim);
  box([0, 7.09, -8.50], [1.59, 0.94, 0.13], recess);

  for (const side of [-1, 1]) {
    for (const z of [-3.1, 3.2]) {
      box([side * 6.23, 3.80, z], [0.30, 1.55, 2.0], trim);
      box([side * 6.42, 3.82, z], [0.13, 1.02, 1.45], recess);
    }
  }

  box([0, 10.54, -0.6], [1.82, 1.68, 2.0], 0xb25947);
  triangle([-0.91, 11.38, 0.4], [0.91, 11.38, 0.4], [0, 11.95, 0.4], 0xb25947);
  triangle([0.91, 11.38, -1.6], [-0.91, 11.38, -1.6], [0, 11.95, -1.6], 0xa64d3f);
  for (const side of [-1, 1]) {
    box([0, 10.97, -0.6 + side * 1.04], [1.29, 0.80, 0.19], trim);
    box([0, 10.97, -0.6 + side * 1.17], [0.89, 0.47, 0.12], recess);
    box([side * 0.98, 10.97, -0.6], [0.17, 0.80, 1.33], trim);
    box([side * 1.10, 10.97, -0.6], [0.12, 0.47, 0.93], recess);
  }
  roof([[-1.25, 11.34], [0, 12.16], [1.25, 11.34]], 1.30, 0.21, trim, [0x53606b, 0x48545f], -0.6);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
