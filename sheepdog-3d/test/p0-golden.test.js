import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getLevel } from '../src/game/level-loader.js';
import { compareTrajectory, createGame, installDocument, recordTrajectory, removeDocument } from './game-harness.js';

const GOLDEN_DIR = fileURLToPath(new URL('./golden/', import.meta.url));
const UPDATE = process.env.UPDATE_GOLDEN === '1';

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
  test(`golden trajectory: 12 sheep, 600 frames, ${name}`, async () => {
    const actual = await record(useTerrain);
    assert.equal(actual[0].sheep.length, 12);

    const again = await record(useTerrain);
    assert.deepEqual(compareTrajectory(again, actual, 0), [], 'the scripted run is not repeatable in-process');

    const file = `${GOLDEN_DIR}${name}.json`;
    if (UPDATE) {
      mkdirSync(GOLDEN_DIR, { recursive: true });
      writeFileSync(file, JSON.stringify(actual));
      return;
    }
    assert.ok(existsSync(file), `golden file missing: ${file}. Record it with UPDATE_GOLDEN=1`);
    const expected = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(compareTrajectory(actual, expected), []);
  });
}
