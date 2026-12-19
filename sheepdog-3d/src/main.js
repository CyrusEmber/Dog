import { showFatalError } from './app/diagnostics.js';
import { parseParams } from './core/config.js';
import { getMenuScreen, levelUrl, menuUrl, shouldStartGame } from './game/route.js';
import { createStartMenu } from './ui/level-select.js';
import { createSettings, readSettings } from './ui/settings.js';

async function start() {
  const params = new URLSearchParams(location.search);
  if (params.get('online') === '1') {
    const { showLobby } = await import('./ui/lobby.js');
    await showLobby();
    return;
  }
  let hasPreview = false;
  if (params.has('preview') && !getMenuScreen(params)) {
    const { loadPreviewLevel } = await import('./game/level-loader.js');
    hasPreview = !!loadPreviewLevel();
  }

  if (shouldStartGame(params, hasPreview)) {
    document.getElementById('start-menu').hidden = true;
    const { bootGame } = await import('./game.js');
    await bootGame();
    return;
  }

  let settings;
  createStartMenu({
    screen: getMenuScreen(params) ?? 'title',
    localCoop: params.get('coop') === '1',
    onSelect(name, campaign = false, layoutSeed) {
      const url = levelUrl(location.href, name, layoutSeed);
      if (campaign) url.searchParams.set('campaign', '1');
      else url.searchParams.delete('campaign');
      location.assign(url);
    },
    onSettings(trigger) {
      settings ??= createSettings(() => readSettings(parseParams()));
      settings.open(trigger);
    },
    onScreenChange(screen, localCoop) {
      const url = menuUrl(location.href, screen);
      if (localCoop) url.searchParams.set('coop', '1');
      else url.searchParams.delete('coop');
      if (url.href !== location.href) history.replaceState(history.state, '', url);
    }
  });
}

start().catch(showFatalError);
