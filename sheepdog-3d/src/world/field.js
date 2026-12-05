export const FIELD_WIDTH = 96;
export const FIELD_DEPTH = 62;
export const WALL_INSET = 1.5;
export const WALL_THICKNESS = 0.85;
export const FIELD_BOUNDS = Object.freeze({
  minX: -FIELD_WIDTH / 2, maxX: FIELD_WIDTH / 2,
  minZ: -FIELD_DEPTH / 2, maxZ: FIELD_DEPTH / 2
});

export function getFieldBounds(level) {
  const scale = level?.fieldScale ?? 1;
  if (scale === 1) return FIELD_BOUNDS;
  // Scale the playable span between the inside faces of the walls.
  const margin = WALL_INSET + WALL_THICKNESS / 2;
  const halfWidth = (FIELD_WIDTH / 2 - margin) * scale + margin;
  const halfDepth = (FIELD_DEPTH / 2 - margin) * scale + margin;
  return { minX: -halfWidth, maxX: halfWidth, minZ: -halfDepth, maxZ: halfDepth };
}
