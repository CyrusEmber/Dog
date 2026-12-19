import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createRandom } from '../src/core/random.js';
import { generateVariant, generateBodyWidth } from '../src/entities/sheep-model.js';
import { getLevel, parseLevel } from '../src/game/level-loader.js';
import { campaignNames } from '../src/game/campaign.js';
import { createPartyRound } from '../src/game/party.js';
import { worldHash } from '../src/net/interpolation.js';
import { getFieldBounds } from '../src/world/field.js';
import { createLevelRandom, resolveLevelSeed } from '../src/world/level-random.js';
import { createProps } from '../src/world/props.js';
import { GATE_POST_WIDTH, sampleSheepScale, sheepContactBody, sheepSize } from '../src/world/sheep-size.js';
import { createGame, installDocument, removeDocument, tick } from './game-harness.js';

before(installDocument);
after(removeDocument);

const ranges = { lamb: [.55, .70], small: [.85, .94], medium: [.95, 1.05], large: [1.06, 1.15] };
const counts = entries => Object.fromEntries(Object.keys(ranges).map(sizeClass =>
  [sizeClass, entries.filter(entry => entry.sizeClass === sizeClass).length]));
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);

function start(level) {
  const game = createGame(level.sheep, {
    level, dogStart: level.dogStart, useTerrain: true, seed: resolveLevelSeed(level), fieldBounds: getFieldBounds(level)
  });
  game.props = createProps(game, level);
  return game;
}

test('formal campaign flocks intersperse size classes in the correct proportions', () => {
  const expected = [
    { lamb: 2, small: 3, medium: 7, large: 3 },
    { lamb: 2, small: 3, medium: 7, large: 3 },
    { lamb: 2, small: 4, medium: 10, large: 4 },
    { lamb: 3, small: 4, medium: 9, large: 4 },
    { lamb: 3, small: 5, medium: 12, large: 5 }
  ];
  for (const [i, name] of campaignNames.entries()) {
    const { sheep } = getLevel(name);
    assert.deepEqual(counts(sheep), expected[i]);
    for (const animal of sheep.filter(entry => entry.sizeClass === 'lamb')) {
      assert(sheep.some(other => other.team === animal.team && other.sizeClass !== 'lamb' &&
        Math.hypot(other.pos[0] - animal.pos[0], other.pos[1] - animal.pos[1]) < 3));
    }
  }
  const colors = getLevel('party-colors').sheep;
  for (const team of ['red', 'blue']) {
    assert.deepEqual(counts(colors.filter(entry => entry.team === team)), { lamb: 1, small: 2, medium: 5, large: 2 });
  }
});

test('seeded campaign sizes reach the model, collision footprint and matching online world hash', () => {
  for (const name of campaignNames) {
    const level = getLevel(name);
    const host = start(level);
    const guest = start(parseLevel(JSON.stringify(level)));
    assert.equal(worldHash(host), worldHash(guest));
    const { sheepScale } = sheepSize(level);
    const streams = createLevelRandom(resolveLevelSeed(level), level.sheep.length).sheep;
    for (const [i, animal] of host.sheep.list.entries()) {
      const entry = level.sheep[i];
      const { model } = animal;
      const rng = streams[i];
      const variant = generateVariant(rng, level, entry);
      assert.equal(animal.behaviorSeed, rng.fork().seed);
      assert.equal(animal.animationSeed, rng.fork().seed);
      const bodyWidth = generateBodyWidth(rng.fork());
      const [min, max] = ranges[entry.sizeClass];
      assert(variant.scale >= min * sheepScale && variant.scale <= max * sheepScale);
      close(model.scale.y, variant.scale);
      close(model.userData.wool.scale.x, bodyWidth);
      assert.deepEqual(model.userData.contactBody, sheepContactBody(variant.scale, bodyWidth));
      close(model.userData.footprint.height, guest.sheep.list[i].model.userData.footprint.height);
      const gate = host.pen.forSheep?.(animal) ?? host.pen;
      assert(gate.layout.width - GATE_POST_WIDTH > model.userData.contactBody.side * 2);
    }
  }
});

test('campaign size sampling consumes one draw and the old size-class intervals remain available to other levels', () => {
  const legacy = { sheepScale: 1.75, sizeVariation: .12 };
  const expected = { lamb: [.54, .66], small: [.88, .97], medium: [.97, 1.06], large: [1.06, 1.12] };
  const campaign = getLevel('party-meadow');
  for (const [sizeClass, [min, max]] of Object.entries(expected)) {
    const rng = createRandom(31);
    const control = createRandom(31);
    close(sampleSheepScale(rng, legacy, { sizeClass }), legacy.sheepScale * control.range(min, max));
    assert.equal(rng(), control());
    const profiled = createRandom(31);
    sampleSheepScale(profiled, campaign, { sizeClass });
    const oneDraw = createRandom(31);
    oneDraw();
    assert.equal(profiled(), oneDraw());
    const uniform = { ...campaign, sizeVariation: 0 };
    close(sampleSheepScale(createRandom(31), uniform, { sizeClass }), sizeClass === 'lamb' ? .6 : 1);
  }
  assert.deepEqual(sheepSize(), { sheepScale: 1, sizeVariation: .08 });
  assert.equal(getLevel('tutorial-01').sheepSizeProfile, undefined);
  assert.equal(getLevel('pasture-c').sheepSizeProfile, undefined);
});

test('a mixed-size flock moves through the campaign narrow gate and clears its entrance', () => {
  const source = getLevel('party-narrow');
  const sheep = ['large', 'lamb', 'small', 'medium', 'large', 'lamb'].map((sizeClass, i) => ({
    pos: [0, -.25 - i * 2.6], sizeClass, personality: 'normal'
  }));
  const level = { ...source, sheep, pen: { ...source.pen, pos: [0, 0, 0], rotation: 0 }, dogStart: [0, -17] };
  const game = start(level);
  game.party = createPartyRound(game, level);
  assert.equal(game.pen.layout.width, 2.2);
  for (const animal of game.sheep.list) animal.model.rotation.y = 0;
  game.input.sprint = true;
  let held = false;
  game.input.down = key => key === 'bark' && held;
  for (let i = 0; i < 800 && game.flow.state === 'playing'; i++) {
    const tail = Math.min(...game.sheep.list.filter(animal => animal.state !== 'penned').map(animal => animal.position.z));
    game.input.move.y = game.dog.position.z < Math.min(-6, tail - 4) ? -1 : 0;
    held = i % 14 < 13;
    tick(game, .05);
  }
  assert.equal(game.flow.state, 'victory');
  for (let i = 0; i < 240; i++) tick(game, .05);
  assert(game.sheep.list.every(animal => animal.position.z > 3.35));
});
