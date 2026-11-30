window.__frames = 0;
window.__ready = false;
window.__fatal = null;
window.__errors = [];

function showFatalError(msg) {
  window.__fatal = String(msg);
  console.error('[fatal] ' + msg);
  let el = document.getElementById('fatal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal';
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;padding:16px;background:#c00;color:#fff;font:14px monospace;z-index:9999';
    document.body.appendChild(el);
  }
  el.textContent = '牧羊犬 could not start: ' + msg;
}

window.addEventListener('error', (e) => {
  window.__errors.push(String(e.message));
});

{
  const _error = console.error.bind(console);
  console.error = (...args) => {
    try {
      window.__errors.push(
        args.map(a => (a && a.stack) || String(a)).join(' ').slice(0, 400)
      );
    } catch {}
    _error(...args);
  };
}

export { showFatalError };
