import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Vector3 } from 'three';
import { BARK_MAX_STAGE } from '../src/entities/bark.js';
import { createPastureFeedback, ENTRY_WINDOW } from '../src/game/pasture-feedback.js';
import { captureWorldSpawn, resetWorld } from '../src/game/reset.js';
import { createGrazingMap } from '../src/world/meadow.js';
import { createGame, DT, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

function observe(game) {
  const feedback = createPastureFeedback(game);
  const cues = [];
  for (const type of ['bite', 'alert', 'fright', 'entry']) {
    game.events.on(`pasture:${type}`, data => cues.push({ ...data, type }));
  }
  return {
    cues,
    feedback,
    frame(dt = DT) {
      tick(game, dt);
      feedback.update(dt);
    }
  };
}

test('grazing map only reports a bite when cells lose grass, then rearms after reset', () => {
  const grazing = createGrazingMap({ minX: -2, maxX: 2, minZ: -2, maxZ: 2 });
  assert.equal(grazing.bite(8, 8), false);
  assert.equal(grazing.bite(0, 0), true);
  let exhausted = false;
  for (let i = 0; i < 255; i++) {
    if (!grazing.bite(0, 0)) { exhausted = true; break; }
  }
  assert.equal(exhausted, true);
  const version = grazing.texture.version;
  grazing.flush();
  assert.equal(grazing.texture.version, version + 1);
  assert.equal(grazing.bite(0, 0), false);
  grazing.flush();
  assert.equal(grazing.texture.version, version + 1);
  grazing.reset();
  assert(grazing.texture.image.data.every(value => value === 255));
  assert.equal(grazing.bite(0, 0), true);
});

for (const remote of [false, true]) {
  test(`animated mouth produces a verified grass bite in ${remote ? 'guest presentation' : 'host simulation'}`, () => {
    const game = createGame([{ pos: [0, 0] }]);
    const [sheep] = game.sheep.list;
    sheep.behavior.timeLeft = 20;
    const grazing = game.terrain.grazing;
    const bites = [];
    const mouth = sheep.model.userData.mouth;
    game.events.on('pasture:bite', data => {
      bites.push({ data, world: mouth.getWorldPosition(new Vector3()) });
    });
    const frame = remote ? () => game.sheep.presentRemote(DT) : () => tick(game);
    for (let i = 0; i < 120; i++) frame();
    assert(bites.length >= 1);
    assert(grazing.texture.image.data.some(value => value < 255));
    for (const { data, world } of bites) {
      assert.equal(data.id, sheep.id);
      assert.deepEqual(data.pos.toArray(), world.toArray());
    }
    if (bites.length > 1) assert.notEqual(bites[0].data.pos, bites[1].data.pos);

    // The mouth still passes the next bite phase, but the grass in the patch is depleted.
    grazing.texture.image.data.fill(0);
    const count = bites.length;
    const phase = sheep.grazeTime;
    for (let i = 0; i < 120; i++) frame();
    assert(sheep.grazeTime > phase + 1);
    assert.equal(bites.length, count);
    assert.equal(game.flow.state, 'playing');
    assert.equal(game.flow.sheepInPen, 0);
  });
}

test('a timid sheep first signals alert while approaching, then signals fright after the full bark', () => {
  const game = createGame([{ pos: [0, 0], personality: 'timid' }]);
  const [sheep] = game.sheep.list;
  sheep.behavior.timeLeft = 20;
  const { cues, frame } = observe(game);
  for (let i = 0; i <= 108; i++) {
    game.dog.position.set(0, 0, -15 + i * 2 * DT);
    frame();
  }
  assert.equal(sheep.state, 'alert');
  const emotions = () => cues.filter(cue => cue.type === 'alert' || cue.type === 'fright');
  assert.deepEqual(emotions().map(cue => [cue.type, cue.id]), [['alert', sheep.id]]);
  game.events.emit('dog:bark', { stage: BARK_MAX_STAGE, dogId: game.dog.id, pos: game.dog.position.clone() });
  for (let i = 0; i < 60 && !emotions().some(cue => cue.type === 'fright'); i++) frame();
  assert.deepEqual(emotions().map(cue => [cue.type, cue.id]), [['alert', sheep.id], ['fright', sheep.id]]);
  assert(sheep.state === 'flee' || sheep.barkJump > 0);
  for (let i = 0; i < 30; i++) frame();
  assert.equal(emotions().length, 2);
  assert.equal(game.flow.sheepInPen, 0);
});

test('simultaneous flock cues prioritize the closest fright and avoid repeated alert or paused cues', () => {
  const game = createGame([12, 5, 8, 30, 3].map(x => ({ pos: [x, 0] })));
  game.dog.position.set(0, 0, 0);
  const { cues, feedback } = observe(game);
  const sheep = game.sheep.list;
  feedback.update(DT);
  for (const animal of sheep) animal.state = 'alert';
  feedback.update(DT);
  feedback.update(DT);
  assert.deepEqual(cues.map(cue => [cue.type, cue.id]), [['alert', 4]]);
  for (const animal of sheep) animal.state = 'flee';
  feedback.update(DT);
  feedback.update(DT);
  for (const animal of sheep) animal.state = 'alert';
  feedback.update(DT);
  assert.deepEqual(cues.map(cue => [cue.type, cue.id]), [['alert', 4], ['fright', 4]]);

  for (const animal of sheep) animal.state = 'graze';
  feedback.update(DT);
  game.settings = { panel: { open: true } };
  sheep[2].state = 'alert';
  feedback.update(DT);
  game.settings.panel.open = false;
  feedback.update(DT);
  assert.equal(cues.length, 2);
});

test('a sheep near the second local dog can alert even when the first dog is far away', () => {
  const game = createGame([{ pos: [25, 0] }]);
  game.dog.position.set(0, 0, 0);
  game.gamepad = {};
  game.dogs = [game.dog, { position: new Vector3(26, 0, 0) }];
  const { feedback, cues } = observe(game);
  game.sheep.list[0].state = 'alert';
  feedback.update(DT);
  assert.deepEqual(cues.map(cue => cue.type), ['alert']);
});

test('real gate crossings update independent short streaks, victory, and feedback after world reset', () => {
  const sheep = ['red', 'blue', 'red', 'blue'].map((team, i) => ({ pos: [i * 3, -8], team }));
  const level = {
    sheep,
    pens: [{ pos: [-18, 0, 0], width: 4.6, rotation: 0, team: 'red' },
      { pos: [18, 0, 0], width: 4.6, rotation: 0, team: 'blue' }]
  };
  const game = createGame(sheep, { level, getHeightAt: () => 1.6 });
  captureWorldSpawn(game);
  const { cues, feedback } = observe(game);
  const entries = () => cues.filter(cue => cue.type === 'entry');
  const result = [];
  game.events.on('game:end', event => result.push(event.result));
  game.events.on('game:end', () => { game.celebrating = true; });
  function cross(id, team) {
    const animal = game.sheep.list[id];
    const gate = game.pen.forSheep({ team: team ?? animal.team });
    const [x, z] = gate.layout.toWorld(0, -0.1);
    animal.position.set(x, game.terrain.getHeightAt(x, z), z);
    game.sheep.moveContact(animal, ...gate.layout.toWorld(0, 0.2));
    feedback.update(DT);
  }
  cross(0, 'blue');
  assert.equal(entries().length, 0);
  assert.equal(game.flow.sheepInPen, 0);
  cross(0);
  cross(1);
  cross(2);
  feedback.update(DT);
  assert.equal(game.flow.sheepInPen, 3);
  assert.deepEqual(entries().map(cue => [cue.id, cue.count, cue.final]), [[0, 1, false], [1, 1, false], [2, 2, false]]);
  for (const cue of entries()) {
    const gate = game.pen.forSheep(game.sheep.list[cue.id]);
    assert.deepEqual(cue.pos.toArray(), [gate.position.x, 1.6, gate.position.z]);
  }
  feedback.update(ENTRY_WINDOW + DT);
  cross(3);
  assert.deepEqual(entries().map(cue => [cue.id, cue.count, cue.final]), [[0, 1, false], [1, 1, false], [2, 2, false], [3, 1, true]]);
  feedback.update(1);
  assert.equal(entries().length, 4);
  assert.equal(game.flow.state, 'victory');
  assert.equal(game.flow.sheepInPen, 4);
  assert.deepEqual(result, ['victory']);

  game.celebrating = false;
  resetWorld(game);
  assert.equal(game.flow.state, 'playing');
  assert.equal(game.flow.sheepInPen, 0);
  cross(0);
  assert.equal(game.flow.sheepInPen, 1);
  assert.deepEqual(entries().slice(-1).map(cue => [cue.id, cue.count, cue.final]), [[0, 1, false]]);
  assert.deepEqual(result, ['victory']);
});

test('only the last entry of a same-frame victory is marked final', () => {
  const game = createGame([{ pos: [-1, -1] }, { pos: [1, -1] }], {
    pen: { pos: [0, 0, 0], width: 4.6, rotation: 0 }
  });
  const { feedback, cues } = observe(game);
  game.events.on('game:end', () => { game.celebrating = true; });
  for (const animal of game.sheep.list) {
    game.sheep.moveContact(animal, animal.position.x, 0.15);
  }
  assert.equal(game.flow.state, 'victory');
  feedback.update(DT);
  assert.deepEqual(cues.filter(cue => cue.type === 'entry').map(cue => [cue.id, cue.count, cue.final]), [
    [0, 1, false], [1, 2, true]
  ]);
});
