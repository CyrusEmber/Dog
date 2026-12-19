import { menuUrl, levelUrl } from '../game/route.js';
import { completeCampaignStage } from '../game/campaign-progress.js';
import { tutorialResult } from '../game/tutorial-result.js';
import { icon, meadow } from './result-art.js';

function renderStats(panel, scores) {
  const players = scores?.players ?? [];
  const solo = players.length === 1;
  panel.open = false;
  panel.hidden = !players.length;
  const summary = panel.querySelector('summary');
  summary.textContent = solo ? '本局表现' : '队员表现';
  const rows = players.map(player => {
    const row = document.createElement('section');
    const award = scores.awards.find(item => item.name === player.name);
    if (!solo) {
      const label = document.createElement('strong');
      label.textContent = [player.name, award?.title].filter(Boolean).join(' · ');
      row.append(label);
    }
    const metrics = [['入圈贡献', player.penned], ['吠叫', player.barks], ['受惊', player.startles],
      ['冲刺', player.sprint.toFixed(1) + ' 秒']];
    if (!solo) metrics.push(['相撞', player.collisions]);
    for (const [key, value] of metrics) {
      const stat = document.createElement('span');
      const number = document.createElement('b');
      number.textContent = value;
      stat.append(number, key);
      row.append(stat);
    }
    return row;
  });
  panel.querySelector('div').replaceChildren(...rows);
  if (players.length && !solo) panel.open = true;
}

export function createGameOverUI(context) {
  const { tutorial, events, network } = context;
  const overlay = document.createElement('dialog');
  overlay.setAttribute('aria-labelledby', 'game-over-title');
  overlay.id = 'game-over';
  overlay.innerHTML = `
    ${meadow}
    <div class="result-body">
      <div class="result-location"></div>
      <h1 id="game-over-title"></h1>
      <div id="game-over-summary">
        <div>${icon('sheep')}<span>已归圈</span><b></b></div>
        <div>${icon('clock')}<span>用时</span><b></b></div>
      </div>
      <p class="result-tip"></p>
      <ul id="game-over-awards" aria-label="本局荣誉"></ul>
      <details class="result-stats">
        <summary>本局表现</summary>
        <div></div>
        <small>羊入圈前 5 秒内参与驱赶的牧羊犬都能获得贡献。</small>
      </details>
      <div class="result-actions">
        <button type="button" id="btn-restart">${icon('again')}<span></span></button>
        ${context.challenge ? `<button type="button" id="btn-shuffle">${icon('shuffle')}换一局</button>` : ''}
        <button type="button" id="btn-next"><span></span>${icon('next')}</button>
      </div>
      <button type="button" id="btn-return-levels">返回选关</button>
    </div>`;
  overlay.addEventListener('cancel', event => event.preventDefault());
  const finish = document.createElement('button');
  finish.type = 'button';
  finish.id = 'pasture-finish';
  finish.hidden = true;
  finish.innerHTML = '<strong>全部归圈！</strong><span>查看成绩　›</span>';
  document.body.append(overlay, finish);
  const title = overlay.querySelector('#game-over-title');
  const [count, time] = overlay.querySelectorAll('#game-over-summary b');
  const tip = overlay.querySelector('.result-tip');
  const awards = overlay.querySelector('#game-over-awards');
  const stats = overlay.querySelector('.result-stats');
  const restart = overlay.querySelector('#btn-restart');
  const next = overlay.querySelector('#btn-next');
  const back = overlay.querySelector('#btn-return-levels');
  if (context.campaignStage || network) back.textContent = '返回模式';
  restart.onclick = () => network ? network.restart() : context.resetWorld();
  if (context.challenge) overlay.querySelector('#btn-shuffle').onclick = context.challenge.shuffle;
  next.onclick = () => {
    const url = levelUrl(location.href, context.nextLevel);
    if (tutorial) url.searchParams.delete('coop');
    if (context.campaignStage) url.searchParams.set('campaign', '1');
    location.assign(url);
  };
  back.onclick = () => {
    if (network) {
      network.close();
      location.replace('/?menu=mode');
    } else location.replace(menuUrl(location.href, context.campaignStage ? 'mode' : 'levels'));
  };

  let celebration;
  function dismissFinish() {
    clearTimeout(celebration);
    context.celebrating = false;
    finish.hidden = true;
  }
  function reveal() {
    dismissFinish();
    overlay.showModal();
    overlay.scrollTop = 0;
    const primary = next.hidden ? restart.disabled ? back : restart : next;
    primary.focus({ preventScroll: true });
  }
  finish.onclick = reveal;
  window.addEventListener('keydown', event => {
    if (context.celebrating && !event.repeat && ['Enter', 'Space', 'Escape'].includes(event.code)) {
      event.preventDefault();
      reveal();
    }
  });

  events.on('game:end', data => {
    if (context.celebrating || overlay.open) return;
    if (context.settings?.panel.open) context.settings.panel.close();
    const won = data.result === 'victory';
    const lesson = won && tutorial ? tutorialResult(tutorial) : null;
    if (won && context.campaignStage) completeCampaignStage(context.campaignStage, lesson?.skills);
    context.input.setEnabled(false);
    const { sheepInPen, totalSheep } = context.flow.getState();
    const scores = tutorial ? null : data.scores ?? context.roundStats?.results(data.result, data.time);
    const solo = scores?.players.length === 1;
    overlay.classList.toggle('time-up', !won);
    overlay.querySelector('.result-location').textContent = lesson ? '牧羊课堂' : context.levelTitle || '自由牧场';
    title.textContent = lesson?.title ?? (won ? '放牧成功！' : '时间到');
    count.textContent = sheepInPen + ' / ' + totalSheep;
    time.parentElement.hidden = !Number.isFinite(data.time);
    time.textContent = Number.isFinite(data.time) ? data.time.toFixed(1) + ' 秒' : '';
    tip.textContent = lesson && tutorial.kind !== 'intro' ? lesson.summary
      : won ? '' : '还有 ' + (totalSheep - sheepInPen) + ' 只羊在圈外，再试一次吧！';
    tip.hidden = !tip.textContent;
    const honors = lesson?.skills ?? scores?.team ?? [];
    awards.hidden = !honors.length;
    awards.replaceChildren(...honors.map((name, index) => {
      const badge = document.createElement('li');
      badge.style.setProperty('--order', index);
      badge.innerHTML = icon(name);
      badge.append(solo && name === '高效团队' ? '高效牧羊' : name);
      return badge;
    }));
    renderStats(stats, scores);
    restart.disabled = !!network && !network.host;
    restart.querySelector('span').textContent = restart.disabled ? '等待房主' : lesson ? '再练一次'
      : context.challenge ? '原局重试' : won ? '再玩一次' : '重试';
    next.hidden = !won || !context.nextLevel;
    next.querySelector('span').textContent = lesson?.next ?? '下一关';
    if (!won) return reveal();

    // Victory and input lock are immediate. Only the modal waits for the
    // last crossing, so the final tally and the dog's celebration stay visible.
    context.celebrating = true;
    finish.hidden = false;
    celebration = setTimeout(reveal, matchMedia('(prefers-reduced-motion: reduce)').matches ? 550 : 1500);
  });

  events.on('game:reset', () => {
    dismissFinish();
    if (overlay.open) overlay.close();
    context.input.setEnabled(true);
  });

  return { overlay };
}
