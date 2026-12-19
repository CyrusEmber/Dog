import assert from 'node:assert/strict';
import test from 'node:test';
import { createEventBus } from '../src/core/events.js';
import { createGameFlow } from '../src/game/flow.js';
import { challengeSeed, challengeTerrain, getMenuScreen, levelUrl, menuUrl, shouldStartGame } from '../src/game/route.js';

const ROOT = 'http://localhost:5173/';

test('a challenge link replays one layout without carrying it to the menu or next stage', () => {
  const url = levelUrl(ROOT + '?campaign=1&seed=42&weather=snow', 'party-meadow', 0);
  assert.equal(challengeSeed('party-meadow', url.searchParams), 0);
  assert.equal(challengeSeed('tutorial-01', url.searchParams), undefined);
  assert.equal(challengeSeed('local:party-meadow', url.searchParams), undefined);
  assert.equal(menuUrl(url, 'mode').searchParams.has('layout'), false);
  const next = levelUrl(url, 'party-narrow');
  assert.equal(next.searchParams.has('layout'), false);
  assert.equal(challengeSeed('party-narrow', next.searchParams), 42);
  assert.equal(next.searchParams.get('weather'), 'snow');
  assert.equal(next.searchParams.get('campaign'), '1');
  assert.ok(Number.isInteger(challengeSeed('party-meadow', new URLSearchParams())));
});

test('the title, mode and level picker routes keep the simulation asleep', () => {
  assert.equal(shouldStartGame(new URLSearchParams(), false), false);
  for (const screen of ['title', 'mode', 'levels']) {
    const url = menuUrl(ROOT + '?level=default&debug=1&preview=1&weather=rain&campaign=1', screen);
    assert.equal(getMenuScreen(url.searchParams), screen);
    assert.equal(shouldStartGame(url.searchParams, false), false);
    assert.equal(url.searchParams.has('level'), false);
    assert.equal(url.searchParams.has('campaign'), false);
    assert.equal(url.searchParams.has('preview'), false);
    assert.equal(url.searchParams.get('weather'), 'rain');
  }
  assert.equal(menuUrl(ROOT + '?menu=mode', 'title').href, ROOT);
});

test('formal challenges default to terrain B and terrain changes preserve the session route', () => {
  for (const query of ['', 'terrain=', 'terrain=unknown', 'terrain=C', 'terrain=b']) {
    assert.equal(challengeTerrain(new URLSearchParams(query)), 'b');
  }
  for (const tier of ['a', 'b', 'c']) {
    const url = levelUrl(ROOT + '?level=party-meadow&layout=42&coop=1&campaign=1&weather=snow',
      'party-meadow', 42, tier);
    assert.equal(challengeTerrain(url.searchParams), tier);
    assert.equal(challengeSeed('party-meadow', url.searchParams), 42);
    assert.equal(url.searchParams.get('coop'), '1');
    assert.equal(url.searchParams.get('campaign'), '1');
    assert.equal(url.searchParams.get('weather'), 'snow');

    const shuffled = levelUrl(url, 'party-meadow', 101);
    assert.equal(challengeTerrain(shuffled.searchParams), tier);
    assert.equal(challengeSeed('party-meadow', shuffled.searchParams), 101);
    const next = levelUrl(url, 'party-narrow');
    assert.equal(challengeTerrain(next.searchParams), tier);
    assert.equal(next.searchParams.has('layout'), false);
    assert.equal(challengeTerrain(menuUrl(url, 'levels').searchParams), tier);
  }
});

test('level selection keeps the exact saved name and the active debug overrides', () => {
  const name = '雨天 / A+B & 门#2? 50% 🚪';
  const url = levelUrl(ROOT + '?menu=levels&preview=1&seed=42&debug=1', name);
  assert.equal(shouldStartGame(url.searchParams, false), true);
  assert.equal(getMenuScreen(url.searchParams), null);
  assert.equal(url.searchParams.has('preview'), false);
  assert.equal(url.searchParams.get('level'), name);
  assert.equal(url.searchParams.get('seed'), '42');
  assert.equal(url.searchParams.get('debug'), '1');
});

test('explicit level, debug, test and valid preview URLs still launch directly', () => {
  for (const query of ['level=default', 'debug=1', 'test=1']) {
    assert.equal(shouldStartGame(new URLSearchParams(query), false), true);
  }
  const preview = new URLSearchParams('preview=1');
  assert.equal(shouldStartGame(preview, true), true);
  assert.equal(shouldStartGame(preview, false), false);
});

test('the first ending is final and freezes the clock and count', () => {
  for (const result of ['victory', 'defeat']) {
    const events = createEventBus();
    const flow = createGameFlow({ events, sheep: { list: [{}] } });
    const endings = [];
    events.on('game:end', ending => endings.push([ending.result, ending.time]));

    if (result === 'victory') events.emit('sheep:penned', {});
    else flow.update(180);
    const state = flow.getState();

    flow.update(1);
    events.emit('sheep:penned', {});
    assert.deepEqual(endings, [[result, result === 'victory' ? 0 : 180]]);
    assert.deepEqual(flow.getState(), state);
  }
});
