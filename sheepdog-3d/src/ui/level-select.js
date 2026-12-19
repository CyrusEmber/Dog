import defaultCover from '../assets/menu/default.webp';
import testCover from '../assets/menu/test.webp';
import { createLevelPreview } from './level-preview.js';
import { campaignPath, LESSONS, CAMPAIGN } from '../game/campaign.js';
import { createChallengeLayout } from '../game/challenge-layout.js';
import { challengeSeed, challengeTerrain } from '../game/route.js';
import { getCampaignReviewStages, readCampaignProgress } from '../game/campaign-progress.js';
import './campaign-menu.css';

const PRESET_CARDS = new Map([
  ['default', { cover: defaultCover }],
  ['test', { title: '测试草场', cover: testCover }]
]);

function createLevelCard(name, label, level, onSelect, trial) {
  const params = new URLSearchParams(location.search);
  const layoutSeed = challengeSeed(name, params);
  const preview = createChallengeLayout(name, level, layoutSeed, challengeTerrain(params));
  const preset = PRESET_CARDS.get(name);
  const cover = preset ? document.createElement('img') : createLevelPreview(preview);
  cover.className = 'menu-level-cover';
  if (preset) {
    cover.src = preset.cover;
    cover.alt = '';
  }

  const title = document.createElement('b');
  title.textContent = preset?.title ?? label;
  const count = document.createElement('small');
  count.textContent = `${level.sheep.length} 只羊` + (layoutSeed === undefined ? '' : ' · 随机布局');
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
  card.addEventListener('click', () => onSelect(name, false, layoutSeed));
  return card;
}

function campaignTitle(name) {
  if (name === 'tutorial-01') return `第一课 · ${LESSONS[name].title}`;
  if (name === 'tutorial-02') return `第二课 · ${LESSONS[name].title}（示范）`;
  if (name === 'tutorial-02-mirror') return `第二课 · ${LESSONS[name].title}（独立验证）`;
  if (name === 'tutorial-03') return `第三课 · ${LESSONS[name].title}`;
  return CAMPAIGN[name]?.title ?? name;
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
  const campaign = root.querySelector('#menu-campaign');
  const campaignDialog = root.querySelector('#menu-campaign-dialog');
  const campaignContinue = root.querySelector('#menu-campaign-continue');
  const campaignComplete = root.querySelector('#menu-campaign-complete');
  const campaignReplay = root.querySelector('#menu-campaign-replay');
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
  campaign.addEventListener('click', () => {
    // Leaving the co-op level picker must also clear its URL mode before launch.
    if (activeScreen === 'levels') setScreen('mode', false);
    const progress = readCampaignProgress();
    if (!progress.completed.length) {
      onSelect(campaignPath[0], true);
      return;
    }

    const allCompleted = progress.completed.length === campaignPath.length;
    campaignContinue.hidden = allCompleted;
    campaignComplete.hidden = !allCompleted;
    campaignContinue.querySelector('small').textContent = campaignTitle(progress.resume);
    campaignContinue.onclick = () => onSelect(progress.resume, true);
    campaignReplay.replaceChildren();
    for (const name of getCampaignReviewStages(progress)) {
      const replay = document.createElement('button');
      replay.type = 'button';
      replay.className = 'menu-campaign-choice';
      const title = document.createElement('b');
      title.textContent = campaignTitle(name);
      const status = document.createElement('small');
      const skills = progress.skills[name] ?? [];
      if (!progress.completed.includes(name)) status.textContent = '未通关 · 补练';
      else if (skills.length) status.textContent = `已通关 · 已掌握：${skills.join('、')}`;
      else status.textContent = LESSONS[name] ? '已通关 · 暂无掌握记录' : '已通关';
      replay.append(title, status);
      replay.addEventListener('click', () => onSelect(name, true));
      campaignReplay.append(replay);
    }
    campaignDialog.showModal();
  });
  campaignDialog.addEventListener('close', () => campaign.focus({ preventScroll: true }));
  back.addEventListener('click', goBack);
  close.addEventListener('click', goBack);
  settings.addEventListener('click', () => onSettings(settings));
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.repeat || event.defaultPrevented || root.hidden || root.inert || campaignDialog.open) return;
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
