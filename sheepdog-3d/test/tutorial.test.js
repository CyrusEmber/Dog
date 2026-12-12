import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BARK_MAX_STAGE, barkProfile } from '../src/entities/bark.js';
import { nextCampaignLevel } from '../src/game/campaign.js';
import { getLevel } from '../src/game/level-loader.js';
import { createPartyRound } from '../src/game/party.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';
import { createTutorial } from '../src/game/tutorial.js';
import { getFieldBounds } from '../src/world/field.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

function startTutorial() {
  const level = getLevel('tutorial-01');
  const game = createGame(level.sheep, {
    level, seed: level.seed, useTerrain: true, fieldBounds: getFieldBounds(level), dogStart: level.dogStart
  });
  game.party = createPartyRound(game, level);
  game.dog.reset(game.dog.position, Math.PI);
  game.tutorial = createTutorial(game, level.tutorial);
  captureWorldSpawn(game);
  return game;
}

function advance(game, seconds, dt = DT) {
  for (let frame = 0; frame < Math.round(seconds / dt); frame++) tick(game, dt);
}

function playTutorial(game, dt, bark) {
  game.input.move.y = 1;
  advance(game, 1, dt);
  game.input.move.y = 0;
  advance(game, 1 / 3, dt);
  assert.equal(game.tutorial.step, 'bark');
  assert.equal(game.tutorial.moved, true);
  assert.equal(game.tutorial.barked, false);

  game.input.down = action => bark && action === 'bark';
  advance(game, 1.3, dt);
  game.input.down = () => false;
  advance(game, .52, dt);
  if (bark) assert.equal(game.tutorial.step, 'herd');
  assert.equal(game.tutorial.barked, bark);

  game.input.move.y = 1;
  for (let frame = 0; frame < 10 / dt && game.flow.state === 'playing'; frame++) tick(game, dt);
  game.input.move.y = 0;
  assert.equal(game.flow.state, 'victory');
  assert.equal(game.flow.sheepInPen, 1);
  assert.equal(game.sheep.list[0].state, 'penned');
  assert.equal(game.tutorial.moved, true);
  assert.equal(game.tutorial.barked, bark);
}

test('the first tutorial has one sheep and leads to the meadow campaign level', () => {
  const level = getLevel('tutorial-01');
  assert.equal(level.party, true);
  assert.equal(level.timeLimit, null);
  assert.ok(level.tutorial);
  assert.equal(level.seed, 123);
  assert.deepEqual(level.dogStart, [0, 20]);
  assert.deepEqual(level.sheep.map(sheep => sheep.pos), [[0, 5]]);
  assert.deepEqual(level.pen.pos, [0, 0, -10]);
  assert.equal(level.pen.width, 8);
  assert.equal(nextCampaignLevel('tutorial-01'), 'party-meadow');
});

for (const dt of [DT, 1 / 30, .05]) {
  test(`the tutorial can be won with or without barking, including after a retry (dt=${dt})`, () => {
    const game = startTutorial();
    const sheep = game.sheep.list[0];
    const dogStart = game.dog.position.clone();
    const sheepStart = sheep.position.clone();
    const heard = [];
    const outcomes = [];
    game.events.on('dog:bark', ({ stage, pos }) => {
      heard.push({ stage, hit: sheep.position.distanceTo(pos) <= barkProfile(stage).range });
    });
    game.events.on('game:end', outcome => outcomes.push(outcome.result));

    playTutorial(game, dt, true);
    assert.deepEqual(heard, [{ stage: BARK_MAX_STAGE, hit: true }]);
    assert.deepEqual(outcomes, ['victory']);

    resetWorld(game);
    assert.equal(game.flow.state, 'playing');
    assert.equal(game.flow.sheepInPen, 0);
    assert.equal(game.flow.timeLeft, null);
    assert.equal(game.tutorial.step, 'approach');
    assert.equal(game.tutorial.moved, false);
    assert.equal(game.tutorial.barked, false);
    assert.ok(game.dog.position.equals(dogStart) && sheep.position.equals(sheepStart));

    heard.length = 0;
    playTutorial(game, dt, false);
    assert.deepEqual(heard, []);
    assert.deepEqual(outcomes, ['victory', 'victory']);
  });
}

test('the tutorial remains playable after the ordinary deadline', () => {
  const game = startTutorial();
  const sheep = game.sheep.list[0];
  const start = sheep.position.clone();
  const ended = [];
  game.events.on('game:end', result => ended.push(result));
  let furthest = 0;
  for (let i = 0; i < 181; i++) {
    advance(game, 1, .05);
    furthest = Math.max(furthest, Math.hypot(sheep.position.x - start.x, sheep.position.z - start.z));
  }
  assert.ok(furthest > 1 && furthest <= 2.31, 'the sheep moves around without wandering off during the instructions');
  game.dogCamera = { yaw: Math.PI };
  tick(game);
  assert.equal(game.tutorial.key, '', 'do not highlight forward movement with the camera facing away');
  assert.equal(game.flow.state, 'playing');
  assert.equal(game.flow.timeLeft, null);
  assert.deepEqual(ended, []);
});

test('a pause and an audible short bark out of range do not advance the tutorial', () => {
  const game = startTutorial();
  const barks = [];
  game.events.on('dog:bark', ({ stage, pos }) => {
    barks.push({ stage, hit: game.sheep.list[0].position.distanceTo(pos) <= barkProfile(stage).range });
  });

  game.settings = { panel: { open: true } };
  const dogStart = game.dog.position.clone();
  const sheepStart = game.sheep.list[0].position.clone();
  game.input.move.y = 1;
  game.input.down = action => action === 'bark';
  advance(game, 1.35, .05);
  assert.ok(game.dog.position.equals(dogStart) && game.sheep.list[0].position.equals(sheepStart));
  assert.equal(game.tutorial.step, 'approach');
  assert.equal(game.tutorial.moved, false);
  assert.equal(game.tutorial.barked, false);
  assert.deepEqual(barks, []);

  game.settings.panel.open = false;
  game.input.move.y = 0;
  tick(game, .05);
  game.input.down = () => false;
  tick(game, .05);
  assert.deepEqual(barks, [{ stage: 0, hit: false }]);
  assert.equal(game.tutorial.barked, false);
  assert.equal(game.flow.state, 'playing');
});

test('a weak bark near the sheep can be retried, and the lesson guides a dog on the wrong side', () => {
  const game = startTutorial();
  const sheep = game.sheep.list[0];
  const { tutorial } = game;
  const dt = .05;
  const heard = [];
  game.events.on('dog:bark', ({ stage, pos }) => {
    heard.push({ stage, distance: sheep.position.distanceTo(pos) });
  });

  game.input.move.y = 1;
  advance(game, 1, dt);
  game.input.move.y = 0;
  advance(game, 1 / 3, dt);
  game.input.down = action => action === 'bark';
  tick(game, dt);
  game.input.down = () => false;
  tick(game, dt);

  assert.equal(heard[0].stage, 0);
  assert.ok(heard[0].distance > barkProfile(0).range && heard[0].distance < barkProfile(BARK_MAX_STAGE).range);
  assert.equal(tutorial.step, 'bark');
  assert.equal(tutorial.barked, false);

  game.input.down = action => action === 'bark';
  advance(game, 1.3, dt);
  game.input.down = () => false;
  tick(game, dt);
  assert.deepEqual(heard.map(({ stage }) => stage), [0, BARK_MAX_STAGE]);
  assert.equal(tutorial.step, 'herd');
  assert.equal(tutorial.barked, true);

  resetWorld(game);
  assert.equal(tutorial.step, 'approach');
  assert.equal(tutorial.barked, false);
  assert.equal(tutorial.target.kind, 'approach');

  game.input.move.x = 1;
  advance(game, 1.9, dt);
  game.input.move.x = 0;
  game.input.move.y = 1;
  // Walk past the grazing patch even if the sheep moved towards the pen.
  advance(game, 3.75, dt);
  game.input.move.y = 0;
  advance(game, .2, dt);

  assert.equal(tutorial.key, 'move');
  assert.equal(tutorial.target.kind, 'behind');
  const { x, z } = sheep.position;
  const gate = game.pen.position;
  const offset = (target) => (target.x - x) * (x - gate.x) + (target.z - z) * (z - gate.z);
  assert.ok(offset(game.dog.position) < 0 && offset(tutorial.target) > 0);

  // At the perimeter the intended spot can be inside the sheep itself.
  sheep.position.set(0, 0, 27.65);
  game.dog.position.set(0, .7, 21);
  tutorial.update(dt);
  assert.equal(tutorial.target, null);
  assert.equal(tutorial.key, 'move');
});
