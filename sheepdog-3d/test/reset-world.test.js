import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { getLevel } from '../src/game/level-loader.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';
import { compareTrajectory, createGame, DT, installDocument, recordTrajectory, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

async function launch() {
  const level = getLevel('default');
  const game = await createGame(level.sheep, { dogStart: level.dogStart, pen: level.pen, seed: 12345 });
  captureWorldSpawn(game);
  return game;
}

const run = game => recordTrajectory(game, { frames: 300, every: 3 });

test('reset after 300 frames then 300 more frames equals a fresh 300-frame run', async () => {
  const fresh = run(await launch());
  const game = await launch();
  run(game);
  resetWorld(game);
  assert.deepEqual(compareTrajectory(run(game), fresh), []);
});

test('twenty consecutive resets still reproduce the fresh run', async () => {
  const fresh = run(await launch());
  const game = await launch();
  for (let i = 0; i < 20; i++) {
    run(game);
    resetWorld(game);
  }
  assert.deepEqual(compareTrajectory(run(game), fresh), []);
});

test('reset restores penned sheep, dog state, flow and the grazing map', async () => {
  const game = await launch();
  const [first] = game.sheep.list;
  const start = first.position.clone();
  const dogStart = game.dog.position.clone();

  first.state = 'penned';
  game.events.emit('sheep:penned', { id: first.id });
  assert.equal(game.flow.getState().sheepInPen, 1);
  game.dog.update(1 / 60, { moveX: 0, moveY: 0, sprint: false, jump: false, bark: true, camYaw: 0, camPitch: 0 });
  run(game);
  game.terrain.grazing.bite(start.x, start.z);
  game.flow.update(30);

  resetWorld(game);

  assert.equal(first.state, 'graze');
  assert.deepEqual(first.position.toArray(), start.toArray());
  assert.deepEqual(game.dog.position.toArray(), dogStart.toArray());
  assert.equal(game.dog.ridingSheep, null);
  assert.equal(game.dog.barkCharge, 0);
  assert.equal(game.dog.barkNeedsRelease, false);
  assert.deepEqual(game.flow.getState(), { state: 'playing', timeLeft: 180, sheepInPen: 0, totalSheep: 12 });
  assert(game.terrain.grazing.texture.image.data.every(value => value === 255), 'grazing data is not fully restored');
});

test('reset does not register a second sheep:penned listener', async () => {
  const game = await launch();
  for (let i = 0; i < 3; i++) resetWorld(game);
  game.events.emit('sheep:penned', { id: 0 });
  assert.equal(game.flow.getState().sheepInPen, 1);
});

test('reset emits game:reset once and restores input', async () => {
  const game = await launch();
  let resets = 0;
  let enabled = null;
  game.events.on('game:reset', () => resets++);
  game.input.setEnabled = value => { enabled = value; };
  resetWorld(game);
  assert.equal(resets, 1);
  assert.equal(enabled, true);
});

async function launchRider() {
  const game = await createGame([{ pos: [0, 0] }], { dogStart: [0, -2.1], seed: 12345 });
  captureWorldSpawn(game);
  return game;
}

function rideSheep(game) {
  const [sheep] = game.sheep.list;
  sheep.state = 'penned';
  sheep.model.rotation.y = 0;
  game.input.move.y = -1;
  game.input.pressed = action => action === 'jump';
  tick(game, DT);
  game.input.pressed = () => false;
  for (let frame = 0; frame < 60 && !game.dog.ridingSheep; frame++) tick(game, DT);
  assert.equal(game.dog.ridingSheep, sheep, 'the dog did not reach the sheep back');
  game.input.move.y = 0;
}

test('twenty resets while the dog rides a penned sheep still reproduce the fresh run', async () => {
  const fresh = run(await launchRider());
  const game = await launchRider();
  for (let i = 0; i < 20; i++) {
    rideSheep(game);
    resetWorld(game);
    assert.equal(game.dog.ridingSheep, null, `round ${i}: the dog still rides after reset`);
    assert.equal(game.sheep.list[0].state, 'graze', `round ${i}: the sheep kept its state`);
  }
  assert.deepEqual(compareTrajectory(run(game), fresh), []);
});

test('resetWorld throws before changing anything when no spawn was captured', async () => {
  const level = getLevel('default');
  const game = await createGame(level.sheep, { dogStart: level.dogStart, pen: level.pen, seed: 12345 });
  game.flow.update(10);
  const before = game.flow.getState();
  assert.throws(() => resetWorld(game), /captureWorldSpawn/);
  assert.deepEqual(game.flow.getState(), before);
});
