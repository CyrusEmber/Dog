import { createRandom } from '../core/random.js';

export function resolveLevelSeed(level, override) {
  if (Number.isInteger(override)) return override >>> 0;
  return Number.isInteger(level.seed) ? level.seed >>> 0 : 123;
}

export function createLevelRandom(seed, sheepCount) {
  const root = createRandom(seed);
  // Reserve streams in the original generation order to preserve seeded layouts.
  const terrain = root.fork();
  const sheep = Array.from({ length: sheepCount }, () => root.fork());
  const props = root.fork();
  return { root, terrain, sheep, props };
}
