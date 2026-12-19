import { CAMPAIGN } from './campaign.js';

const MENU_SCREENS = ['title', 'mode', 'levels'];

export function getMenuScreen(params) {
  const screen = params.get('menu');
  return MENU_SCREENS.includes(screen) ? screen : null;
}

function isDebugLaunch(params) {
  return params.has('debug') || params.has('test');
}

export function shouldStartGame(params, hasPreview) {
  return !getMenuScreen(params) && (params.has('level') || hasPreview || isDebugLaunch(params));
}

// A shared URL reproduces the layout. Existing ?seed= replays stay deterministic.
export function challengeSeed(name, params) {
  if (!Object.hasOwn(CAMPAIGN, name)) return;
  for (const key of ['layout', 'seed']) {
    const value = Number.parseInt(params.get(key), 10);
    if (Number.isInteger(value)) return value >>> 0;
  }
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function challengeTerrain(params) {
  const tier = params.get('terrain');
  return tier === 'a' || tier === 'c' ? tier : 'b';
}

export function menuUrl(href, screen) {
  const url = new URL(href);
  const params = url.searchParams;
  params.delete('level');
  params.delete('layout');
  params.delete('campaign');
  params.delete('preview');
  if (screen === 'title' && !isDebugLaunch(params)) params.delete('menu');
  else params.set('menu', screen);
  return url;
}

export function levelUrl(href, name, layoutSeed, terrain) {
  const url = new URL(href);
  url.searchParams.delete('menu');
  url.searchParams.delete('preview');
  url.searchParams.set('level', name);
  if (layoutSeed === undefined) url.searchParams.delete('layout');
  else url.searchParams.set('layout', layoutSeed);
  if (terrain !== undefined) url.searchParams.set('terrain', terrain);
  return url;
}
