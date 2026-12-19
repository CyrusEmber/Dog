import { connectSession } from '../net/session.js';
import { getLevel, getLevelNames, getLevelTitle, importLevelFile } from '../game/level-loader.js';
import { parseParams } from '../core/config.js';
import { resolveLevelSeed } from '../world/level-random.js';
import { createChallengeLayout } from '../game/challenge-layout.js';
import { challengeSeed, challengeTerrain } from '../game/route.js';
import { readSettings } from './settings.js';

export async function showLobby() {
  document.getElementById('start-menu').hidden = true;
  const panel = document.createElement('section');
  panel.className = 'online-lobby';
  panel.innerHTML = `
    <h1>联机牧场</h1>
    <p role="status">正在连接…</p>
    <ul aria-label="房间玩家"></ul>
    <label>昵称 <input type="text" maxlength="20"></label>
    <label hidden>关卡 <select></select></label>
    <div id="lobby-level-import" hidden>
      <label>导入关卡 JSON <input type="file" accept=".json,application/json"></label>
      <a href="/editor.html" target="_blank" rel="noopener">房主关卡编辑器</a>
      <p role="status"></p>
    </div>
    <div>
      <button type="button" hidden>开始</button>
      <a href="/?menu=mode">返回模式</a>
    </div>
  `;
  document.body.appendChild(panel);
  const status = panel.querySelector('p');
  const list = panel.querySelector('ul');
  const start = panel.querySelector('button');
  const select = panel.querySelector('select');
  const label = select.closest('label');
  const nickname = panel.querySelector('input[type="text"]');
  const levelImport = panel.querySelector('#lobby-level-import');
  const levelFile = levelImport.querySelector('input');
  const importStatus = levelImport.querySelector('p');
  const params = new URLSearchParams(location.search);
  const relay = import.meta.env.DEV && params.get('relay');
  if (import.meta.env.DEV && !relay) {
    nickname.closest('label').hidden = true;
    try {
      const host = new URL(import.meta.env.VITE_ONLINE_HOST || 'http://localhost:8080');
      const response = await fetch(new URL('/health', host), { signal: AbortSignal.timeout(3000) });
      if (response.status !== 204) throw new Error();
      const lobby = new URL('/', host);
      lobby.search = params.toString();
      location.replace(lobby);
    } catch {
      status.textContent = '无法连接房主。请先运行 host.bat 开房，再从模式菜单进入联机。';
    }
    return;
  }
  nickname.value = params.get('name') ?? localStorage.getItem('sheepdog.online.name') ?? '';
  function refreshLevels(selected = select.value) {
    select.replaceChildren(...getLevelNames().map(name => new Option(getLevelTitle(name), name)));
    if ([...select.options].some(option => option.value === selected)) select.value = selected;
  }
  refreshLevels();
  let state;
  const session = connectSession({
    url: relay || `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/session`,
    name: nickname.value,
    async onLoad(match, network) {
      const { bootGame } = await import('../game.js');
      await bootGame({ level: match.level, seed: match.seed, time: match.settings.time,
        weather: match.settings.weather, network });
    },
    onStatus(next) {
      const same = state?.roster === next.roster;
      state = next;
      const hostLobby = next.id === 0 && next.phase === 'lobby';
      const playing = ['playing', 'victory', 'defeat'].includes(next.phase);
      const message = next.countdown ? `准备开始 · ${next.countdown}`
        : next.status || (next.phase === 'waiting' ? '正在等待玩家就绪' : '正在加载…');
      const notice = ['房主在后台，等待继续', '正在重新连接…', '重连超时', '房主已离开', '联机连接已关闭'].includes(next.status);
      panel.hidden = playing && !notice;
      nickname.closest('label').hidden = next.phase !== 'lobby';
      if (status.textContent !== message) status.textContent = message;
      label.hidden = !hostLobby;
      levelImport.hidden = !hostLobby;
      start.hidden = !hostLobby;
      start.disabled = next.roster.length < 2;
      if (same) return;
      list.replaceChildren(...next.roster.map(player => {
        const item = document.createElement('li');
        const detail = player.error ?? (player.ready ? '就绪' : player.online ? player.loading ?? '已连接' : '掉线');
        item.textContent = `${player.name}${player.id === 0 ? '（房主）' : ''} · ${detail}`;
        if (next.id === 0 && player.id !== 0 && ['loading', 'waiting'].includes(next.phase)) {
          const kick = document.createElement('button');
          kick.type = 'button';
          kick.textContent = '移除';
          kick.onclick = () => session.kick(player.id);
          item.append(kick);
        }
        return item;
      }));
    }
  });
  nickname.onchange = () => {
    localStorage.setItem('sheepdog.online.name', nickname.value);
    session.rename(nickname.value);
  };
  levelFile.onchange = async () => {
    const [file] = levelFile.files;
    if (!file) return;
    try {
      const json = await file.text();
      if (levelFile.files[0] !== file || levelImport.hidden) return;
      const name = importLevelFile(file.name, json);
      refreshLevels(name);
      importStatus.textContent = `已导入并选中「${name}」`;
    } catch (error) {
      if (levelFile.files[0] === file) importStatus.textContent = `导入失败：${error.message}`;
    } finally {
      if (levelFile.files[0] === file) levelFile.value = '';
    }
  };
  window.addEventListener('storage', () => { if (!levelImport.hidden) refreshLevels(); });
  start.onclick = () => {
    const level = getLevel(select.value);
    if (!level) return;
    try {
      // Send the finished layout once. Reconnecting clients must not roll again.
      const match = createChallengeLayout(select.value, level, challengeSeed(select.value, params), challengeTerrain(params));
      session.load(match, resolveLevelSeed(level), readSettings(parseParams()));
    } catch (error) {
      importStatus.textContent = error.message;
    }
  };
}
