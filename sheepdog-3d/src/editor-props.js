import { clamp } from './core/math.js';
import {
  createPropPreset, getPropGroundFootprint, getPropPreviewFootprint, getPropShape, getPropSupportElevation,
  layoutPropPreset, PROP_PRESETS
} from './world/prop-layout.js';

const STEP = 0.5;
const RAD = Math.PI / 180;
const HAY = '#f2c675';
const ROCK = '#c4ccd6';
const TREE = '#a9d583';
const SELECTED = '#fff1c4';
const SUPPORT = '#81ecf4';
const MAX_ELEVATION = 36;
const TYPE_LABELS = {
  ...Object.fromEntries(PROP_PRESETS.map(({ id, label }) => [id, label])),
  rock: '旧版石头', 'rock-crag': '高岩', hay: '圆草捆', tree: '树'
};

export function snapped(value) {
  return Math.round(value / STEP) * STEP;
}

export function propFamily(type) {
  return type.startsWith('rock') ? 'rock' : type;
}

function center(items) {
  return items.reduce(([x, z], prop) => [x + prop.pos[0] / items.length, z + prop.pos[1] / items.length], [0, 0]);
}

export function transformProps(items, from, to, rotation, ground) {
  const turn = rotation * RAD;
  const sin = Math.sin(turn);
  const cos = Math.cos(turn);
  const hasRaisedPiece = items.length > 1 && items.some(prop => (prop.elevation ?? 0) > 0);
  const groundDelta = hasRaisedPiece ? ground(...to) - ground(...from) : 0;

  const transformed = items.map(prop => {
    const dx = prop.pos[0] - from[0];
    const dz = prop.pos[1] - from[1];
    const pos = [to[0] + dx * cos + dz * sin, to[1] - dx * sin + dz * cos];
    const next = { ...prop, pos };
    if (rotation) next.yaw = ((prop.yaw ?? 0) + turn) % (2 * Math.PI);
    // Preserve a stack's height differences. Grounded pieces each follow their new terrain.
    if (hasRaisedPiece) {
      next.elevation = (prop.elevation ?? 0) + ground(...prop.pos) + groundDelta - ground(...pos);
    }
    return next;
  });
  if (hasRaisedPiece) {
    const offsets = transformed.map(prop => prop.elevation);
    const minRise = -MAX_ELEVATION - Math.min(...offsets);
    const maxRise = MAX_ELEVATION - Math.max(...offsets);
    if (minRise > maxRise) return items;
    const correction = clamp(0, minRise, maxRise);
    if (correction) {
      for (const prop of transformed) prop.elevation += correction;
    }
  }
  return transformed;
}

export function createPropEditor({ ctx, toCanvas, getBounds, getLayout, setLayout, ground }) {
  let selected = null;
  let wholeGroup = false;
  let support = null;
  let pickPoint = null;
  let drag = null;
  let nextId = 1;
  let renderedLayout;
  let entries;
  let geometry = new WeakMap();
  let ghostKey;
  let ghost;
  let supportsKey;
  let supportOptions;

  function drawPath(points) {
    const outline = new Path2D();
    for (const [i, point] of points.entries()) {
      if (i === 0) outline.moveTo(...toCanvas(point));
      else outline.lineTo(...toCanvas(point));
    }
    outline.closePath();
    return outline;
  }

  function measure(prop) {
    if (geometry.has(prop)) return geometry.get(prop);
    const groundY = ground(...prop.pos);
    const shape = getPropShape(prop, groundY);
    const xs = shape.footprint.map(point => point[0]);
    const zs = shape.footprint.map(point => point[1]);
    const entry = {
      prop,
      outline: drawPath(shape.footprint),
      soil: drawPath(getPropGroundFootprint(prop, groundY, ground, shape)),
      top: shape.top,
      bounds: { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }
    };
    geometry.set(prop, entry);
    return entry;
  }

  function frontToBack(layout = getLayout()) {
    if (renderedLayout !== layout) {
      renderedLayout = layout;
      entries = layout.map(measure).reverse().sort((a, b) => b.top - a.top);
    }
    return entries;
  }

  function hits(point) {
    const [x, y] = toCanvas(point);
    return frontToBack().filter(({ prop, outline }) =>
      ctx.isPointInPath(outline, x, y) || Math.hypot(prop.pos[0] - point[0], prop.pos[1] - point[1]) < 0.38
    ).map(({ prop }) => prop);
  }

  function groupMembers() {
    return selected?.group ? getLayout().filter(prop => prop.group === selected.group) : [];
  }

  function items() {
    return wholeGroup ? groupMembers() : [selected];
  }

  function select(prop, point, single = false) {
    selected = prop;
    wholeGroup = !single && groupMembers().length > 1;
    support = null;
    pickPoint = point;
  }

  function replace(current, next) {
    const changes = new Map(current.map((prop, i) => [prop, next[i]]));
    setLayout(getLayout().map(prop => changes.get(prop) ?? prop));
    selected = changes.get(selected) ?? selected;
    support = changes.get(support) ?? support;
    return next;
  }

  function placeable(mode, preset, point, size, yaw, buildPreset = createPropPreset) {
    if (mode === 'tree') return [{ type: 'tree', pos: point, size, yaw }];
    const props = buildPreset(preset, point, yaw, undefined, ground);
    if (props.length === 1) props[0].size = size;
    return props;
  }

  function id(prefix) {
    const layout = getLayout();
    let value;
    do {
      value = prefix + nextId++;
    } while (layout.some(prop => prop.id === value || prop.group === value));
    return value;
  }

  function paintOutline(outline, color, width, dashes = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dashes);
    ctx.stroke(outline);
    ctx.setLineDash([]);
  }

  function paintPiece({ prop, outline }, preview = false) {
    const family = propFamily(prop.type);
    const color = family === 'hay' ? HAY : family === 'rock' ? ROCK : TREE;
    ctx.globalAlpha = preview ? 0.36 : 0.19;
    ctx.fillStyle = color;
    ctx.fill(outline);
    ctx.globalAlpha = preview ? 0.72 : 1;
    paintOutline(outline, color, 1.3, preview ? [4, 2] : []);
    ctx.globalAlpha = 1;
  }

  function label(prop, layout) {
    return `${TYPE_LABELS[prop.type]} #${layout.indexOf(prop) + 1}`;
  }

  function paintLabel(text, x, y, color) {
    ctx.font = '11px system-ui';
    ctx.fillStyle = color;
    ctx.strokeStyle = '#2a241b';
    ctx.lineWidth = 3;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  }

  function supports(layout) {
    const key = [layout, selected, wholeGroup];
    if (supportsKey?.every((value, i) => value === key[i])) return supportOptions;
    supportsKey = key;
    supportOptions = [{ prop: null, elevation: 0, label: '地面' }];
    if (!selected || wholeGroup || selected.type === 'tree') return supportOptions;
    const target = measure(selected).bounds;
    for (const { prop, bounds, top } of frontToBack(layout)) {
      if (prop === selected || prop.type === 'tree' || top < ground(...prop.pos) ||
          bounds.x0 > target.x1 || bounds.x1 < target.x0 || bounds.z0 > target.z1 || bounds.z1 < target.z0) continue;
      const elevation = getPropSupportElevation(selected, prop, ground);
      if (Number.isFinite(elevation) && Math.abs(elevation) <= MAX_ELEVATION) {
        supportOptions.push({ prop, elevation, label: label(prop, layout) });
      }
    }
    if (!supportOptions.some(option => option.prop === support)) support = null;
    return supportOptions;
  }

  function moveWithinField(point) {
    const bounds = getBounds();
    return [
      clamp(point[0], bounds.minX, bounds.maxX),
      clamp(point[1], bounds.minZ, bounds.maxZ)
    ];
  }

  return {
    clearSelection() {
      select(null, null);
      drag = null;
    },
    reset() {
      select(null, null);
      renderedLayout = null;
      geometry = new WeakMap();
      supportsKey = null;
      ghostKey = null;
      drag = null;
    },
    draw(layout, mode, point, preset, size, yaw) {
      const ordered = frontToBack(layout);
      ctx.fillStyle = '#806044';
      for (const { soil } of ordered) ctx.fill(soil);
      for (let i = ordered.length - 1; i >= 0; i--) paintPiece(ordered[i]);
      if (point && ['rock', 'hay', 'tree'].includes(mode)) {
        const spot = moveWithinField(point.map(snapped));
        const key = [mode, ...spot, preset, size, yaw].join('/');
        if (key !== ghostKey) {
          ghostKey = key;
          ghost = placeable(mode, preset, spot, size, yaw, layoutPropPreset).map(prop => ({
            prop,
            outline: drawPath(getPropPreviewFootprint(prop))
          }));
        }
        for (const entry of ghost) paintPiece(entry, true);
      }
      if (mode !== 'select' || !selected) return;

      if (wholeGroup) {
        for (const prop of groupMembers()) paintOutline(measure(prop).outline, SELECTED, 2.2, [5, 3]);
      } else if (support && !drag && supports(layout).some(option => option.prop && option.prop === support)) {
        paintOutline(measure(support).outline, SUPPORT, 4, [3, 3]);
        const [x, y] = toCanvas(support.pos);
        paintLabel('支撑 ' + label(support, layout), x + 10, y + 19, SUPPORT);
      }
      const target = wholeGroup ? center(items()) : selected.pos;
      const [x, y] = toCanvas(target);
      ctx.beginPath();
      ctx.moveTo(x - 4, y);
      ctx.lineTo(x + 4, y);
      ctx.moveTo(x, y - 4);
      ctx.lineTo(x, y + 4);
      if (!wholeGroup) {
        const angle = selected.yaw ?? 0;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 12 * Math.sin(angle), y + 12 * Math.cos(angle));
        paintOutline(measure(selected).outline, SELECTED, 2.4);
      }
      ctx.strokeStyle = SELECTED;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      if (!wholeGroup) {
        const elevation = selected.elevation ?? 0;
        paintLabel(`${elevation > 0 ? '+' : ''}${elevation.toFixed(2)} m`, x + 10, y - 8, SELECTED);
      }
    },
    add(mode, preset, point, size, yaw) {
      const next = placeable(mode, preset, point, size, yaw);
      const group = next.length > 1 ? id('group-') : undefined;
      setLayout([...getLayout(), ...next.map(prop => ({ ...prop, ...(group && { group }), id: id('prop-') }))]);
    },
    removeAt(mode, point) {
      const prop = hits(point).find(item => propFamily(item.type) === mode);
      if (prop) setLayout(getLayout().filter(item => item !== prop));
    },
    start(point) {
      const candidates = hits(point);
      const cycle = candidates.includes(selected) && pickPoint &&
        Math.hypot(point[0] - pickPoint[0], point[1] - pickPoint[1]) < STEP;
      if (!cycle) select(candidates[0] ?? null, point);
      if (!selected) return false;
      const source = items();
      drag = { start: point, source, current: source, pivot: center(source), cycle, moved: false };
      return true;
    },
    move(point) {
      if (!drag) return;
      const dx = point[0] - drag.start[0];
      const dz = point[1] - drag.start[1];
      if (!drag.moved && Math.hypot(dx, dz) < 0.3) return;
      drag.moved = true;
      const target = moveWithinField([drag.pivot[0] + snapped(dx), drag.pivot[1] + snapped(dz)]);
      drag.current = replace(drag.current, transformProps(drag.source, drag.pivot, target, 0, ground));
    },
    end(point) {
      if (!drag) return;
      if (drag.moved) {
        pickPoint = selected.pos;
      } else if (point && drag.cycle) {
        const candidates = hits(point);
        if (candidates.length > 1) select(candidates[(candidates.indexOf(selected) + 1) % candidates.length], point, true);
      }
      drag = null;
    },
    view() {
      const layout = getLayout();
      if (!selected || !layout.includes(selected)) return null;
      const overlapping = hits(pickPoint ?? selected.pos);
      const members = groupMembers();
      const options = [...new Set([selected, ...overlapping, ...members])];
      const choices = supports(layout);
      return {
        label: wholeGroup ? `已选组合（${members.length} 件）` : label(selected, layout),
        type: selected.type,
        position: center(items()),
        yaw: (selected.yaw ?? 0) / RAD,
        size: selected.size ?? (selected.type === 'rock' ? 0.38 : 1),
        elevation: selected.elevation ?? 0,
        wholeGroup,
        grouped: members.length > 1,
        entries: options.map(prop => {
          const offset = prop.elevation ?? 0;
          return `${label(prop, layout)} · ${offset > 0 ? '+' : ''}${offset.toFixed(2)} m`;
        }),
        supports: selected.type === 'tree' ? [] : choices,
        support: choices.findIndex(option => option.prop === support),
        pick(index) { if (options[index]) select(options[index], pickPoint, true); },
        chooseSupport(index) { if (choices[index]) support = choices[index].prop; }
      };
    },
    setScope(group) {
      wholeGroup = group && groupMembers().length > 1;
      support = null;
    },
    setValue(key, value) {
      if (!selected || !Number.isFinite(value)) return;
      const current = items();
      const pivot = center(current);
      if (key === 'x' || key === 'z') {
        const target = key === 'x' ? [value, pivot[1]] : [pivot[0], value];
        replace(current, transformProps(current, pivot, moveWithinField(target), 0, ground));
        pickPoint = selected.pos;
      } else if (key === 'yaw') {
        replace([selected], [{ ...selected, yaw: (value % 360) * RAD }]);
      } else if (key === 'size') {
        replace([selected], [{ ...selected, size: clamp(value, 0.05, 12) }]);
      } else if (key === 'elevation') {
        replace([selected], [{ ...selected, elevation: clamp(value, -MAX_ELEVATION, MAX_ELEVATION) }]);
      }
    },
    turn(degrees) {
      if (!selected || !wholeGroup) return;
      const current = items();
      const pivot = center(current);
      replace(current, transformProps(current, pivot, pivot, degrees, ground));
      pickPoint = selected.pos;
    },
    duplicate() {
      if (!selected) return;
      const current = items();
      const pivot = center(current);
      const bounds = current.map(prop => measure(prop).bounds);
      const gap = Math.max(3, Math.max(...bounds.map(b => b.x1)) - Math.min(...bounds.map(b => b.x0)) + 0.8);
      const dx = pivot[0] > getBounds().maxX - gap ? -gap : gap;
      const target = moveWithinField([pivot[0] + dx, pivot[1]]);
      const group = wholeGroup ? id('group-') : undefined;
      const copies = transformProps(current, pivot, target, 0, ground).map(prop => ({ ...prop, group, id: id('prop-') }));
      setLayout([...getLayout(), ...copies]);
      const copy = copies[current.indexOf(selected)];
      select(copy, copy.pos);
    },
    remove() {
      if (!selected) return;
      const deleting = new Set(items());
      setLayout(getLayout().filter(prop => !deleting.has(prop)));
      select(null, null);
    },
    split() {
      if (!selected || groupMembers().length < 2) return;
      const group = groupMembers();
      replace(group, group.map(({ group, ...prop }) => prop));
      select(selected, selected.pos, true);
    },
    snapToSupport() {
      if (!selected || wholeGroup || selected.type === 'tree') return;
      const choice = supports(getLayout()).find(option => option.prop === support);
      if (choice) this.setValue('elevation', choice.elevation);
    }
  };
}
