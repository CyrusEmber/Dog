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

export function menuUrl(href, screen) {
  const url = new URL(href);
  const params = url.searchParams;
  params.delete('level');
  params.delete('campaign');
  params.delete('preview');
  if (screen === 'title' && !isDebugLaunch(params)) params.delete('menu');
  else params.set('menu', screen);
  return url;
}

export function levelUrl(href, name) {
  const url = new URL(href);
  url.searchParams.delete('menu');
  url.searchParams.delete('preview');
  url.searchParams.set('level', name);
  return url;
}
