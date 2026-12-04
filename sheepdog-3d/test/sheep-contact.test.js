import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { createEventBus } from '../src/core/events.js';
import { createRandom } from '../src/core/random.js';
import { createSheepManager } from '../src/entities/sheep.js';
import { barrierAllows, contact } from '../src/world/barrier-contact.js';
import { FIELD_BOUNDS } from '../src/world/field.js';
import { createPen } from '../src/world/pen.js';

const FRAME_STEPS = [1 / 60, 1 / 20];
const PEN = { pos: [0, 0, 0], width: 4.6, rotation: 0 };

before(() => {
  // The wool texture needs Canvas 2D. The flock and pen are the game implementations.
  globalThis.document = {
    createElement() {
      return {
        getContext() {
          return {
            createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
            putImageData() {}
          };
        }
      };
    }
  };
});

after(() => { delete globalThis.document; });

function createGame(positions) {
  const game = {
    scene: new Scene(),
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } },
    params: {},
    rng: createRandom(12345),
    events: createEventBus(),
    dog: { position: new Vector3(-30, 0, -30) },
    terrain: { bounds: FIELD_BOUNDS, getHeightAt: () => 0 }
  };
  game.sheep = createSheepManager(game, positions.map(pos => ({ pos })));
  game.pen = createPen(game, PEN);
  for (const sheep of game.sheep.list) {
    sheep.state = 'graze';
    sheep.model.rotation.y = 0;
    sheep.behavior.timeLeft = 99;
  }
  return game;
}

const body = sheep => sheep.model.userData.contactBody;

function gap(first, second) {
  return contact(body(first), first.model.rotation.y, body(second), second.model.rotation.y,
    second.position.x - first.position.x, second.position.z - first.position.z).gap;
}

function placeBeside(sheep, anchor, x, z, clearance) {
  const direction = new Vector3(x, 0, z);
  let near = 0;
  let far = 4;
  for (let step = 0; step < 16; step++) {
    const distance = (near + far) / 2;
    sheep.position.copy(anchor.position).addScaledVector(direction, distance);
    if (gap(anchor, sheep) < clearance) near = distance;
    else far = distance;
  }
}

function advance(game, dt, seconds, observe = () => {}) {
  for (let frame = 0; frame < Math.round(seconds / dt); frame++) {
    game.sheep.update(dt);
    observe();
  }
}

function runPair(origin, dt, separated = false) {
  const game = createGame([[0, origin], [0, origin - 2]]);
  const [front, rear] = game.sheep.list;
  placeBeside(rear, front, 0, -1, 0.02);
  if (separated) rear.position.x += 12;
  rear.state = 'recover';
  rear.velocity.z = 4;
  const rearStart = rear.position.z;
  let minimumGap = Infinity;
  advance(game, dt, 0.5, () => { minimumGap = Math.min(minimumGap, gap(front, rear)); });
  return { front: front.position.z - origin, rear: rear.position.z - rearStart, minimumGap };
}

test('a recovering sheep slows and makes a grazing sheep step in the meadow and in the gate lane', () => {
  for (const origin of [-20, -2]) {
    const steps = FRAME_STEPS.map(dt => {
      const actual = runPair(origin, dt);
      const control = runPair(origin, dt, true);
      const label = `origin=${origin}, dt=${dt}`;
      assert(Math.abs(control.front) < 0.01, `the untouched sheep walked at ${label}`);
      assert(actual.front - control.front > 0.10, `the front sheep did not step at ${label}`);
      assert(actual.rear < control.rear - 0.10, `the rear sheep did not slow at ${label}`);
      assert(actual.minimumGap > -0.08, `the sheep overlapped by ${-actual.minimumGap} m at ${label}`);
      return actual.front;
    });
    assert(Math.abs(steps[0] - steps[1]) < 0.10, `step distance changed with frame rate at z=${origin}`);
  }
});

test('a recovering sheep slows after a single push once the other sheep moves away', () => {
  const [dt] = FRAME_STEPS;
  const game = createGame([[0, -16], [0, -18]]);
  const [front, rear] = game.sheep.list;
  placeBeside(rear, front, 0, -1, 0.02);
  front.state = rear.state = 'recover';
  front.velocity.z = 0.5;
  rear.velocity.z = 7;
  game.sheep.update(dt);

  let previousSpeed = front.velocity.z;
  assert(previousSpeed > 1, 'the rear sheep did not impart a push');
  rear.position.z = -35;
  advance(game, dt, 0.5, () => {
    assert(front.velocity.z >= -1e-8, 'the recovering sheep reversed after the push');
    assert(front.velocity.z <= previousSpeed + 1e-8,
      `speed rose from ${previousSpeed.toFixed(3)} to ${front.velocity.z.toFixed(3)} m/s after contact ended`);
    previousSpeed = front.velocity.z;
  });
  assert(front.velocity.length() < 0.01, 'the recovering sheep did not stop');
});

test('three sheep driven abreast converge at the gate and are counted once each', () => {
  for (const dt of FRAME_STEPS) {
    const game = createGame([[-1.65, -4], [0, -4], [1.65, -4]]);
    const crossed = [];
    game.events.on('sheep:penned', ({ id }) => crossed.push(id));
    game.dog.position.set(0, 0, -10);
    advance(game, dt, 8);
    assert.deepEqual(crossed.sort(), [0, 1, 2]);
    assert(game.sheep.list.every(sheep => sheep.position.z > 2));
  }
});

function runChain(side, dt, { distant = false, reversed = false } = {}) {
  const game = createGame([[0, -16], [0, -18], [0, -14]]);
  const [middle, rear, front] = game.sheep.list;
  placeBeside(rear, middle, -side * 0.5, -Math.sqrt(0.75), 0.02);
  // Leave enough room to observe the middle sheep move first at 20 updates per second.
  placeBeside(front, middle, side * 0.5, Math.sqrt(0.75), 0.20);
  if (distant) front.position.z += 4;
  game.dog.position.copy(rear.position).add(new Vector3(-side * 6, 0, -Math.sqrt(108)));
  rear.state = 'flee';
  rear.fleeTimer = 1.5;
  if (reversed) game.sheep.list.reverse();
  const middleStart = middle.position.clone();
  const frontStart = front.position.clone();
  let frontMovedAfterMiddle = false;
  advance(game, dt, 0.5, () => {
    if (middle.position.distanceTo(middleStart) > 0.025 && front.position.distanceTo(frontStart) < 0.01) {
      frontMovedAfterMiddle = true;
    }
  });
  return {
    middle: middle.position.clone().sub(middleStart),
    front: front.position.clone().sub(frontStart),
    frontMovedAfterMiddle
  };
}

test('a diagonal push mirrors the approach and reaches a third sheep only through contact', () => {
  for (const side of [-1, 1]) {
    const results = FRAME_STEPS.map(dt => {
      const actual = runChain(side, dt);
      const label = `side=${side}, dt=${dt}`;
      assert(actual.middle.x * side > 0.10 && actual.middle.z > 0.10, `the middle sheep did not step away at ${label}`);
      assert(actual.frontMovedAfterMiddle, `the third sheep did not wait for the middle sheep at ${label}`);
      assert(actual.front.x * side > 0.04 && actual.front.z > 0.04, `the push did not reach the third sheep at ${label}`);
      assert(runChain(side, dt, { distant: true }).front.length() < 0.01, `a distant sheep was pushed at ${label}`);
      return actual;
    });
    assert(results[0].middle.distanceTo(results[1].middle) < 0.15, 'frame rate changed the middle sheep’s step');
    assert(results[0].front.distanceTo(results[1].front) < 0.15, 'frame rate changed the third sheep’s step');
  }
});

test('reversing the flock array preserves the outcome of the same contact chain', () => {
  for (const dt of FRAME_STEPS) {
    const forward = runChain(1, dt);
    const reversed = runChain(1, dt, { reversed: true });
    assert(forward.middle.distanceTo(reversed.middle) < 0.03, 'flock order changed the middle sheep’s step');
    assert(forward.front.distanceTo(reversed.front) < 0.03, 'flock order changed the third sheep’s step');
  }
});

test('two sheep recovering at 7 m/s stop short of passing through each other', () => {
  for (const dt of FRAME_STEPS) {
    const game = createGame([[0, -16], [0, -14]]);
    const [south, north] = game.sheep.list;
    north.model.rotation.y = Math.PI;
    placeBeside(north, south, 0, 1, 0.18);
    for (const [sheep, velocity] of [[south, 7], [north, -7]]) {
      sheep.state = 'recover';
      sheep.velocity.z = velocity;
    }
    let minimumGap = Infinity;
    advance(game, dt, 0.5, () => {
      assert(south.position.z < north.position.z, `the sheep passed through each other at dt=${dt}`);
      minimumGap = Math.min(minimumGap, gap(south, north));
    });
    assert(minimumGap < 0.08, `the sheep never came close to contact at dt=${dt}`);
    assert(minimumGap > -0.05, `the sheep overlapped by ${-minimumGap} m at dt=${dt}`);
  }
});

function runAtRail(blockedSides = []) {
  const game = createGame([[6, 7], [4, 7], [6, 5], [6, 9]]);
  const [front, rear, lower, upper] = game.sheep.list;
  const rail = game.pen.layout.segments.find(segment => segment.x1 > 0 && segment.z1 === 0 && segment.z2 > 0);
  front.position.x = rail.x1 - rail.thickness / 2 - body(front).side - 0.005;
  placeBeside(rear, front, -1, 0, 0.02);
  placeBeside(lower, front, 0, -1, 0.005);
  placeBeside(upper, front, 0, 1, 0.005);
  for (const [side, sheep] of [[-1, lower], [1, upper]]) {
    sheep.state = 'penned';
    if (!blockedSides.includes(side)) sheep.position.x -= 5;
  }
  game.dog.position.copy(rear.position).add(new Vector3(-12, 0, 0));
  rear.state = 'flee';
  rear.fleeTimer = 1.5;
  const frontStart = front.position.clone();
  const openSide = blockedSides.length === 1 ? -blockedSides[0] : 0;
  let minimumGap = Infinity;
  let furthest = 0;
  let retreat = 0;
  advance(game, 1 / 60, 0.5, () => {
    const { x, z } = front.position;
    assert(barrierAllows([rail], x, z, x, z, body(front), front.model.rotation.y), 'the sheep entered the rail');
    minimumGap = Math.min(minimumGap, gap(front, rear));
    const progress = (z - frontStart.z) * openSide;
    furthest = Math.max(furthest, progress);
    retreat = Math.max(retreat, furthest - progress);
  });
  rear.state = 'graze';
  rear.velocity.set(0, 0, 0);
  const step = front.position.clone().sub(frontStart);
  advance(game, 1 / 60, 0.5);
  const settled = front.position.clone();
  advance(game, 1 / 60, 0.5);
  return { step, minimumGap, retreat, drift: front.position.distanceTo(settled) };
}

test('a sheep against a rail uses free space beside it and stays stable if both sides are occupied', () => {
  const open = runAtRail();
  assert(Math.abs(open.step.z) > 0.10, 'the sheep did not step along the open rail');
  assert(open.drift < 0.02, 'the sheep kept sliding after pressure ended');
  const blocked = runAtRail([-1, 1]);
  assert(blocked.step.length() < 0.06, 'the boxed-in sheep was displaced');
  assert(blocked.minimumGap > -0.08, 'the rear sheep did not stop at the blocked sheep');
  assert(blocked.drift < 0.02, 'the boxed-in sheep did not settle');
});

test('a sheep against a rail steps toward either open side and keeps clear of the occupied side', () => {
  for (const occupiedSide of [-1, 1]) {
    const result = runAtRail([occupiedSide]);
    assert(result.step.z * -occupiedSide > 0.10, `the sheep did not take the open side at ${-occupiedSide}`);
    assert(result.retreat < 0.03, `the sheep turned back toward the occupied side at ${occupiedSide}`);
  }
});
