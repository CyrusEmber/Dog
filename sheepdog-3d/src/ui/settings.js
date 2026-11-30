import { setStopMotionEnabled } from '../render/stopmotion-material.js';

export function createSettings(context) {
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);' +
    'background:#fff;padding:28px 36px;border-radius:10px;display:none;' +
    'box-shadow:0 4px 24px rgba(0,0,0,0.45);font:16px sans-serif;z-index:200;min-width:300px';

  panel.innerHTML = `
    <h2 style="margin:0 0 20px;font-size:20px">⚙️ Settings</h2>
    <label style="display:block;margin-bottom:12px">
      <input type="checkbox" id="set-grain" checked> Grain effect
    </label>
    <label style="display:block;margin-bottom:12px">
      <input type="checkbox" id="set-stopmotion" checked> Stop-motion jitter
    </label>
    <label style="display:block;margin-bottom:16px">
      FOV: <input type="range" id="set-fov" min="50" max="90" value="${context.params.fov}" style="vertical-align:middle">
      <span id="fov-val">${context.params.fov}</span>°
    </label>
    <label style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
      <span style="min-width:60px">Weather</span>
      <select id="set-weather" style="flex:1;padding:4px 8px;font-size:15px;border-radius:4px;border:1px solid #ccc">
        <option value="clear">☀️ Clear</option>
        <option value="rain">🌧️ Rain</option>
        <option value="snow">❄️ Snow</option>
      </select>
    </label>
    <label style="display:flex;align-items:center;gap:10px;margin-bottom:20px">
      <span style="min-width:60px">Time</span>
      <select id="set-time" style="flex:1;padding:4px 8px;font-size:15px;border-radius:4px;border:1px solid #ccc">
        <option value="dawn">🌅 Dawn</option>
        <option value="morning">🌤️ Morning</option>
        <option value="noon">☀️ Noon</option>
        <option value="afternoon">🌇 Afternoon</option>
        <option value="dusk">🌆 Dusk</option>
        <option value="night">🌙 Night</option>
      </select>
    </label>
    <button id="btn-settings-close"
      style="padding:8px 24px;font-size:15px;cursor:pointer;border-radius:4px">Close</button>
  `;

  document.body.appendChild(panel);

  document.getElementById('set-grain').onchange = (e) => {
    context.render.setPostEnabled(e.target.checked);
  };

  document.getElementById('set-stopmotion').onchange = (e) => {
    setStopMotionEnabled(!!e.target.checked);
  };

  document.getElementById('set-fov').oninput = (e) => {
    const fov = parseInt(e.target.value);
    context.camera.fov = fov;
    context.camera.updateProjectionMatrix();
    document.getElementById('fov-val').textContent = fov;
  };

  const weatherSel = document.getElementById('set-weather');
  weatherSel.value = context.params.weather || 'clear';
  weatherSel.onchange = (e) => {
    if (context.weather) context.weather.setWeather(e.target.value);
  };

  const timeSel = document.getElementById('set-time');
  timeSel.value = context.params.time || 'noon';
  timeSel.onchange = (e) => {
    if (context.render) context.render.setTimeOfDay(e.target.value);
  };

  document.getElementById('btn-settings-close').onclick = () => {
    panel.style.display = 'none';
  };

  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    }
  });

  return { panel };
}
