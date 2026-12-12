import defaultCover from '../assets/menu/default.webp';
import testCover from '../assets/menu/test.webp';
import { createLevelPreview } from './level-preview.js';
import { campaignNames } from '../game/campaign.js';

const PRESET_CARDS = new Map([
  ['default', { cover: defaultCover }],
  ['test', { title: '测试草场', cover: testCover }]
]);

function createLevelCard(name, label, level, onSelect, trial) {
  const preset = PRESET_CARDS.get(name);
  const cover = preset ? document.createElement('img') : createLevelPreview(level);
  cover.className = 'menu-level-cover';
  if (preset) {
    cover.src = preset.cover;
    cover.alt = '';
  }

  const title = document.createElement('b');
  title.textContent = preset?.title ?? label;
  const count = document.createElement('small');
  count.textContent = `${level.sheep.length} 只羊`;
  const caption = document.createElement('span');
  caption.className = 'menu-level-caption';
  caption.append(title, count);
  if (trial) {
    const detail = document.createElement('small');
    detail.textContent = trial.detail;
    caption.classList.add('pasture-trial');
    caption.append(detail);
  }

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'menu-level-card';
  card.title = title.textContent;
  card.dataset.levelName = name;
  card.append(cover, caption);
  card.addEventListener('click', () => onSelect(name));
  return card;
}

export function createStartMenu({ onSelect, onSettings, onScreenChange, screen = 'title', localCoop = false }) {
  const root = document.getElementById('start-menu');
  const title = root.querySelector('#menu-title');
  const modes = root.querySelector('#menu-modes');
  const drawer = root.querySelector('#menu-levels');
  const start = root.querySelector('#menu-start');
  const custom = root.querySelector('#menu-custom');
  const coop = root.querySelector('#menu-coop');
  const online = root.querySelector('#menu-online');
  const levelTitle = root.querySelector('#menu-levels-title');
  const back = root.querySelector('#menu-back');
  const close = root.querySelector('#menu-levels-close');
  const settings = root.querySelector('#menu-settings');
  const total = root.querySelector('#menu-level-count');
  const grid = root.querySelector('#menu-level-grid');
  let activeScreen = 'title';
  let coopSelected = false;
  let levelRequest = 0;

  async function refreshLevels() {
    const request = ++levelRequest;
    if (!grid.childElementCount) total.textContent = '正在读取关卡…';
    try {
      const { getLevelNames, getLevel, getLevelTitle, pastureTrials } = await import('../game/level-loader.js');
      if (request !== levelRequest || activeScreen !== 'levels' || root.hidden) return;
      const focusedName = grid.contains(document.activeElement) ? document.activeElement.dataset.levelName : undefined;
      const scrollTop = grid.scrollTop;
      const cards = document.createDocumentFragment();
      let nextFocus = close;
      for (const name of getLevelNames()) {
        if (typeof name !== 'string' || !name.trim()) continue;
        const level = getLevel(name);
        if (!level) continue;
        const card = createLevelCard(name, getLevelTitle(name), level, onSelect, pastureTrials.find(t => t.name === name));
        cards.append(card);
        if (name === focusedName) nextFocus = card;
      }

      grid.replaceChildren(cards);
      grid.scrollTop = scrollTop;
      total.textContent = `${grid.childElementCount} 个关卡`;
      if (focusedName !== undefined && !root.inert) nextFocus.focus({ preventScroll: true });
    } catch (error) {
      if (request !== levelRequest || activeScreen !== 'levels' || root.hidden) return;
      total.textContent = '关卡读取失败';
      console.error('无法打开关卡列表', error);
    }
  }

  function setScreen(next, moveFocus = true, selectCoop = false) {
    activeScreen = next === 'mode' || next === 'levels' ? next : 'title';
    const atTitle = activeScreen === 'title';
    const levelsOpen = activeScreen === 'levels';
    coopSelected = levelsOpen && selectCoop;
    root.dataset.screen = activeScreen;
    if (moveFocus) delete root.dataset.intro;
    title.hidden = !atTitle;
    modes.hidden = atTitle;
    drawer.inert = !levelsOpen;
    custom.setAttribute('aria-expanded', String(levelsOpen && !coopSelected));
    coop.setAttribute('aria-expanded', String(coopSelected));
    levelTitle.textContent = coopSelected ? '选择双人关卡' : '选择关卡';
    if (levelsOpen) {
      grid.scrollTop = 0;
      refreshLevels();
    } else {
      // Clear previous buttons so a new visit cannot activate an old save while loading.
      grid.replaceChildren();
      total.textContent = '';
    }

    if (moveFocus && !root.inert) {
      const target = levelsOpen ? close : atTitle ? start : custom;
      target.focus({ preventScroll: levelsOpen });
      if (levelsOpen && root.scrollHeight > root.clientHeight) {
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    onScreenChange?.(activeScreen, coopSelected);
  }

  function goBack() {
    if (activeScreen === 'levels') setScreen('mode');
    else if (activeScreen === 'mode') setScreen('title');
  }

  start.addEventListener('click', () => setScreen('mode'));
  custom.addEventListener('click', () => setScreen(activeScreen === 'levels' && !coopSelected ? 'mode' : 'levels'));
  coop.addEventListener('click', () => setScreen(coopSelected ? 'mode' : 'levels', true, true));
  online.addEventListener('click', () => {
    const url = new URL(location.href);
    url.searchParams.delete('menu');
    url.searchParams.delete('coop');
    url.searchParams.set('online', '1');
    location.assign(url);
  });
  root.querySelector('#menu-campaign').addEventListener('click', () => onSelect(campaignNames[0]));
  back.addEventListener('click', goBack);
  close.addEventListener('click', goBack);
  settings.addEventListener('click', () => onSettings(settings));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || root.hidden || root.inert) return;
    if (activeScreen === 'title' || (event.target !== document.body && !root.contains(event.target))) return;
    event.preventDefault();
    goBack();
  });
  window.addEventListener('storage', () => {
    if (activeScreen === 'levels' && !root.hidden) refreshLevels();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && activeScreen === 'levels' && !root.hidden) refreshLevels();
  });

  setScreen(screen, screen !== 'title', localCoop);
  if (screen === 'title') {
    const revealTitle = () => {
      if (root.dataset.intro === 'pending') root.dataset.intro = 'ready';
    };
    start.addEventListener('focus', () => { delete root.dataset.intro; }, { once: true });
    const timeout = window.setTimeout(revealTitle, 650);
    root.querySelector('.menu-backdrop').decode().catch(() => {}).then(() => {
      window.clearTimeout(timeout);
      revealTitle();
    });
  }
}
