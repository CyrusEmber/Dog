import { menuUrl } from '../game/route.js';

export function createGameOverUI(context) {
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
    </style>
    <h1 id="game-over-title"></h1>
    <p id="game-over-summary"></p>
    <button type="button" id="btn-restart" autofocus></button>
    <button type="button" id="btn-return-levels">返回选关</button>
  `;
  overlay.addEventListener('cancel', event => event.preventDefault());
  document.body.appendChild(overlay);

  const title = overlay.querySelector('#game-over-title');
  const summary = overlay.querySelector('#game-over-summary');
  const restart = overlay.querySelector('#btn-restart');
  restart.onclick = () => location.reload();
  overlay.querySelector('#btn-return-levels').onclick = () => location.replace(menuUrl(location.href, 'levels'));

  context.events.on('game:end', (data) => {
    if (data.result === 'victory') {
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
    overlay.showModal();
  });

  context.events.on('game:reset', () => {
    if (overlay.open) overlay.close();
    context.input.setEnabled(true);
  });

  return { overlay };
}
