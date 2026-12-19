import { DAYLIGHT } from '../core/config.js';
import { levelUrl } from '../game/route.js';
import { icon } from './result-art.js';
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
  const volume = (value, initial) => Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : initial;
  let fov = Number(pick('fov'));
  if (!Number.isFinite(fov) || fov <= 0 || fov >= 180) fov = 75;
  else if (!query.has('fov')) fov = Math.max(50, Math.min(90, fov));
  const weather = pick('weather');
  const time = query.has('time') ? query.get('time') : saved.time;
  return {
    barkSound: saved.barkSound !== false,
    animalVolume: volume(saved.animalVolume, 85),
    cueVolume: volume(saved.cueVolume, 75),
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

export function createSettings(getSettings, { grass, onChange, onVisibilityChange, trial, pastureTrials, challenge, onRetry } = {}) {
  const appearance = grass?.appearance;
  const panel = document.createElement('dialog');
  panel.className = 'game-settings';
  panel.setAttribute('aria-labelledby', 'settings-title');
  const close = `<form method="dialog"><button id="btn-settings-close" autofocus>${challenge ? '继续游戏' : '关闭'}</button></form>`;
  panel.innerHTML = `
    <header><h2 id="settings-title">设置</h2>${challenge ? close : ''}</header>
    ${challenge ? `<section class="layout-options">
      <small>本局布局 #${challenge.seed}</small>
      <button type="button" data-retry>${icon('again')}原局重试</button>
      <button type="button" data-shuffle>${icon('shuffle')}换一局</button>
    </section>` : ''}
    ${challenge ? `<section class="terrain-options" aria-labelledby="terrain-title">
      <h3 id="terrain-title">岩石地形</h3>
      <div class="terrain-tiers" role="group" aria-labelledby="terrain-title">
        ${[['a', '轻度', '2 组'], ['b', '策略', '4 组'], ['c', '复杂', '6 组']].map(([tier, title, count]) =>
          `<button type="button" data-terrain="${tier}" aria-pressed="${challenge.terrain === tier}">
            <strong>${tier.toUpperCase()} ${title}</strong><small>${count}</small>
          </button>`).join('')}
      </div>
      <p>切档会重开本局，羊群起点不变。</p>
    </section>` : ''}
    <details class="control-guide">
      <summary>操作提示</summary>
      ${challenge ? '<p>小地图上，深色高岩需要绕行，浅色矮石可以冲刺跳过。</p>' : ''}
      <p>WASD 移动，按住 Shift 冲刺，空格跳跃。用鼠标或方向键调整视角。</p>
      <p>轻点 E 轻叫。等金环回满再轻叫，或直接按住 E 蓄力。蓄满自动大叫，提前松开可以控制距离。</p>
      <p>同屏 2P 用左摇杆移动，RT 冲刺，A 跳跃，B 吠叫。</p>
    </details>
    ${trial ? '<nav class="trial-links" aria-label="切换草场，重新开局"></nav>' : ''}
    <label><input type="checkbox" id="set-grain"> 后期特效</label>
    <label><input type="checkbox" id="set-bark-sound"> 吠叫音效</label>
    <label><span>羊群声音</span>
      <input type="range" id="animalVolume" min="0" max="100">
      <output for="animalVolume"></output>
    </label>
    <label><span>归圈提示</span>
      <input type="range" id="cueVolume" min="0" max="100">
      <output for="cueVolume"></output>
    </label>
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
    <details class="sound-credits">
      <summary>录音来源</summary>
      <p>牧羊犬轻叫取自 Vrymaa 的 <a href="https://freesound.org/people/Vrymaa/sounds/770029/" target="_blank" rel="noopener noreferrer">Animal - Dog bark 2</a>（CC0）。</p>
      <p>采食声取自 klankbeeld 的 <a href="https://freesound.org/people/klankbeeld/sounds/625479/" target="_blank" rel="noopener noreferrer">sheep eating close MONO 004.mp3</a>，按 <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> 授权。</p>
      <p>羊叫声取自 Sheyvan 的 <a href="https://freesound.org/people/Sheyvan/sounds/471162/" target="_blank" rel="noopener noreferrer">Sheep Bleating</a>（CC0）。录音均经剪辑、滤波与音量调整。</p>
    </details>
    ${challenge ? '' : close}
  `;

  document.body.appendChild(panel);
  if (challenge) {
    panel.querySelector('[data-retry]').onclick = () => {
      panel.close();
      onRetry();
    };
    panel.querySelector('[data-shuffle]').onclick = challenge.shuffle;
    for (const button of panel.querySelectorAll('[data-terrain]')) {
      button.onclick = () => challenge.changeTerrain(button.dataset.terrain);
    }
  }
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
  const volumes = ['animalVolume', 'cueVolume'].map(name => {
    const input = panel.querySelector('#' + name);
    const output = input.nextElementSibling;
    input.oninput = () => {
      output.value = input.value + '%';
      onChange?.(name, input.valueAsNumber);
    };
    input.onchange = () => saveSetting(name, input.valueAsNumber);
    return settings => {
      input.value = settings[name];
      output.value = input.value + '%';
    };
  });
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
      for (const refresh of volumes) refresh(settings);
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
