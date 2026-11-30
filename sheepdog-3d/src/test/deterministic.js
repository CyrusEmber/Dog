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
    assert(v >= 0 && v <= 5, `int(0,5) out of bounds: ${v}`);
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
  // jsdom / browser: location.search is '' when no params set
  const p = parseParams();
  assert(typeof p.seed    === 'number',  'seed must be number');
  assert(typeof p.debug   === 'boolean', 'debug must be boolean');
  assert(typeof p.weather === 'string',  'weather must be string');
  assert(typeof p.level   === 'string',  'level must be string');
  assert(typeof p.fov     === 'number',  'fov must be number');
  assert(p.fov > 0,                      'fov must be > 0');
  assert(p.weather.length > 0,           'weather must be non-empty');
}

function testParamsSeed() {
  Object.defineProperty(window, 'location', {
    writable: true,
    value: { search: '?seed=4207&debug=1' }
  });
  try {
    const p = parseParams();
    assert(p.seed  === 4207, `seed expected 4207, got ${p.seed}`);
    assert(p.debug === true,  'debug expected true');
  } finally {
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { search: '' }
    });
  }
}

const SUITES = [
  ['rng: determinism',      testRngDeterminism],
  ['rng: different seeds',  testRngDifferentSeeds],
  ['rng: range()',          testRngRange],
  ['rng: int()',            testRngInt],
  ['rng: fork()',           testRngFork],
  ['params: defaults',      testParamsDefaults],
  ['params: ?seed=4207',    testParamsSeed],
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
