export function createSettings(context) {
  const grass = context.grass;
  const appearance = grass?.appearance;
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);' +
    'background:#fff;padding:28px 36px;border-radius:10px;display:none;' +
    'box-shadow:0 4px 24px rgba(0,0,0,0.45);font:16px sans-serif;z-index:200;min-width:300px';

  panel.innerHTML = `
    <h2 style="margin:0 0 20px;font-size:20px">⚙️ Settings</h2>
    <label style="display:block;margin-bottom:12px">
      <input type="checkbox" id="set-grain" checked> 后期特效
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
    ${appearance ? `
      <fieldset style="margin:0 0 16px;padding:8px 12px">
        <legend>草地</legend>
        <label style="display:flex;gap:8px;align-items:center">最矮草叶
          <input type="range" id="set-grass-min" min="8" max="115" value="${Math.round(appearance.minHeight * 100)}">
          <output id="grass-min-val" for="set-grass-min"></output>
        </label>
        <label style="display:flex;gap:8px;align-items:center">最高草叶
          <input type="range" id="set-grass-max" min="8" max="115" value="${Math.round(appearance.maxHeight * 100)}">
          <output id="grass-max-val" for="set-grass-max"></output>
        </label>
        <label style="display:flex;gap:8px;align-items:center">草根阴影
          <input type="range" id="set-grass-shade" min="0" max="80" value="${Math.round(appearance.rootShade * 100)}">
          <output id="grass-shade-val" for="set-grass-shade"></output>
        </label>
        <label style="display:flex;gap:8px;align-items:center">雪天草白
          <input type="range" id="set-grass-snow" min="0" max="100" value="${Math.round(appearance.snowWhiteness * 100)}">
          <output id="grass-snow-val" for="set-grass-snow"></output>
        </label>
        <label style="display:flex;gap:8px;align-items:center">草叶可视距离
          <input type="range" id="set-grass-distance" min="20" max="70" value="${appearance.viewDistance}">
          <output id="grass-distance-val" for="set-grass-distance"></output>
        </label>
      </fieldset>
    ` : ''}
    <button id="btn-settings-close"
      style="padding:8px 24px;font-size:15px;cursor:pointer;border-radius:4px">Close</button>
  `;

  document.body.appendChild(panel);

  document.getElementById('set-grain').onchange = (e) => {
    context.render.setPostEnabled(e.target.checked);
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

  if (appearance) {
    const minHeight = panel.querySelector('#set-grass-min');
    const maxHeight = panel.querySelector('#set-grass-max');
    const rootShade = panel.querySelector('#set-grass-shade');
    const snowWhiteness = panel.querySelector('#set-grass-snow');
    const viewDistance = panel.querySelector('#set-grass-distance');
    const minLabel = panel.querySelector('#grass-min-val');
    const maxLabel = panel.querySelector('#grass-max-val');
    const shadeLabel = panel.querySelector('#grass-shade-val');
    const snowLabel = panel.querySelector('#grass-snow-val');
    const distanceLabel = panel.querySelector('#grass-distance-val');

    function updateGrassAppearance() {
      grass.setAppearance({
        minHeight: minHeight.valueAsNumber / 100,
        maxHeight: maxHeight.valueAsNumber / 100,
        rootShade: rootShade.valueAsNumber / 100,
        snowWhiteness: snowWhiteness.valueAsNumber / 100,
        viewDistance: viewDistance.valueAsNumber
      });
      minLabel.value = `${minHeight.value} cm`;
      maxLabel.value = `${maxHeight.value} cm`;
      shadeLabel.value = `${rootShade.value}%`;
      snowLabel.value = `${snowWhiteness.value}%`;
      distanceLabel.value = `${viewDistance.value} m`;
    }
    minHeight.oninput = () => {
      if (minHeight.valueAsNumber > maxHeight.valueAsNumber) maxHeight.value = minHeight.value;
      updateGrassAppearance();
    };
    maxHeight.oninput = () => {
      if (maxHeight.valueAsNumber < minHeight.valueAsNumber) minHeight.value = maxHeight.value;
      updateGrassAppearance();
    };
    rootShade.oninput = updateGrassAppearance;
    snowWhiteness.oninput = updateGrassAppearance;
    viewDistance.oninput = updateGrassAppearance;
    updateGrassAppearance();
  }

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
