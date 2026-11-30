export function createGameOverUI(context) {
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;top:0;left:0;width:100%;height:100%;' +
    'background:rgba(0,0,0,0.75);display:none;' +
    'justify-content:center;align-items:center;z-index:300';

  const panel = document.createElement('div');
  panel.style.cssText =
    'background:#fff;padding:40px 60px;border-radius:12px;text-align:center;' +
    'font-family:sans-serif;min-width:300px';

  overlay.appendChild(panel);
  document.body.appendChild(overlay);

  context.events.on('game:end', (data) => {
    overlay.style.display = 'flex';

    if (data.result === 'victory') {
      panel.innerHTML =
        `<h1 style="color:#4caf50;margin:0 0 12px">🎉 Victory!</h1>` +
        `<p style="font-size:20px;margin:0 0 24px">Time: ${data.time.toFixed(1)} s</p>` +
        `<button id="btn-restart" style="padding:10px 32px;font-size:16px;cursor:pointer">Play Again</button>`;
    } else {
      const { sheepInPen, totalSheep } = context.flow.getState();
      panel.innerHTML =
        `<h1 style="color:#f44336;margin:0 0 12px">⏰ Time's Up!</h1>` +
        `<p style="font-size:20px;margin:0 0 24px">Sheep in pen: ${sheepInPen} / ${totalSheep}</p>` +
        `<button id="btn-restart" style="padding:10px 32px;font-size:16px;cursor:pointer">Retry</button>`;
    }

    document.getElementById('btn-restart').onclick = () => location.reload();
  });

  return { overlay };
}
