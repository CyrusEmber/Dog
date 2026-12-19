import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { BARK_MAX_STAGE, barkProfile } from '../src/entities/bark.js';
import { nextCampaignLevel } from '../src/game/campaign.js';
import { getLevel } from '../src/game/level-loader.js';
import { createPartyRound } from '../src/game/party.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';
import { createTutorial } from '../src/game/tutorial.js';
import { tutorialResult } from '../src/game/tutorial-result.js';
import { getFieldBounds } from '../src/world/field.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

function startTutorial(name = 'tutorial-01') {
  const level = getLevel(name);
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

function stopAtPawPrint(game, dt) {
  const target = game.tutorial.target;
  game.input.move.y = 1;
  advance(game, 1, dt);
  assert.equal(game.tutorial.step, 'approach');
  assert.equal(game.tutorial.moved, true);
  game.input.move.y = 0;
  advance(game, .2, dt);
  assert.equal(game.tutorial.step, 'approach', 'show the paw print while the dog settles');
  assert.deepEqual(game.tutorial.target, target);
  advance(game, .5, dt);
  assert.equal(game.tutorial.step, 'bark');
  assert.equal(game.tutorial.key, 'bark');
  assert.equal(game.tutorial.barked, false);
}

function fullBark(game, dt) {
  game.input.down = action => action === 'bark';
  advance(game, 1.3, dt);
  game.input.down = () => false;
  assert.equal(game.tutorial.step, 'herd');
  assert.equal(game.tutorial.barked, true);
}

function winWithForwardOnly(game, dt) {
  game.input.move.y = 1;
  for (let frame = 0; frame < 10 / dt && game.flow.state === 'playing'; frame++) {
    tick(game, dt);
    assert.notEqual(game.tutorial.key, 'bark', 'forward movement never interrupts play with the bark lesson');
  }
  game.input.move.y = 0;
  assert.equal(game.flow.state, 'victory');
  assert.equal(game.flow.sheepInPen, 1);
  assert.equal(game.sheep.list[0].state, 'penned');
  assert.equal(game.tutorial.moved, true);
}

test('the first tutorial has one sheep and leads to the next lesson', () => {
  const level = getLevel('tutorial-01');
  assert.equal(level.party, true);
  assert.equal(level.timeLimit, null);
  assert.ok(level.tutorial);
  assert.equal(level.seed, 123);
  assert.deepEqual(level.dogStart, [0, 20]);
  assert.deepEqual(level.sheep.map(sheep => sheep.pos), [[0, 5]]);
  assert.deepEqual(level.pen.pos, [0, 0, -6]);
  assert.equal(level.pen.width, 8);
  assert.equal(nextCampaignLevel('tutorial-01'), 'tutorial-02');
});

test('the new lessons have matching opening layouts and lead into the meadow', () => {
  const path = ['tutorial-02', 'tutorial-02-mirror', 'tutorial-03', 'party-meadow'];
  for (const [i, x] of [12, -12, 0].entries()) {
    const name = path[i];
    const level = getLevel(name);
    assert.equal(level.party, true);
    assert.equal(level.timeLimit, null);
    assert.ok(level.tutorial);
    assert.deepEqual(level.dogStart, [0, 20]);
    assert.deepEqual(level.sheep.map(sheep => sheep.pos), [[0, 5]]);
    assert.deepEqual(level.pen.pos, [x, 0, -6]);
    assert.equal(level.pen.width, 8);
    assert.equal(nextCampaignLevel(name), path[i + 1]);
  }
});

test('the directional lesson introduces the correct stance and withholds it in the mirror practice', () => {
  const introduction = startTutorial('tutorial-02').tutorial;
  assert.equal(introduction.direction, true);
  assert.equal(introduction.target.kind, 'approach');
  assert.ok(introduction.target.x < 0);

  const game = startTutorial('tutorial-02-mirror');
  const { tutorial } = game;
  const dt = .05;
  const openingHint = tutorial.hint;
  assert.equal(tutorial.target.kind, 'gate');
  assert.equal(tutorial.direction, false);
  assert.equal(tutorial.canRetry, false);
  game.settings = { panel: { open: true } };
  advance(game, 22, dt);
  assert.equal(tutorial.hint, openingHint);
  assert.equal(tutorial.target.kind, 'gate');
  assert.equal(tutorial.direction, false);
  assert.equal(tutorial.canRetry, false);
  game.settings.panel.open = false;

  advance(game, 4.8, dt);
  assert.equal(tutorial.hint, openingHint);
  advance(game, .4, dt);
  assert.notEqual(tutorial.hint, openingHint);
  const reminder = tutorial.hint;
  assert.equal(tutorial.direction, false);
  assert.equal(tutorial.target.kind, 'gate');
  advance(game, 4.6, dt);
  assert.equal(tutorial.hint, reminder);
  assert.equal(tutorial.direction, false);
  advance(game, .4, dt);
  assert.equal(tutorial.direction, true);
  assert.equal(tutorial.target.kind, 'gate');
  advance(game, 4.6, dt);
  assert.equal(tutorial.target.kind, 'gate');
  advance(game, .4, dt);
  assert.ok(['approach', 'behind'].includes(tutorial.target.kind));
  assert.ok(tutorial.target.x > 0);
  advance(game, 4.6, dt);
  assert.equal(tutorial.canRetry, false);
  advance(game, .4, dt);
  assert.equal(tutorial.canRetry, true);
  assert.equal(tutorial.assisted, true);
  game.input.move.x = game.input.move.y = Math.SQRT1_2;
  advance(game, .6, dt);
  assert.equal(tutorial.target.kind, 'approach', 'the suggested stance stays visible while approaching it');
  game.input.move.x = game.input.move.y = 0;

  resetWorld(game);
  assert.equal(tutorial.hint, openingHint);
  assert.equal(tutorial.direction, false);
  assert.equal(tutorial.target.kind, 'gate');
  assert.equal(tutorial.canRetry, false);
  assert.equal(tutorial.turned, false);
  assert.equal(tutorial.assisted, false);
});

test('a successful turn after a hint still earns steering but not independent placement', () => {
  const game = startTutorial('tutorial-02-mirror');
  advance(game, 11);
  assert.equal(game.tutorial.assisted, true);
  game.input.move.x = game.input.move.y = Math.SQRT1_2;
  advance(game, 2.1);
  game.input.move.x = -Math.SQRT1_2;
  advance(game, 6);
  assert.equal(game.flow.state, 'victory');
  assert.deepEqual(tutorialResult(game.tutorial).skills, ['向左驱赶']);
});

for (const [name, dir] of [['tutorial-02', 1], ['tutorial-02-mirror', -1]]) {
  test(`${name} needs a lateral drive toward the actual gate, and can be won silently`, () => {
    const game = startTutorial(name);
    const { tutorial, input } = game;
    const sheep = game.sheep.list[0];
    input.move.y = 1;
    advance(game, 10);
    assert.equal(game.flow.state, 'playing');
    assert.equal(tutorial.turned, false);

    input.move.y = 0;
    resetWorld(game);
    const start = sheep.position.clone();
    input.move.x = -dir * Math.SQRT1_2;
    input.move.y = Math.SQRT1_2;
    advance(game, 1.5);
    assert.equal(tutorial.turned, false, 'circling alone does not establish a successful turn');
    input.move.x = 0;
    input.move.y = 1;
    advance(game, .75);
    input.move.x = dir * Math.SQRT1_2;
    input.move.y = Math.SQRT1_2;
    advance(game, 6);
    assert.ok((sheep.position.x - start.x) * dir > 1, 'the sheep actually moves toward the side gate');
    assert.equal(tutorial.turned, true);
    assert.equal(game.flow.state, 'victory');
    assert.equal(game.flow.sheepInPen, 1);
    assert.equal(tutorial.barked, false);
    assert.deepEqual(tutorialResult(tutorial).skills, dir === 1 ? ['向右驱赶'] : ['向左驱赶', '独立判断站位']);

    input.move.x = input.move.y = 0;
    resetWorld(game);
    assert.equal(tutorial.turned, false);
  });
}

test('the bark lesson distinguishes an unheard tap, a long-range bark and a gentle follow-through', () => {
  const game = startTutorial('tutorial-03');
  const { tutorial, input } = game;
  const sheep = game.sheep.list[0];
  const heard = [];
  game.events.on('sheep:heard-bark', ({ id }) => heard.push(id));
  input.down = action => action === 'bark';
  tick(game);
  input.down = () => false;
  tick(game);
  assert.equal(tutorial.range, 4);
  assert.equal(tutorial.rangeHit, false);
  assert.deepEqual(heard, []);
  assert.equal(tutorial.farBark, false);
  assert.equal(tutorial.gentle, false);

  const start = sheep.position.clone();
  input.down = action => action === 'bark';
  advance(game, 1.3);
  input.down = () => false;
  assert.equal(tutorial.range, 17);
  assert.equal(tutorial.rangeHit, true);
  assert.deepEqual(heard, [sheep.id]);
  advance(game, 1.5);
  assert.ok(start.z - sheep.position.z > .1, 'the long-range bark actually drives the sheep forward');
  assert.equal(tutorial.farBark, true);
  assert.equal(tutorial.gentle, false);

  input.move.y = 1;
  advance(game, 10);
  assert.equal(game.flow.state, 'victory');
  assert.equal(tutorial.gentle, true);
  assert.deepEqual(tutorialResult(tutorial).skills, ['远距离吠叫', '温和跟进']);
  assert.equal(game.flow.sheepInPen, 1);
  assert.deepEqual(heard, [sheep.id]);

  input.move.y = 0;
  resetWorld(game);
  assert.equal(tutorial.farBark, false);
  assert.equal(tutorial.gentle, false);
  input.move.y = 1;
  advance(game, 10);
  assert.equal(game.flow.state, 'victory');
  assert.equal(tutorial.farBark, false);
  assert.deepEqual(tutorialResult(tutorial).skills, ['温和跟进']);
});

test('the dog must actually follow a yielding sheep to earn gentle driving', () => {
  const game = startTutorial('tutorial-03');
  const sheep = game.sheep.list[0];
  const start = sheep.position.z;
  game.dog.position.z = start + 5;
  advance(game, 2);
  assert.ok(start - sheep.position.z > 1.2);
  assert.equal(game.tutorial.gentle, false);
  assert.deepEqual(tutorialResult(game.tutorial).skills, []);
});

for (const dt of [DT, 1 / 30, .05]) {
  test(`the tutorial can be won with or without barking, including after a retry (dt=${dt})`, () => {
    const game = startTutorial();
    const sheep = game.sheep.list[0];
    const dogStart = game.dog.position.clone();
    const sheepStart = sheep.position.clone();
    const barks = [];
    const heard = [];
    const outcomes = [];
    game.events.on('dog:bark', ({ stage }) => barks.push(stage));
    game.events.on('sheep:heard-bark', ({ id, dogId }) => heard.push({ id, dogId }));
    game.events.on('game:end', outcome => outcomes.push(outcome.result));

    stopAtPawPrint(game, dt);
    fullBark(game, dt);
    advance(game, .52, dt);
    winWithForwardOnly(game, dt);
    assert.deepEqual(barks, [BARK_MAX_STAGE]);
    assert.deepEqual(heard, [{ id: sheep.id, dogId: game.dog.id }]);
    assert.deepEqual(outcomes, ['victory']);

    resetWorld(game);
    assert.equal(game.flow.state, 'playing');
    assert.equal(game.flow.sheepInPen, 0);
    assert.equal(game.flow.timeLeft, null);
    assert.equal(game.tutorial.step, 'approach');
    assert.equal(game.tutorial.moved, false);
    assert.equal(game.tutorial.barked, false);
    assert.ok(game.dog.position.equals(dogStart) && sheep.position.equals(sheepStart));

    winWithForwardOnly(game, dt);
    assert.equal(game.tutorial.barked, false);
    assert.deepEqual(barks, [BARK_MAX_STAGE]);
    assert.deepEqual(heard, [{ id: sheep.id, dogId: game.dog.id }]);
    assert.deepEqual(outcomes, ['victory', 'victory']);
  });
}

test('the tutorial remains playable after the ordinary deadline', () => {
  const game = startTutorial();
  const sheep = game.sheep.list[0];
  const start = sheep.position.clone();
  const target = { ...game.tutorial.target };
  assert.deepEqual(target, { kind: 'approach', x: 0, z: 15 });
  const ended = [];
  game.events.on('game:end', result => ended.push(result));
  let furthest = 0;
  for (let i = 0; i < 181; i++) {
    advance(game, 1, .05);
    furthest = Math.max(furthest, Math.hypot(sheep.position.x - start.x, sheep.position.z - start.z));
    assert.deepEqual(game.tutorial.target, target);
  }
  assert.ok(furthest > .1 && furthest <= .51, 'the sheep grazes inside its opening patch');
  game.dogCamera = { yaw: Math.PI };
  tick(game);
  assert.equal(game.tutorial.key, '', 'do not highlight forward movement with the camera facing away');
  assert.equal(game.flow.state, 'playing');
  assert.equal(game.flow.timeLeft, null);
  assert.deepEqual(ended, []);

  game.dogCamera.yaw = 0;
  winWithForwardOnly(game, .05);
});

test('slow reading leaves time to bark and follow the sheep straight into the pen', () => {
  const game = startTutorial();
  const sheep = game.sheep.list[0];
  const { tutorial } = game;
  advance(game, 25);
  assert.deepEqual(tutorial.target, { kind: 'approach', x: 0, z: 15 });
  stopAtPawPrint(game, DT);

  const position = sheep.position.clone();
  for (let second = 0; second < 60; second++) {
    advance(game, 1);
    assert.equal(tutorial.key, 'bark');
    assert.ok(sheep.behavior.vigilance > .1, 'the sheep looks up during the bark lesson');
    const yaw = sheep.model.rotation.y + sheep.model.userData.head.rotation.y;
    const toDog = Math.atan2(game.dog.position.x - sheep.position.x, game.dog.position.z - sheep.position.z);
    assert.ok(Math.cos(yaw - toDog) > .95, 'the dog can see the sheep looking back');
    assert.ok(sheep.position.distanceTo(position) <= .1, 'the sheep stands still while the player reads the bark hint');
  }

  fullBark(game, DT);
  const feedback = tutorial.hint;
  assert.equal(tutorial.key, '');
  advance(game, 1.3);
  assert.equal(tutorial.hint, feedback);
  advance(game, .2);
  assert.equal(tutorial.key, 'move');
  assert.equal(tutorial.target?.kind, 'gate');
  advance(game, 4);
  assert.equal(tutorial.target?.kind, 'gate', 'carryover idle time must not skip the follow instruction');
  advance(game, 1.3);
  assert.equal(tutorial.target?.kind, 'behind', 'remind the player after waiting in the herd lesson');
  game.input.move.y = 1;
  tick(game);
  assert.equal(tutorial.target?.kind, 'behind', 'keep the reminder while the dog is still far away');
  winWithForwardOnly(game, DT);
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

test('an opening tap preserves the movement hint, but a bark the sheep hears can skip it', () => {
  const game = startTutorial();
  const { tutorial } = game;
  const target = { ...tutorial.target };
  const barks = [];
  const heard = [];
  game.events.on('dog:bark', ({ stage }) => barks.push(stage));
  game.events.on('sheep:heard-bark', ({ id }) => heard.push(id));

  game.input.down = action => action === 'bark';
  tick(game);
  game.input.down = () => false;
  for (let frame = 0; frame < 30; frame++) {
    tick(game);
    assert.equal(tutorial.step, 'approach');
    assert.equal(tutorial.key, 'move');
    assert.deepEqual(tutorial.target, target);
  }
  assert.deepEqual(barks, [0]);
  assert.deepEqual(heard, []);

  fullBark(game, DT);
  assert.deepEqual(barks, [0, BARK_MAX_STAGE]);
  assert.deepEqual(heard, [game.sheep.list[0].id]);
  assert.equal(tutorial.moved, false);
});

test('leaving the paw print cancels the bark lesson and releases the sheep from watching', () => {
  const game = startTutorial();
  const { tutorial } = game;
  const target = { ...tutorial.target };
  stopAtPawPrint(game, DT);
  assert.equal(tutorial.watching, true);

  game.input.move.x = 1;
  advance(game, 1);
  assert.equal(tutorial.step, 'approach');
  assert.equal(tutorial.key, 'move');
  assert.deepEqual(tutorial.target, target);
  assert.equal(tutorial.watching, false);
});

test('returning to the paw print after driving the sheep does not restart the bark lesson', () => {
  const game = startTutorial();
  const { tutorial } = game;
  const target = { ...tutorial.target };
  game.input.move.y = 1;
  advance(game, 2.15);
  assert.equal(tutorial.step, 'herd');

  game.input.move.y = -1;
  advance(game, 1.1);
  game.input.move.y = 0;
  for (let frame = 0; frame < 2 / DT; frame++) {
    tick(game);
    assert.equal(tutorial.step, 'herd');
    assert.equal(tutorial.watching, false);
  }
  assert.ok(Math.hypot(game.dog.position.x - target.x, game.dog.position.z - target.z) <= tutorial.stanceRadius);
  assert.equal(tutorial.barked, false);
});

test('the opening ring stays put even on a detour, and an overshoot gets a backward hint', () => {
  const game = startTutorial();
  const { tutorial } = game;
  const target = { ...tutorial.target };
  game.input.move.x = 1;
  advance(game, 2.6);
  game.input.move.x = 0;
  game.input.move.y = 1;
  advance(game, 3.2);
  game.input.move.y = 0;
  advance(game, 1.2);
  assert.deepEqual(tutorial.target, target);

  resetWorld(game);
  game.input.move.y = 1;
  advance(game, 1.3);
  game.input.move.y = 0;
  advance(game, 5.5);
  assert.ok(game.dog.position.z < target.z - tutorial.stanceRadius);
  assert.match(tutorial.hint, / S /);
  game.input.move.y = -1;
  advance(game, .33);
  game.input.move.y = 0;
  advance(game, .7);
  assert.equal(tutorial.step, 'bark');
});

test('a weak bark near the sheep can be retried', () => {
  const game = startTutorial();
  const sheep = game.sheep.list[0];
  const { tutorial } = game;
  const dt = .05;
  const heard = [];
  game.events.on('dog:bark', ({ stage, pos }) => {
    heard.push({ stage, distance: sheep.position.distanceTo(pos) });
  });

  stopAtPawPrint(game, dt);
  game.input.down = action => action === 'bark';
  tick(game, dt);
  game.input.down = () => false;
  tick(game, dt);

  assert.equal(heard[0].stage, 0);
  assert.ok(heard[0].distance > barkProfile(0).range && heard[0].distance < barkProfile(BARK_MAX_STAGE).range);
  assert.equal(tutorial.step, 'bark');
  assert.equal(tutorial.barked, false);

  fullBark(game, dt);
  assert.deepEqual(heard.map(({ stage }) => stage), [0, BARK_MAX_STAGE]);
});

test('the lesson waits before correcting a wrong stance and suggests driving along a wall', () => {
  const game = startTutorial();
  const sheep = game.sheep.list[0];
  const { tutorial } = game;
  const dt = .05;
  stopAtPawPrint(game, dt);
  fullBark(game, dt);
  advance(game, 1.6, dt);

  // Start on the gate side with enough space that ordinary pressure cannot move the sheep.
  const gate = game.pen.position;
  const { x, z } = sheep.position;
  game.dog.position.set(x + (gate.x - x) * 2, game.dog.position.y, z + (gate.z - z) * 2);
  advance(game, .8, dt);
  assert.notEqual(tutorial.target?.kind, 'behind');
  advance(game, .3, dt);
  assert.equal(tutorial.key, 'move');
  assert.equal(tutorial.target.kind, 'behind');
  const offset = (target) => (target.x - sheep.position.x) * (sheep.position.x - gate.x) +
    (target.z - sheep.position.z) * (sheep.position.z - gate.z);
  assert.ok(offset(game.dog.position) < 0 && offset(tutorial.target) > 0);

  // At the perimeter the intended spot can be inside the sheep itself.
  sheep.position.set(0, 0, 27.65);
  game.dog.position.set(0, .7, 21);
  tutorial.update(dt);
  assert.equal(tutorial.target, null);
  assert.equal(tutorial.key, 'move');
  assert.match(tutorial.hint, /沿墙/);
});
