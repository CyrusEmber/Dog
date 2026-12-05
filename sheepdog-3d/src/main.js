import { showFatalError } from './app/diagnostics.js';
import { parseParams } from './core/config.js';
import { getMenuScreen, levelUrl, menuUrl, shouldStartGame } from './game/route.js';
import { createStartMenu } from './ui/level-select.js';
import { createSettings, readSettings } from './ui/settings.js';

async function start() {
  const params = new URLSearchParams(location.search);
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
    onSelect(name) {
      location.assign(levelUrl(location.href, name));
    },
    onSettings(trigger) {
      settings ??= createSettings(() => readSettings(parseParams()));
      settings.open(trigger);
    },
    onScreenChange(screen) {
      const url = menuUrl(location.href, screen);
      if (url.href !== location.href) history.replaceState(history.state, '', url);
    }
  });
}

start().catch(showFatalError);
