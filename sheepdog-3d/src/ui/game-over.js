import { menuUrl, levelUrl } from '../game/route.js';
import { completeCampaignStage } from '../game/campaign-progress.js';
import { tutorialResult } from '../game/tutorial-result.js';

export function createGameOverUI(context) {
  const { tutorial } = context;
  const overlay = document.createElement('dialog');
  overlay.setAttribute('aria-labelledby', 'game-over-title');
  overlay.style.cssText =
    'box-sizing:border-box;width:min(27rem,calc(100% - 2rem));padding:32px;' +
    'border:0;border-radius:12px;text-align:center;font-family:system-ui,sans-serif';
  overlay.id = 'game-over';
  overlay.innerHTML = `
    <style>
      #game-over::backdrop { background: rgba(0, 0, 0, .75); }
      #game-over h1 { margin: 0 0 12px; }
      #game-over p { margin: 0 0 24px; font-size: 20px; }
      #game-over button { padding: .6rem 1rem; font: inherit; cursor: pointer; }
      #game-over-awards { padding: 0; list-style: none; }
      #game-over-awards li { margin: .3rem 0; }
    </style>
    <h1 id="game-over-title"></h1>
    <p id="game-over-summary"></p>
    <ul id="game-over-awards" hidden></ul>
    <button type="button" id="btn-restart" autofocus></button>
    <button type="button" id="btn-next" hidden>下一关</button>
    <button type="button" id="btn-return-levels">返回选关</button>
  `;
  overlay.addEventListener('cancel', event => event.preventDefault());
  document.body.appendChild(overlay);

  const title = overlay.querySelector('#game-over-title');
  const summary = overlay.querySelector('#game-over-summary');
  const awards = overlay.querySelector('#game-over-awards');
  const restart = overlay.querySelector('#btn-restart');
  const next = overlay.querySelector('#btn-next');
  const back = overlay.querySelector('#btn-return-levels');
  if (tutorial) {
    overlay.classList.add('lesson-result');
    restart.autofocus = false;
    next.autofocus = true;
  }
  if (context.campaignStage) back.textContent = '返回模式';
  restart.onclick = () => context.network ? context.network.restart() : context.resetWorld();
  next.onclick = () => {
    const url = levelUrl(location.href, context.nextLevel);
    if (tutorial) url.searchParams.delete('coop');
    if (context.campaignStage) url.searchParams.set('campaign', '1');
    location.assign(url);
  };
  back.onclick = () => {
    if (context.network) {
      context.network.close();
      location.replace('/?menu=mode');
    } else location.replace(menuUrl(location.href, context.campaignStage ? 'mode' : 'levels'));
  };

  context.events.on('game:end', (data) => {
    const lessonResult = data.result === 'victory' && tutorial && tutorialResult(tutorial);
    if (data.result === 'victory' && context.campaignStage) {
      completeCampaignStage(context.campaignStage, lessonResult?.skills);
    }
    if (lessonResult) {
      title.textContent = lessonResult.title;
      summary.textContent = lessonResult.summary;
      restart.textContent = '再练一次';
      next.textContent = lessonResult.next;
      awards.hidden = !lessonResult.skills.length;
      awards.replaceChildren(...lessonResult.skills.map(skill => {
        const item = document.createElement('li');
        item.textContent = skill;
        return item;
      }));
    } else if (data.result === 'victory') {
      title.textContent = '挑战成功';
      title.style.color = '#328336';
      summary.textContent = `用时 ${data.time.toFixed(1)} 秒`;
      restart.textContent = '再玩一次';
    } else {
      const { sheepInPen, totalSheep } = context.flow.getState();
      title.textContent = '时间到';
      title.style.color = '#ca3028';
      summary.textContent = `已入圈 ${sheepInPen} / ${totalSheep} 只羊`;
      restart.textContent = '重试';
    }

    context.input.setEnabled(false);
    next.hidden = data.result !== 'victory' || !context.nextLevel;
    const scores = !tutorial && (data.scores ?? context.party?.results(data.result, data.time));
    if (!tutorial) {
      awards.replaceChildren();
      awards.hidden = !scores;
    }
    if (scores) {
      const results = scores.players.map(player => `${player.name} · 吠叫 ${player.barks} · 冲刺 ${player.sprint.toFixed(1)} 秒 · 受惊 ${player.startles} · 入圈 ${player.penned} · 相撞 ${player.collisions}`);
      for (const line of [...scores.team, ...scores.awards.map(winner => `${winner.name} · ${winner.title}`), ...results]) {
        const item = document.createElement('li');
        item.textContent = line;
        awards.append(item);
      }
    }
    if (context.network && !context.network.host) {
      restart.disabled = true;
      restart.textContent = '等待房主';
    }
    overlay.showModal();
    if (data.result === 'victory' && context.party && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      title.animate([{ transform: 'scale(.84)', opacity: .5 }, { transform: 'scale(1)', opacity: 1 }],
        { duration: 420, easing: 'ease-out' });
    }
  });

  context.events.on('game:reset', () => {
    if (overlay.open) overlay.close();
    context.input.setEnabled(true);
  });

  return { overlay };
}
