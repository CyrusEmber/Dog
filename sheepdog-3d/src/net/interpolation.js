export const MAX_INTERPOLATION_MS = 250;

export function createInterpolation(delay = 100) {
  const history = new Map();
  let bufferDelay = delay;
  let receivedAt;
  return {
    push(rows, at, now) {
      if (receivedAt !== undefined && now - receivedAt < 1000) {
        const goal = Math.min(MAX_INTERPOLATION_MS, Math.max(80, (now - receivedAt) * 2));
        bufferDelay += (goal - bufferDelay) * 0.1;
      }
      receivedAt = now;
      for (const row of rows) {
        const queue = history.get(row.id) ?? [];
        const previous = queue.at(-1);
        if (previous && at <= previous.at) continue;
        if (previous && Math.hypot(row.x - previous.x, row.z - previous.z) > 3) queue.length = 0;
        queue.push({ ...row, at });
        history.set(row.id, queue);
        if (queue.length > 12) queue.shift();
      }
    },
    sample(id, now) {
      const queue = history.get(id);
      if (!queue?.length) return null;
      const at = now - bufferDelay;
      while (queue.length > 2 && queue[1].at < at) queue.shift();
      const a = queue[0];
      const b = queue[1];
      if (!b || at <= a.at) return a;
      if (at >= b.at && b.speed === 0) return b;
      const span = b.at - a.at;
      const ratio = Math.min(1 + 150 / span, (at - a.at) / span);
      const blend = Math.min(1, ratio);
      const yaw = b.yaw - a.yaw;
      return {
        ...(blend < 1 ? a : b),
        x: a.x + (b.x - a.x) * ratio, z: a.z + (b.z - a.z) * ratio,
        y: a.y == null ? undefined : a.y + (b.y - a.y) * blend,
        yaw: a.yaw + Math.atan2(Math.sin(yaw), Math.cos(yaw)) * blend,
        vx: b.vx ?? (b.x - a.x) * 1000 / span, vz: b.vz ?? (b.z - a.z) * 1000 / span
      };
    },
    clear() { history.clear(); receivedAt = undefined; },
    get delay() { return bufferDelay; }
  };
}

export function worldHash(context) {
  let hash = 2166136261;
  const { bounds, getHeightAt } = context.terrain;
  const pens = context.pen.layouts ?? [context.pen.layout];
  const parts = [bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ,
    context.sheep.list.map(({ model }) => model.userData.contactBody),
    pens.map(({ position, rotation, width, depth, halfWidth, team }) => [position, rotation, width, depth, halfWidth, team]),
    ...context.props.colliders.map(prop => [prop.x, prop.z, prop.bottom, prop.top, prop.radiusX, prop.radiusZ])];
  for (let z = 0; z <= 16; z++) for (let x = 0; x <= 16; x++) {
    parts.push(Math.round(getHeightAt(bounds.minX + (bounds.maxX - bounds.minX) * x / 16,
      bounds.minZ + (bounds.maxZ - bounds.minZ) * z / 16) * 100));
  }
  for (const char of JSON.stringify(parts)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16);
}
