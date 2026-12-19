// Linear sizes are in metres at model scale 1. The head and fleece can overlap
// slightly, so passage and spacing use the same torso as the contact solver.
export const GATE_POST_WIDTH = 0.31;
export const BODY_WIDTH_VARIATION = 0.06;
export const DEFAULT_VARIATION = 0.08;
export const SHEEP_SIZE_LABELS = {
  small: '偏小成年羊', medium: '普通成年羊', large: '偏大成年羊', lamb: '小羊羔'
};

export function sheepSize({ sheepScale = 1, sizeVariation = DEFAULT_VARIATION } = {}) {
  return { sheepScale, sizeVariation };
}

export function sampleSheepScale(rng, level, entry) {
  const { sheepScale, sizeVariation } = sheepSize(level);
  const v = sizeVariation;
  // The campaign separates adult silhouettes more clearly. Respect the same
  // variation slider when the authored level is edited, and still draw once.
  if (level?.sheepSizeProfile === 'campaign') {
    switch (entry?.sizeClass) {
      case 'small': return sheepScale * rng.range(1 - v, 1 - v * .4);
      case 'medium': return sheepScale * rng.range(1 - v / 3, 1 + v / 3);
      case 'large': return sheepScale * rng.range(1 + v * .4, 1 + v);
      case 'lamb': return sheepScale * rng.range(.6 - v / 3, .6 + v * 2 / 3);
    }
  }
  // Partition the existing adult variation. All sizes stay inside the gate
  // allowance and use one draw, preserving the behaviour and animation streams.
  switch (entry?.sizeClass) {
    case 'small': return sheepScale * rng.range(1 - v, 1 - v * .25);
    case 'medium': return sheepScale * rng.range(1 - v * .25, 1 + v * .5);
    case 'large': return sheepScale * rng.range(1 + v * .5, 1 + v);
    case 'lamb': return sheepScale * rng.range(.6 - v * .5, .6 + v * .5);
    default: return sheepScale * rng.range(1 - v, 1 + v);
  }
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
