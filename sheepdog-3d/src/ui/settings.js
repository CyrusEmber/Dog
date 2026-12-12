import { DAYLIGHT } from '../core/config.js';
import { levelUrl } from '../game/route.js';
import './settings.css';

const STORAGE_KEY = 'sheepdog.settings';
const WEATHER = ['clear', 'rain', 'snow', 'fog'];

function savedSettings() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

export function readSettings(params, search = location.search) {
  const query = new URLSearchParams(search);
  const saved = savedSettings();
  const pick = (name) => query.has(name) ? params[name] : saved[name] ?? params[name];
  let fov = Number(pick('fov'));
  if (!Number.isFinite(fov) || fov <= 0 || fov >= 180) fov = 75;
  else if (!query.has('fov')) fov = Math.max(50, Math.min(90, fov));
  const weather = pick('weather');
  const time = query.has('time') ? query.get('time') : saved.time;
  return {
    barkSound: saved.barkSound !== false,
    post: pick('post') === '0' ? '0' : '1',
    fov,
    weather: WEATHER.includes(weather) ? weather : 'clear',
    time: typeof time === 'string' && Object.hasOwn(DAYLIGHT, time) ? time : ''
  };
}

function saveSetting(name, value) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...savedSettings(), [name]: value }));
  } catch {
    // 游戏仍可使用当前会话已应用的设置。
  }

  const url = new URL(location.href);
  if (url.searchParams.has(name)) {
    url.searchParams.set(name, value);
    history.replaceState(history.state, '', url);
  }
}

export function createSettings(getSettings, { grass, onChange, onVisibilityChange, trial, pastureTrials } = {}) {
  const appearance = grass?.appearance;
  const panel = document.createElement('dialog');
  panel.className = 'game-settings';
  panel.setAttribute('aria-labelledby', 'settings-title');
  panel.innerHTML = `
    <h2 id="settings-title">设置</h2>
    ${trial ? '<nav class="trial-links" aria-label="切换草场，重新开局"></nav>' : ''}
    <label><input type="checkbox" id="set-grain"> 后期特效</label>
    <label><input type="checkbox" id="set-bark-sound"> 吠叫音效</label>
    <label>
      <span>视野</span>
      <input type="range" id="set-fov" min="50" max="90" step="any">
      <output id="fov-val" for="set-fov"></output>
    </label>
    <label>
      <span>天气</span>
      <select id="set-weather">
        <option value="clear">晴朗</option>
        <option value="rain">下雨</option>
        <option value="snow">下雪</option>
        <option value="fog">有雾</option>
      </select>
    </label>
    <label>
      <span>时段</span>
      <select id="set-time">
        <option value="">默认光照</option>
        <option value="dawn">黎明</option>
        <option value="morning">上午</option>
        <option value="noon">中午</option>
        <option value="afternoon">下午</option>
        <option value="dusk">黄昏</option>
        <option value="night">夜晚</option>
      </select>
    </label>
    ${appearance ? `
      <fieldset>
        <legend>草地</legend>
        <label><span>最矮草叶</span>
          <input type="range" id="set-grass-min" min="8" max="115" value="${Math.round(appearance.minHeight * 100)}">
          <output id="grass-min-val" for="set-grass-min"></output>
        </label>
        <label><span>最高草叶</span>
          <input type="range" id="set-grass-max" min="8" max="115" value="${Math.round(appearance.maxHeight * 100)}">
          <output id="grass-max-val" for="set-grass-max"></output>
        </label>
        <label><span>草根阴影</span>
          <input type="range" id="set-grass-shade" min="0" max="80" value="${Math.round(appearance.rootShade * 100)}">
          <output id="grass-shade-val" for="set-grass-shade"></output>
        </label>
        <label><span>雪天草白</span>
          <input type="range" id="set-grass-snow" min="0" max="100" value="${Math.round(appearance.snowWhiteness * 100)}">
          <output id="grass-snow-val" for="set-grass-snow"></output>
        </label>
        <label><span>草叶可视距离</span>
          <input type="range" id="set-grass-distance" min="20" max="70" value="${appearance.viewDistance}">
          <output id="grass-distance-val" for="set-grass-distance"></output>
        </label>
      </fieldset>
    ` : ''}
    <form method="dialog"><button id="btn-settings-close" autofocus>关闭</button></form>
  `;

  document.body.appendChild(panel);
  if (trial) {
    const nav = panel.querySelector('.trial-links');
    nav.textContent = '切换草场会重新开局';
    for (const { name, title, detail } of pastureTrials) {
      const link = document.createElement(name === trial.name ? 'span' : 'a');
      if (name === trial.name) link.setAttribute('aria-current', 'page');
      else link.href = levelUrl(location.href, name).href;
      link.textContent = `${title}　${detail}`;
      nav.append(link);
    }
  }
  const post = panel.querySelector('#set-grain');
  const barkSound = panel.querySelector('#set-bark-sound');
  const fov = panel.querySelector('#set-fov');
  const fovValue = panel.querySelector('#fov-val');
  const weather = panel.querySelector('#set-weather');
  const time = panel.querySelector('#set-time');

  function change(name, value) {
    onChange?.(name, value);
    saveSetting(name, value);
  }

  post.onchange = () => change('post', post.checked ? '1' : '0');
  barkSound.onchange = () => change('barkSound', barkSound.checked);
  weather.onchange = () => change('weather', weather.value);
  time.onchange = () => change('time', time.value);
  fov.oninput = () => {
    fovValue.value = `${fov.value}°`;
    onChange?.('fov', fov.valueAsNumber);
  };
  fov.onchange = () => saveSetting('fov', fov.valueAsNumber);

  if (appearance) {
    const minHeight = panel.querySelector('#set-grass-min');
    const maxHeight = panel.querySelector('#set-grass-max');
    const rootShade = panel.querySelector('#set-grass-shade');
    const snowWhiteness = panel.querySelector('#set-grass-snow');
    const viewDistance = panel.querySelector('#set-grass-distance');
    const minLabel = panel.querySelector('#grass-min-val');
    const maxLabel = panel.querySelector('#grass-max-val');
    const shadeLabel = panel.querySelector('#grass-shade-val');
    const snowLabel = panel.querySelector('#grass-snow-val');
    const distanceLabel = panel.querySelector('#grass-distance-val');

    function updateGrassLabels() {
      minLabel.value = `${minHeight.value} cm`;
      maxLabel.value = `${maxHeight.value} cm`;
      shadeLabel.value = `${rootShade.value}%`;
      snowLabel.value = `${snowWhiteness.value}%`;
      distanceLabel.value = `${viewDistance.value} m`;
    }

    function updateGrassAppearance() {
      grass.setAppearance({
        minHeight: minHeight.valueAsNumber / 100,
        maxHeight: maxHeight.valueAsNumber / 100,
        rootShade: rootShade.valueAsNumber / 100,
        snowWhiteness: snowWhiteness.valueAsNumber / 100,
        viewDistance: viewDistance.valueAsNumber
      });
      updateGrassLabels();
    }

    minHeight.oninput = () => {
      if (minHeight.valueAsNumber > maxHeight.valueAsNumber) maxHeight.value = minHeight.value;
      updateGrassAppearance();
    };
    maxHeight.oninput = () => {
      if (maxHeight.valueAsNumber < minHeight.valueAsNumber) minHeight.value = maxHeight.value;
      updateGrassAppearance();
    };
    rootShade.oninput = updateGrassAppearance;
    snowWhiteness.oninput = updateGrassAppearance;
    viewDistance.oninput = updateGrassAppearance;
    updateGrassLabels();
  }

  let trigger;
  panel.addEventListener('close', () => {
    if (panel.open) return;
    onVisibilityChange?.(false);
    if (document.activeElement === document.body || panel.contains(document.activeElement)) trigger?.focus();
  });

  return {
    panel,
    open(from) {
      if (panel.open) return;
      const settings = getSettings();
      post.checked = settings.post !== '0';
      barkSound.checked = settings.barkSound !== false;
      fov.min = Math.min(50, settings.fov);
      fov.max = Math.max(90, settings.fov);
      fov.value = settings.fov;
      fovValue.value = `${fov.value}°`;
      weather.value = settings.weather;
      time.value = settings.time;

      trigger = from;
      onVisibilityChange?.(true);
      panel.showModal();
    }
  };
}
