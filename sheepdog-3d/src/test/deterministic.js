import { createRandom } from '../core/random.js';
import { parseParams }  from '../core/config.js';

function assert(cond, msg) {
  if (!cond) throw new Error('FAIL: ' + msg);
}

function testRngDeterminism() {
  const a = createRandom(42);
  const b = createRandom(42);
  for (let i = 0; i < 20; i++) {
    const va = a();
    const vb = b();
    assert(va === vb, `rng[${i}] mismatch: ${va} !== ${vb}`);
  }
}

function testRngDifferentSeeds() {
  const a = createRandom(1);
  const b = createRandom(2);
  let same = 0;
  for (let i = 0; i < 20; i++) {
    if (a() === b()) same++;
  }
  assert(same < 3, `seeds 1 and 2 produce too many equal values (${same}/20)`);
}

function testRngRange() {
  const rng = createRandom(99);
  for (let i = 0; i < 100; i++) {
    const v = rng.range(10, 20);
    assert(v >= 10 && v < 20, `range(10,20) out of bounds: ${v}`);
  }
}

function testRngInt() {
  const rng = createRandom(7);
  for (let i = 0; i < 100; i++) {
    const v = rng.int(0, 5);
    assert(Number.isInteger(v) && v >= 0 && v <= 5, `int(0,5) returned an invalid integer: ${v}`);
  }
}

function testRngFork() {
  const root = createRandom(1234);
  const f1   = root.fork();
  const f2   = createRandom(1234).fork();
  for (let i = 0; i < 10; i++) {
    assert(f1() === f2(), `fork not deterministic at step ${i}`);
  }
}

function testParamsDefaults() {
  const p = parseParams('');
  assert(Number.isFinite(p.seed), 'default seed must be a timestamp');
  assertParams(p, {
    debug: false, test: false, weather: 'clear', time: 'noon',
    level: 'default', fov: 75, q: undefined, post: undefined, dt: undefined
  });
}

function testParamsOverrides() {
  const p = parseParams('?seed=4207&debug&test=1&weather=rain&time=dusk&level=test&fov=82.5&q=low&post=0&dt=0.025');
  assertParams(p, {
    seed: 4207, debug: true, test: true, weather: 'rain', time: 'dusk',
    level: 'test', fov: 82.5, q: 'low', post: '0', dt: 0.025
  });
}

function assertParams(actual, expected) {
  for (const [name, value] of Object.entries(expected)) {
    assert(actual[name] === value, `${name}: expected ${value}, got ${actual[name]}`);
  }
}

const SUITES = [
  ['rng: determinism',      testRngDeterminism],
  ['rng: different seeds',  testRngDifferentSeeds],
  ['rng: range()',          testRngRange],
  ['rng: int()',            testRngInt],
  ['rng: fork()',           testRngFork],
  ['params: defaults',      testParamsDefaults],
  ['params: overrides',     testParamsOverrides],
];

export function runTests() {
  const results = [];
  let pass = 0, fail = 0;
  for (const [name, fn] of SUITES) {
    try {
      fn();
      results.push({ name, ok: true });
      pass++;
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
      fail++;
    }
  }
  return { pass, fail, results };
}

export function runTestsAndLog() {
  const { pass, fail, results } = runTests();
  const label = fail === 0 ? '✅' : '❌';
  console.group(`${label} Deterministic tests — ${pass}/${pass + fail} passed`);
  for (const r of results) {
    if (r.ok) {
      console.log(`  ✅ ${r.name}`);
    } else {
      console.error(`  ❌ ${r.name}\n     ${r.error}`);
    }
  }
  console.groupEnd();
  if (fail > 0) throw new Error(`${fail} test(s) failed`);
  return true;
}
