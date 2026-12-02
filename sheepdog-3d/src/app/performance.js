export function createPerfMonitor(context) {
  const { params } = context;

  const state = { fps: 0, drawCalls: 0, triangles: 0 };
  window.__perf = state;

  let panel = null;
  if (params.debug) {
    panel = document.createElement('div');
    panel.style.cssText =
      'position:fixed;top:calc(94px + env(safe-area-inset-top, 0px));left:10px;background:rgba(0,0,0,.85);' +
      'color:#0f0;font:12px monospace;padding:8px 10px;pointer-events:none;white-space:pre;' +
      'border-radius:4px;line-height:1.5';
    document.body.appendChild(panel);
  }

  let ema = 0;

  return {
    update(dt) {
      ema = ema ? ema * 0.95 + dt * 0.05 : dt;
      const fps = ema > 0 ? Math.round(1 / ema) : 0;
      const r = context.render ? context.render.stats() : {};
      state.fps       = fps;
      state.drawCalls = r.calls || 0;
      state.triangles = r.tris || 0;
      if (panel) {
        const post = r.advanced ? 'HDR' : 'FWD';
        const shadow = r.softShadows ? 'PCSS' : 'PCF';
        panel.textContent =
          `FPS  ${fps}\nDraw ${state.drawCalls}\nTris ${(state.triangles / 1000).toFixed(1)}k\n${post} ${shadow}`;
      }
    }
  };
}
