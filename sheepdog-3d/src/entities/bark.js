// One sound, pose, cue and flock stimulus per beat. Stage 1 is the old 11 m bark.
export const BARK_INTERVAL = 0.5;
export const BARK_COOLDOWN = 2;
const stages = [
  { range: 8, volume: 0.28, pitch: 1.08 },
  { range: 11, volume: 0.45, pitch: 1.02 },
  { range: 14, volume: 0.65, pitch: 0.98 },
  { range: 17, volume: 0.90, pitch: 0.94 }
];
export const BARK_MAX_STAGE = stages.length - 1;

export function barkProfile(stage = 1) {
  return stages[stage] ?? stages[0];
}
