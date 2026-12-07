import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { getLevel } from '../src/game/level-loader.js';
import { compareTrajectory, createGame, installDocument, recordTrajectory, removeDocument } from './game-harness.js';

before(installDocument);
after(removeDocument);

async function record(useTerrain) {
  const level = getLevel('default');
  const game = await createGame(level.sheep, {
    dogStart: level.dogStart, pen: level.pen, useTerrain, seed: 12345
  });
  return recordTrajectory(game, { frames: 600, every: 3 });
}

for (const [name, useTerrain] of [['flat', false], ['terrain', true]]) {
  test(`same-seed replay: 12 sheep, 600 frames, ${name}`, async () => {
    const actual = await record(useTerrain);
    assert.equal(actual[0].sheep.length, 12);

    const again = await record(useTerrain);
    assert.deepEqual(compareTrajectory(again, actual, 0), [], 'the scripted run is not repeatable in-process');
  });
}
