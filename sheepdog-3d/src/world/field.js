export const FIELD_WIDTH = 96;
export const FIELD_DEPTH = 62;
export const FIELD_BOUNDS = Object.freeze({
  minX: -FIELD_WIDTH / 2, maxX: FIELD_WIDTH / 2,
  minZ: -FIELD_DEPTH / 2, maxZ: FIELD_DEPTH / 2
});

export function gatePosts({ pos: [x, , z], width, rotation }) {
  const angle = rotation * Math.PI / 180;
  return [-1, 1].map(side => [x + side * width / 2 * Math.cos(angle), z - side * width / 2 * Math.sin(angle)]);
}
