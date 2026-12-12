// One breath per press. Only the full charge fires before the button comes up.
export const BARK_CHARGE_TIME = 1.2;
export const BARK_INHALE_DELAY = .15;
const stages = [
  { minHold: 0,    range: 4,  volume: .16, pitch: 1.14, duration: .104 },
  { minHold: .18,  range: 8,  volume: .27, pitch: 1.065, duration: .12 },
  { minHold: .65,  range: 11, volume: .39, pitch: 1.02, duration: .155 },
  { minHold: BARK_CHARGE_TIME, range: 17, volume: .94, pitch: .86 }
];
export const BARK_MAX_STAGE = stages.length - 1;

export function barkStageForHold(seconds) {
  let stage = 0;
  while (stage < BARK_MAX_STAGE && seconds + 1e-8 >= stages[stage + 1].minHold) stage++;
  return stage;
}

// Unstaged calls in authored scenarios retain the original eleven-metre reach.
export function barkProfile(stage = 2) {
  return stages[stage] ?? stages[0];
}
