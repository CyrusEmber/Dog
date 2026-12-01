import { createEditor } from '/src/editor.js';
import { isPreset } from '/src/game/level-loader.js';
import { clampGateWidth } from '/src/world/enclosure-layout.js';

const byId = id => document.getElementById(id);
const editor = createEditor(byId('editor-canvas'), byId('json-out'));
window.editor = editor;
const status = byId('editor-status');
const modes = document.querySelectorAll('[data-mode]');
const presets = byId('preset-select');
const nameInput = byId('level-name');

function run(action, success) {
  try {
    action();
    status.textContent = success;
  } catch (err) {
    status.textContent = err.message;
  }
}

function updatePresets() {
  const name = presets.value;
  const names = editor.getLevelNames();
  presets.replaceChildren(...names.map(value => new Option(value, value)));
  if (names.includes(name)) presets.value = name;
}

function syncPen() {
  const { pen } = editor.getLevelData();
  byId('pen-width').value = clampGateWidth(pen.width);
  byId('pen-rotation').value = pen.rotation;
}

for (const button of modes) {
  button.addEventListener('click', () => {
    const mode = button.dataset.mode;
    const size = editor.setMode(mode);
    for (const item of modes) {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    }
    byId('prop-controls').hidden = !['rock', 'tree', 'hay'].includes(mode);
    byId('brush-controls').hidden = mode !== 'soil';
    byId('prop-size').value = size;
  });
}

byId('prop-size').oninput = event => editor.setPropSize(event.target.valueAsNumber);
byId('prop-yaw').oninput = event => editor.setPropYaw(event.target.valueAsNumber);
byId('brush-radius').oninput = event => editor.setBrushRadius(event.target.valueAsNumber);
byId('pen-width').oninput = event => editor.setPenProp('width', event.target.valueAsNumber);
byId('pen-width').onchange = syncPen;
byId('pen-rotation').oninput = event => editor.setPenProp('rotation', event.target.valueAsNumber);
byId('clear-sheep').onclick = () => run(editor.clear, '已清空羊群');
byId('clear-props').onclick = () => run(editor.clearProps, '已清空可编辑道具');
byId('clear-paint').onclick = () => run(editor.clearPaint, '已清空手绘裸土');
byId('preview-level').onclick = () => run(editor.preview, '已打开游戏预览');
byId('save-level').onclick = () => run(() => {
  const name = nameInput.value.trim();
  if (!name) throw new Error('请输入关卡名称');
  editor.saveAs(name);
  updatePresets();
  presets.value = name;
}, '已保存到本浏览器');
byId('load-level').onclick = () => run(() => {
  editor.loadFrom(presets.value);
  nameInput.value = isPreset(presets.value) ? presets.value + '-copy' : presets.value;
  syncPen();
}, '已载入关卡');
byId('import-level').onclick = () => run(() => {
  editor.importFromJson(byId('json-in').value.trim());
  syncPen();
}, '已导入 JSON');

updatePresets();
syncPen();
