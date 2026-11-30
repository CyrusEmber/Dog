export function createHUD(context) {
  const el = document.createElement('div');
  el.style.cssText =
    'position:fixed;top:16px;right:16px;background:rgba(0,0,0,.7);' +
    'color:#fff;font:16px monospace;padding:8px 14px;border-radius:6px;pointer-events:none';
  document.body.appendChild(el);

  return {
    update() {
      const { timeLeft, sheepInPen, totalSheep } = context.flow.getState();
      el.textContent = `🕐 ${Math.ceil(timeLeft)}s   🐑 ${sheepInPen}/${totalSheep}`;
    }
  };
}
