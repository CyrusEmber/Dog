import { getLevelNames, loadLevel } from '../game/level-loader.js';

export function createLevelSelect(context) {
  const overlay = document.createElement('div');
  overlay.style.cssText =
    'position:fixed;top:0;left:0;width:100%;height:100%;' +
    'background:rgba(0,0,0,0.88);display:flex;flex-direction:column;' +
    'justify-content:center;align-items:center;gap:24px;z-index:400;' +
    'font-family:sans-serif';

  const title = document.createElement('h1');
  title.textContent = '🐕 牧羊犬模拟器 3D';
  title.style.cssText = 'color:#fff;margin:0 0 8px;font-size:32px';
  overlay.appendChild(title);

  const grid = document.createElement('div');
  grid.style.cssText = 'display:flex;gap:20px;flex-wrap:wrap;justify-content:center';
  overlay.appendChild(grid);

  for (const name of getLevelNames()) {
    const data = loadLevel(name);
    const card = document.createElement('div');
    card.style.cssText =
      'background:#fff;border-radius:10px;padding:20px 28px;cursor:pointer;' +
      'min-width:160px;text-align:center;transition:transform 0.15s;' +
      'box-shadow:0 4px 16px rgba(0,0,0,0.4)';
    const caption = document.createElement('div');
    caption.style.cssText = 'font-size:18px;font-weight:bold;margin-bottom:8px';
    caption.textContent = name;
    const detail = document.createElement('div');
    detail.style.cssText = 'font-size:14px;color:#555';
    detail.textContent = data.sheep.length + ' 只羊';
    card.append(caption, detail);

    card.onmouseenter = () => { card.style.transform = 'scale(1.06)'; };
    card.onmouseleave = () => { card.style.transform = 'scale(1)'; };

    card.onclick = () => {
      if (name !== context.params.level) {
        const url = new URL(location.href);
        url.searchParams.delete('preview');
        url.searchParams.set('level', name);
        location.assign(url);
        return;
      }
      overlay.remove();
      context.events.emit('game:start', { level: name });
    };

    grid.appendChild(card);
  }

  document.body.appendChild(overlay);
  return { overlay };
}
