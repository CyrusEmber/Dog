import assert from 'node:assert/strict';
import test from 'node:test';
import { createEventBus } from '../src/core/events.js';
import { createGameFlow } from '../src/game/flow.js';
import { getMenuScreen, levelUrl, menuUrl, shouldStartGame } from '../src/game/route.js';

const ROOT = 'http://localhost:5173/';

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
