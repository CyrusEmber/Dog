import { getLevelNames, getLevel, exportLevel, importLevel, saveLevel } from './game/level-loader.js';

const FIELD_W = 80;
const FIELD_H = 80;
const CANVAS_W = 640;
const CANVAS_H = 640;
const SCALE = CANVAS_W / FIELD_W;

function worldToCanvas(wx, wz) {
  return [(wx + FIELD_W / 2) * SCALE, (wz + FIELD_H / 2) * SCALE];
}

function canvasToWorld(cx, cy) {
  return [cx / SCALE - FIELD_W / 2, cy / SCALE - FIELD_H / 2];
}

export function createEditor(canvas, outputEl) {
  const ctx = canvas.getContext('2d');
  canvas.width  = CANVAS_W;
  canvas.height = CANVAS_H;

  const state = {
    mode: 'sheep',
    sheep: [],
    pen: { pos: [40, 0, -20], width: 3.0, rotation: 90 },
    dogStart: [0, 0]
  };

  function draw() {
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // field background
    ctx.fillStyle = '#5a8a3c';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // grid
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 0.5;
    for (let x = 0; x <= FIELD_W; x += 10) {
      const cx = x * SCALE;
      ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, CANVAS_H); ctx.stroke();
    }
    for (let z = 0; z <= FIELD_H; z += 10) {
      const cy = z * SCALE;
      ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(CANVAS_W, cy); ctx.stroke();
    }

    // pen
    const [pcx, pcy] = worldToCanvas(state.pen.pos[0], state.pen.pos[2]);
    const halfW = (state.pen.width / 2) * SCALE;
    ctx.save();
    ctx.translate(pcx, pcy);
    ctx.rotate((state.pen.rotation * Math.PI) / 180);
    ctx.strokeStyle = '#f0c040';
    ctx.lineWidth = 3;
    ctx.strokeRect(-halfW, -4, halfW * 2, 8);
    ctx.restore();
    ctx.fillStyle = '#f0c040';
    ctx.font = '10px monospace';
    ctx.fillText('PEN', pcx + 4, pcy - 6);

    // dog start
    const [dcx, dcy] = worldToCanvas(state.dogStart[0], state.dogStart[1]);
    ctx.beginPath();
    ctx.arc(dcx, dcy, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#3399ff';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '9px monospace';
    ctx.fillText('D', dcx - 3, dcy + 3);

    // sheep
    for (const s of state.sheep) {
      const [sx, sy] = worldToCanvas(s.pos[0], s.pos[1]);
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#f5f5f5';
      ctx.fill();
      ctx.strokeStyle = '#888';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // count
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(4, 4, 120, 18);
    ctx.fillStyle = '#fff';
    ctx.font = '11px monospace';
    ctx.fillText(`sheep: ${state.sheep.length}  mode: ${state.mode}`, 8, 16);
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault());

  canvas.addEventListener('mousedown', e => {
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (CANVAS_W / rect.width);
    const cy = (e.clientY - rect.top)  * (CANVAS_H / rect.height);
    const [wx, wz] = canvasToWorld(cx, cy);

    if (e.button === 2) {
      // right click: remove nearest sheep
      if (state.mode === 'sheep') {
        let best = -1, bestDist = 10;
        for (let i = 0; i < state.sheep.length; i++) {
          const [sx, sz] = state.sheep[i].pos;
          const d = Math.hypot(sx - wx, sz - wz);
          if (d < bestDist) { bestDist = d; best = i; }
        }
        if (best >= 0) state.sheep.splice(best, 1);
      }
    } else {
      if (state.mode === 'sheep') {
        if (state.sheep.length < 12) {
          state.sheep.push({ pos: [Math.round(wx * 2) / 2, Math.round(wz * 2) / 2], personality: 'normal' });
        }
      } else if (state.mode === 'pen') {
        state.pen.pos = [Math.round(wx), 0, Math.round(wz)];
      } else if (state.mode === 'dog') {
        state.dogStart = [Math.round(wx * 2) / 2, Math.round(wz * 2) / 2];
      }
    }
    draw();
    sync();
  });

  function sync() {
    if (outputEl) outputEl.value = JSON.stringify(getLevelData(), null, 2);
  }

  function getLevelData() {
    return {
      sheep:    state.sheep,
      pen:      state.pen,
      dogStart: state.dogStart
    };
  }

  function setMode(m) {
    state.mode = m;
    draw();
  }

  function clear() {
    state.sheep = [];
    draw();
    sync();
  }

  function saveAs(name) {
    if (!name) return;
    saveLevel(name, getLevelData());
    console.log(`Saved level "${name}"`);
  }

  function loadFrom(name) {
    const data = getLevel(name);
    if (!data) return;
    state.sheep    = (data.sheep    || []).map(s => ({ ...s, pos: [...s.pos] }));
    state.pen      = data.pen      ? { ...data.pen, pos: [...data.pen.pos] } : state.pen;
    state.dogStart = data.dogStart ? [...data.dogStart] : [0, 0];
    draw();
    sync();
  }

  function importFromJson(json) {
    const ok = importLevel('__import__', json);
    if (ok) loadFrom('__import__');
  }

  function setPenProp(key, value) {
    if (key === 'width')    state.pen.width    = parseFloat(value) || 3.0;
    if (key === 'rotation') state.pen.rotation = parseFloat(value) || 90;
    draw();
    sync();
  }

  draw();
  sync();

  return { setMode, clear, saveAs, loadFrom, importFromJson, setPenProp, getLevelData, getLevelNames };
}
