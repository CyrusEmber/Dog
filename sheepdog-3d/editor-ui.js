import { createEditor } from '/src/editor.js';
import { SHEEP_PERSONALITY_LABELS } from '/src/entities/sheep-personalities.js';
import { getLevelTitle, isPreset, parseLevel } from '/src/game/level-loader.js';
import { BACKDROP_PRESETS } from '/src/world/backdrop-presets.js';
import { PROP_PRESETS } from '/src/world/prop-layout.js';
import { DEFAULT_VARIATION, SHEEP_SIZE_LABELS } from '/src/world/sheep-size.js';

const byId = id => document.getElementById(id);
const status = byId('editor-status');
const modes = document.querySelectorAll('[data-mode]');
const presets = byId('preset-select');
const nameInput = byId('level-name');
const propPreset = byId('prop-preset');
const sheepPlacement = byId('sheep-placement');
const sheepEditControls = byId('sheep-edit-controls');
const sheepPersonality = byId('sheep-personality');
const sheepTeam = byId('sheep-team');
const sheepSelection = byId('sheep-selection');
const editSheepPersonality = byId('edit-sheep-personality');
const editSheepSizeClass = byId('edit-sheep-size-class');
const backdrop = byId('backdrop');
const sizeInputs = { fieldScale: byId('field-scale'), sheepScale: byId('sheep-scale'), sizeVariation: byId('size-variation') };
const scalePresets = document.querySelectorAll('[data-field-scale]');
const teamLabels = { red: '红队', blue: '蓝队' };
let selection;
let editor;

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
  presets.replaceChildren(...names.map(value => new Option(getLevelTitle(value), value)));
  if (names.includes(name)) presets.value = name;
  return names;
}

function syncSettings() {
  if (!editor) return;
  backdrop.value = editor.getBackdrop() ?? '';
  const view = editor.getSizeView();
  for (const [key, input] of Object.entries(sizeInputs)) input.value = Number((view[key] * 100).toFixed(10));
  for (const button of scalePresets) button.setAttribute('aria-pressed', String(Number(button.dataset.fieldScale) === view.fieldScale));
  const display = value => Number(value.toFixed(3));
  byId('field-dimensions').textContent = `墙内 ${display(view.playableWidth)} × ${display(view.playableDepth)} m · 面积 ×${display(view.fieldScale ** 2)}`;
  byId('reset-sheep-size').disabled = view.sheepScale === 1 && view.sizeVariation === DEFAULT_VARIATION;

  const { gates, recommendedWidth } = view;
  const hasTeams = gates.length > 1;
  byId('single-pen').hidden = hasTeams;
  byId('team-pens').hidden = !hasTeams;
  for (const { team, width } of gates) byId(team ? 'pen-width-' + team : 'pen-width').value = width;
  if (!hasTeams) byId('pen-rotation').value = gates[0].rotation;
  const widths = gates.map(({ team, effectiveWidth }) =>
    `${teamLabels[team] ?? ''}${display(effectiveWidth)} m`).join('、');
  byId('pen-width-info').textContent = `建议宽度 ${display(recommendedWidth)} m，实际 ${widths}`;
  const narrow = gates.filter(({ width }) => width < recommendedWidth);
  byId('adapt-gates').disabled = narrow.length === 0;

  const warnings = [];
  if (narrow.length) warnings.push(`${narrow.map(({ team }) => (teamLabels[team] ?? '') + '圈门').join('、')}偏窄，羊并行通过时可能拥挤。`);
  if (view.crowded) warnings.push('部分羊的出生位置过近，开局可能拥挤。');
  const clipped = [
    view.clippedSheep && `${view.clippedSheep} 只羊`,
    view.clippedDog && '犬起点',
    gates.some(({ shifted }) => shifted) && '圈门'
  ].filter(Boolean);
  if (clipped.length) warnings.push(`${clipped.join('、')}在当前草场会向墙内移位，原坐标保留。`);
  if (view.clippedProps) warnings.push(`${view.clippedProps} 件道具的位置碰到墙边或超出草场。`);
  if (view.clippedPaint) warnings.push('部分裸土笔画碰到墙边或超出草场。');
  const warningList = byId('size-warnings');
  warningList.hidden = warnings.length === 0;
  warningList.replaceChildren(...warnings.map(message => {
    const item = document.createElement('li');
    item.textContent = message;
    return item;
  }));

  const move = document.querySelector('[data-mode="pen"]');
  move.disabled = hasTeams;
  if (move.disabled && move.classList.contains('active')) document.querySelector('[data-mode="sheep"]').click();
}

function syncPlacement(mode) {
  byId('prop-controls').hidden = !['rock', 'tree', 'hay'].includes(mode);
  byId('prop-preset-row').hidden = mode === 'tree';
  byId('prop-size-row').hidden = false;
  byId('prop-size').value = 1;
  propPreset.replaceChildren(...PROP_PRESETS.filter(({ id }) => id.startsWith(mode + '-'))
    .map(({ id, label }) => new Option(label, id)));
}

function personalityOptions() {
  return Object.entries(SHEEP_PERSONALITY_LABELS).map(([value, label]) => new Option(label, value));
}

function syncSheep() {
  if (!editor || (sheepPlacement.hidden && sheepEditControls.hidden)) return;
  const { sheep, selected, limit, hasTeams } = editor.getSheepView();
  if (!sheepPlacement.hidden) {
    byId('sheep-team-row').hidden = !hasTeams;
    byId('sheep-count').textContent = sheep.length === limit
      ? `已放置 ${sheep.length} / ${limit} 只。可用「编辑羊」修改性格和体型。`
      : `已放置 ${sheep.length} / ${limit} 只`;
  }
  if (sheepEditControls.hidden) return;
  sheepSelection.replaceChildren(new Option(sheep.length ? '请选择一只羊' : '地图上没有羊', '-1'),
    ...sheep.map(({ personality, unknown, sizeClass }, i) => {
      const label = unknown ? '未识别' : SHEEP_PERSONALITY_LABELS[personality];
      const sizeLabel = sizeClass ? ` · ${SHEEP_SIZE_LABELS[sizeClass]}` : '';
      return new Option(`羊 ${i + 1} · ${label}${sizeLabel}`, i);
    }));
  sheepSelection.value = String(selected);
  sheepSelection.disabled = sheep.length === 0;
  const position = byId('sheep-position');
  position.hidden = selected < 0;
  if (selected >= 0) position.textContent = '出生位置（' + sheep[selected].pos.map(n => Number(n.toFixed(2))).join(', ') + '）';
  editSheepPersonality.replaceChildren(...personalityOptions());
  editSheepPersonality.disabled = selected < 0;
  if (sheep[selected]?.unknown) {
    const option = new Option('未识别（按普通）', '');
    option.disabled = true;
    editSheepPersonality.prepend(option);
  }
  editSheepPersonality.value = sheep[selected]?.unknown ? '' : sheep[selected]?.personality ?? '';
  editSheepSizeClass.disabled = selected < 0;
  editSheepSizeClass.value = sheep[selected]?.sizeClass ?? '';
}

function syncSelection() {
  selection = editor?.getPropView();
  byId('selection-details').hidden = !selection;
  if (!selection) return;
  const { label, type, position, yaw, size, elevation, wholeGroup, grouped, entries, supports, support } = selection;
  byId('selection-name').textContent = label;
  byId('edit-scope-row').hidden = !grouped;
  byId('edit-scope').value = wholeGroup ? 'group' : 'piece';
  byId('edit-piece-row').hidden = entries.length < 2;
  byId('edit-piece').replaceChildren(...entries.map((text, i) => new Option(text, i)));
  byId('edit-x').value = Number(position[0].toFixed(3));
  byId('edit-z').value = Number(position[1].toFixed(3));
  byId('edit-yaw').value = Number(yaw.toFixed(3));
  byId('edit-size').value = size;
  byId('edit-size-label').textContent = type === 'rock' ? '半径（m）' : '缩放倍率';
  byId('edit-elevation').value = Number(elevation.toFixed(3));
  byId('edit-piece-fields').hidden = wholeGroup;
  byId('edit-group-turn').hidden = !wholeGroup;
  byId('edit-split').hidden = !grouped;
  byId('edit-support-row').hidden = supports.length === 0;
  byId('edit-support').replaceChildren(...supports.map(({ label }, i) => new Option(label, i)));
  byId('edit-support').value = support;
  const target = supports[support];
  byId('edit-support-preview').textContent = target
    ? `贴合后离地 ${target.elevation.toFixed(2)} m${target.prop ? ' · 青色轮廓' : ''}`
    : '';
}

sheepPersonality.replaceChildren(...personalityOptions());
editSheepSizeClass.append(...Object.entries(SHEEP_SIZE_LABELS).map(([value, label]) => new Option(label, value)));
backdrop.append(...Object.entries(BACKDROP_PRESETS).map(([id, { label }]) => new Option(label, id)));
editor = createEditor(byId('editor-canvas'), byId('json-out'), () => {
  syncSelection();
  syncSheep();
  syncSettings();
});
window.editor = editor;
syncSheep();

for (const button of modes) {
  button.addEventListener('click', () => {
    const mode = button.dataset.mode;
    sheepPlacement.hidden = mode !== 'sheep';
    sheepEditControls.hidden = mode !== 'sheep-edit';
    for (const item of modes) {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    }
    editor.setMode(mode);
    syncPlacement(mode);
    byId('selection-controls').hidden = mode !== 'select';
    byId('brush-controls').hidden = mode !== 'soil';
  });
}

sheepPersonality.onchange = () => editor.setSheepPersonality(sheepPersonality.value);
sheepTeam.onchange = () => editor.setSheepTeam(sheepTeam.value);
sheepSelection.onchange = () => editor.selectSheep(Number(sheepSelection.value));
editSheepPersonality.onchange = () => editor.editSheepPersonality(editSheepPersonality.value);
editSheepSizeClass.onchange = () => editor.editSheepSizeClass(editSheepSizeClass.value);
propPreset.onchange = () => {
  editor.setPropPreset(propPreset.value);
  byId('prop-size-row').hidden = ['hay-2', 'hay-3', 'rock-cluster'].includes(propPreset.value);
};
byId('prop-size').oninput = event => editor.setPropSize(event.target.valueAsNumber);
byId('prop-yaw').oninput = event => editor.setPropYaw(event.target.valueAsNumber);
for (const key of ['x', 'z', 'yaw', 'size', 'elevation']) {
  byId('edit-' + key).onchange = event => editor.editProps(props => props.setValue(key, event.target.valueAsNumber));
}
byId('edit-scope').onchange = event => editor.editProps(props => props.setScope(event.target.value === 'group'));
byId('edit-piece').onchange = event => editor.editProps(() => selection?.pick(Number(event.target.value)));
byId('edit-support').onchange = event => editor.editProps(() => selection?.chooseSupport(Number(event.target.value)));
byId('edit-snap').onclick = () => editor.editProps(props => props.snapToSupport());
byId('edit-turn-left').onclick = () => editor.editProps(props => props.turn(15));
byId('edit-turn-right').onclick = () => editor.editProps(props => props.turn(-15));
byId('edit-copy').onclick = () => editor.editProps(props => props.duplicate());
byId('edit-delete').onclick = () => editor.editProps(props => props.remove());
byId('edit-split').onclick = () => editor.editProps(props => props.split());
byId('brush-radius').oninput = event => editor.setBrushRadius(event.target.valueAsNumber);
backdrop.onchange = () => editor.setBackdrop(backdrop.value || undefined);
for (const [key, input] of Object.entries(sizeInputs)) {
  input.onchange = () => {
    editor.setSizeProp(key, input.valueAsNumber / 100);
    syncSettings();
  };
}
for (const button of scalePresets) button.onclick = () => editor.setSizeProp('fieldScale', Number(button.dataset.fieldScale));
byId('reset-sheep-size').onclick = () => editor.resetSheepSize();
byId('adapt-gates').onclick = () => editor.adaptGateWidths();
for (const team of [undefined, 'red', 'blue']) {
  const input = byId(team ? 'pen-width-' + team : 'pen-width');
  input.onchange = () => {
    editor.setPenProp('width', input.valueAsNumber, team);
    syncSettings();
  };
}
byId('pen-rotation').onchange = event => {
  editor.setPenProp('rotation', event.target.valueAsNumber);
  syncSettings();
};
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
byId('download-level').onclick = () => run(() => {
  const level = parseLevel(JSON.stringify(editor.getLevelData()));
  const url = URL.createObjectURL(new Blob([JSON.stringify(level, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${nameInput.value.trim() || '关卡'}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}, '已导出关卡 JSON');
function loadSelectedLevel() {
  const name = presets.value;
  editor.loadFrom(name);
  nameInput.value = isPreset(name) ? getLevelTitle(name) + '-copy' : name;
}

byId('load-level').onclick = () => run(loadSelectedLevel, '已载入关卡');
byId('import-level').onclick = () => run(() => {
  editor.importFromJson(byId('json-in').value.trim());
}, '已导入 JSON');

const levelNames = updatePresets();
const requestedLevel = new URLSearchParams(location.search).get('level');
if (levelNames.includes(requestedLevel)) {
  presets.value = requestedLevel;
  run(loadSelectedLevel, '已载入关卡');
} else {
  syncSettings();
}
