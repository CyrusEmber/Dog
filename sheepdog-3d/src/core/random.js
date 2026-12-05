function createRandom(seed = 1337) {
  let s = seed >>> 0;
  const rng = () => {
    s |= 0;
    s = (s + 1831565813) | 0;
    let n = Math.imul(s ^ (s >>> 15), 1 | s);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (lo, hi) => lo + (hi - lo) * rng();
  rng.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * rng());
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.sign = () => (rng() < 0.5 ? -1 : 1);
  rng.fork = () => createRandom(Math.floor(rng() * 4294967296));
  rng.seed = seed >>> 0;
  return rng;
}

export { createRandom };
