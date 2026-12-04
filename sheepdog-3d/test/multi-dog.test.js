import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Vector3 } from 'three';
import { getDogs } from '../src/entities/dogs.js';
import { createGame, DT, installDocument, removeDocument } from './game-harness.js';

before(installDocument);
after(removeDocument);

const fakeDog = (x, z, ridingSheep = null) => ({ position: new Vector3(x, 0, z), ridingSheep });

function run(game, frames) {
  for (let frame = 0; frame < frames; frame++) game.sheep.update(DT);
}

test('getDogs falls back to the single dog, ignores empty lists and drops missing dogs', () => {
  const dog = fakeDog(0, 0);
  assert.deepEqual(getDogs({ dog }), [dog]);
  assert.deepEqual(getDogs({ dog, dogs: [] }), [dog]);
  assert.deepEqual(getDogs({}), []);
  const other = fakeDog(1, 1);
  assert.deepEqual(getDogs({ dog, dogs: [other] }), [other]);
});

test('with two dogs the sheep flees the nearer one', async () => {
  const game = await createGame([{ pos: [0, 0] }]);
  const [sheep] = game.sheep.list;
  game.dogs = [fakeDog(0, 7.5), fakeDog(0, -5)];
  run(game, 15);
  assert.equal(sheep.state, 'yield');
  assert(sheep.position.z > 0.3, `sheep moved to z=${sheep.position.z}, toward the nearer dog`);
});

test('a dog riding the sheep is not a threat', async () => {
  const game = await createGame([{ pos: [0, 0] }]);
  const [sheep] = game.sheep.list;
  game.dogs = [fakeDog(0, -3, sheep), fakeDog(-30, -30)];
  run(game, 15);
  assert.notEqual(sheep.state, 'yield');
  assert.notEqual(sheep.state, 'flee');

  const walker = await createGame([{ pos: [0, 0] }]);
  walker.dogs = [fakeDog(0, -3), fakeDog(-30, -30)];
  run(walker, 15);
  assert.equal(walker.sheep.list[0].state, 'yield');
});

test('a second dog far away leaves the result identical to a single dog', async () => {
  const single = await createGame([{ pos: [0, 0] }, { pos: [3, 2] }, { pos: [-2, 4] }]);
  const double = await createGame([{ pos: [0, 0] }, { pos: [3, 2] }, { pos: [-2, 4] }]);
  single.dogs = [fakeDog(0, -5)];
  double.dogs = [fakeDog(0, -5), fakeDog(-60, -60)];
  run(single, 120);
  run(double, 120);
  single.sheep.list.forEach((sheep, id) => {
    assert.deepEqual(double.sheep.list[id].position.toArray(), sheep.position.toArray(), `sheep ${id}`);
    assert.equal(double.sheep.list[id].state, sheep.state, `sheep ${id} state`);
  });
});
