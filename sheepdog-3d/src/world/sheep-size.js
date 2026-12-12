// Linear sizes are in metres at model scale 1. The head and fleece can overlap
// slightly, so passage and spacing use the same torso as the contact solver.
export const GATE_POST_WIDTH = 0.31;
export const BODY_WIDTH_VARIATION = 0.06;
export const DEFAULT_VARIATION = 0.08;

export function sheepSize({ sheepScale = 1, sizeVariation = DEFAULT_VARIATION } = {}) {
  return { sheepScale, sizeVariation };
}

export function sampleSheepScale(rng, level) {
  const { sheepScale, sizeVariation } = sheepSize(level);
  // Even a uniform flock consumes one draw to keep its behaviour streams intact.
  return sheepScale * rng.range(1 - sizeVariation, 1 + sizeVariation);
}

export function sheepContactBody(scale, bodyWidth = 1) {
  const length = 0.72 * 1.135 * scale;
  return { side: 0.59 * 1.04 * bodyWidth * scale, front: length, back: length };
}

function maxScale(level) {
  const { sheepScale, sizeVariation } = sheepSize(level);
  return sheepScale * (1 + sizeVariation);
}

// The original wall inset for a sheep was 1 m including its turning allowance.
export function sheepSpawnRadius(level) {
  return maxScale(level) / (1 + DEFAULT_VARIATION);
}

export function minimumGateWidth(level) {
  const body = sheepContactBody(maxScale(level), 1 + BODY_WIDTH_VARIATION);
  return Math.ceil((GATE_POST_WIDTH + 2 * body.side + 0.08) * 10) / 10;
}

export function recommendedGateWidth(level) {
  const body = sheepContactBody(maxScale(level), 1 + BODY_WIDTH_VARIATION);
  return Math.ceil((GATE_POST_WIDTH + 4 * body.side + 0.4) * 10) / 10;
}
