const STEP = 0.10;
const EPSILON = 0.00001;

export function bodyReach(footprint, angle) {
  const forward = Math.cos(angle);
  return Math.hypot(Math.sin(angle) * footprint.side,
    forward * (forward >= 0 ? footprint.front : footprint.back));
}

export function contact(first, firstYaw, second, secondYaw, dx, dz, near = STEP) {
  const angle = Math.atan2(dx, dz);
  const bound = Math.hypot(dx, dz) - Math.max(first.side, first.front, first.back) -
    Math.max(second.side, second.front, second.back);
  if (bound > near) return { gap: bound, nx: Math.sin(angle), nz: Math.cos(angle) };

  return separatingAxis(angle, axis => dx * Math.sin(axis) + dz * Math.cos(axis) -
    bodyReach(first, axis - firstYaw) - bodyReach(second, axis + Math.PI - secondYaw));
}

// Search for the separating axis so a glancing contact can slide along its tangent.
function separatingAxis(angle, gapOnAxis, edgeAxes = []) {
  const increment = Math.PI / 8;
  let bestAxis = angle;
  let bestGap = gapOnAxis(angle);
  for (let i = -4; i <= 4; i++) {
    if (i === 0) continue;
    const axis = angle + i * increment;
    const gap = gapOnAxis(axis);
    if (gap > bestGap) {
      bestAxis = axis;
      bestGap = gap;
    }
  }
  for (const axis of edgeAxes) {
    const gap = gapOnAxis(axis);
    if (gap > bestGap) {
      bestAxis = axis;
      bestGap = gap;
    }
  }
  let left = bestAxis - increment;
  let right = bestAxis + increment;
  for (let i = 0; i < (edgeAxes.length ? 16 : 10); i++) {
    const a = (2 * left + right) / 3;
    const b = (left + 2 * right) / 3;
    if (gapOnAxis(a) < gapOnAxis(b)) left = a;
    else right = b;
  }
  const refined = (left + right) / 2;
  if (gapOnAxis(refined) > bestGap) bestAxis = refined;
  return { gap: gapOnAxis(bestAxis), nx: Math.sin(bestAxis), nz: Math.cos(bestAxis) };
}

const footprintAxes = new WeakMap();

function polygonAxes(footprint) {
  let axes = footprintAxes.get(footprint);
  if (!axes) {
    axes = footprint.map(([x, z], i) => {
      const [nextX, nextZ] = footprint[(i + 1) % footprint.length];
      return Math.atan2(nextZ - z, x - nextX);
    });
    footprintAxes.set(footprint, axes);
  }
  return axes;
}

function isPropShape(segment) {
  return segment.radiusX !== undefined;
}

function obstacleGap(segment, x, z, footprint, yaw, propShape = segment.footprint) {
  if (isPropShape(segment)) {
    const dx = x - segment.x;
    const dz = z - segment.z;
    const shape = { side: segment.radiusX, front: segment.radiusZ, back: segment.radiusZ };
    const hit = propShape
      ? separatingAxis(Math.atan2(dx, dz), axis => {
        const nx = Math.sin(axis);
        const nz = Math.cos(axis);
        let gap = Infinity;
        for (const [px, pz] of propShape) gap = Math.min(gap, (x - px) * nx + (z - pz) * nz);
        return gap - bodyReach(footprint, axis + Math.PI - yaw);
      }, polygonAxes(propShape))
      : contact(shape, segment.yaw, footprint, yaw, dx, dz);
    return { ...hit, distance: Math.hypot(dx, dz), unitNormal: true };
  }
  const ax = segment.x2 - segment.x1;
  const az = segment.z2 - segment.z1;
  const lengthSquared = ax * ax + az * az;
  const t = lengthSquared > 0
    ? Math.max(0, Math.min(1, ((x - segment.x1) * ax + (z - segment.z1) * az) / lengthSquared))
    : 0;
  const nx = x - (segment.x1 + ax * t);
  const nz = z - (segment.z1 + az * t);
  const distance = Math.hypot(nx, nz);
  const angle = distance > EPSILON ? Math.atan2(-nx, -nz) : Math.atan2(az, -ax);
  return { gap: distance - segment.thickness / 2 - bodyReach(footprint, angle - yaw), distance, nx, nz };
}

function blocked(segments, fx, fz, x, z, footprint, yaw, oldYaw, vertical) {
  const reach = Math.max(footprint.side, footprint.front, footprint.back);
  let result = null;
  for (const segment of segments ?? []) {
    const isProp = isPropShape(segment);
    const margin = reach + (isProp ? Math.hypot(segment.radiusX, segment.radiusZ) : segment.thickness / 2);
    let propShape;
    if (isProp) {
      if (Math.abs(x - segment.x) > margin || Math.abs(z - segment.z) > margin) continue;
      const slice = vertical?.(segment, x, z);
      if (slice === false || (Array.isArray(slice) && slice.length < 3)) continue;
      if (Array.isArray(slice)) propShape = slice;
    } else {
      if (x < Math.min(segment.x1, segment.x2) - margin ||
          x > Math.max(segment.x1, segment.x2) + margin ||
          z < Math.min(segment.z1, segment.z2) - margin ||
          z > Math.max(segment.z1, segment.z2) + margin) continue;
    }
    const hit = obstacleGap(segment, x, z, footprint, yaw, propShape);
    if (hit.gap >= -EPSILON) continue;
    const prior = obstacleGap(segment, fx, fz, footprint, oldYaw, propShape);
    if (hit.gap > prior.gap + EPSILON && (hit.distance > prior.distance || (fx === x && fz === z))) continue;
    if (!result || hit.gap < result.gap) {
      result = { ...(hit.distance > EPSILON ? hit : prior), segment, propShape };
    }
  }
  return result;
}

export function barrierAllows(segments, fromX, fromZ, x, z, footprint, yaw, oldYaw = yaw, vertical) {
  return !blocked(segments, fromX, fromZ, x, z, footprint, yaw, oldYaw, vertical);
}

export function limitBarrierTurn(segments, { x, z }, footprint, oldYaw, newYaw, vertical) {
  if (barrierAllows(segments, x, z, x, z, footprint, newYaw, oldYaw, vertical)) return newYaw;
  let safe = 0;
  let stop = 1;
  const rotation = newYaw - oldYaw;
  for (let search = 0; search < 8; search++) {
    const middle = (safe + stop) / 2;
    if (barrierAllows(segments, x, z, x, z, footprint, oldYaw + rotation * middle, oldYaw, vertical)) safe = middle;
    else stop = middle;
  }
  return oldYaw + rotation * safe;
}

export function barrierPathAllows(segments, x, z, dx, dz, footprint, yaw, vertical) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
  for (let step = 0; step < steps; step++) {
    const from = step / steps;
    const to = (step + 1) / steps;
    if (!barrierAllows(segments, x + dx * from, z + dz * from, x + dx * to, z + dz * to,
      footprint, yaw, yaw, vertical)) return false;
  }
  return true;
}

export function resolveBarrierMotion(segments, x, z, dx, dz, footprint, yaw, oldYaw = yaw, vertical) {
  if (!segments?.length) return { x: x + dx, z: z + dz };
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
  for (let step = 0; step < steps; step++) {
    let mx = dx / steps;
    let mz = dz / steps;
    for (let turn = 0; turn < 3; turn++) {
      const hit = blocked(segments, x, z, x + mx, z + mz, footprint, yaw, oldYaw, vertical);
      if (!hit) {
        x += mx;
        z += mz;
        break;
      }
      let safe = 0;
      let stop = 1;
      for (let search = 0; search < 8; search++) {
        const middle = (safe + stop) / 2;
        if (barrierAllows(segments, x, z, x + mx * middle, z + mz * middle, footprint, yaw, oldYaw, vertical)) {
          safe = middle;
        } else {
          stop = middle;
        }
      }
      x += mx * safe;
      z += mz * safe;
      const tangent = hit.unitNormal ? obstacleGap(hit.segment, x, z, footprint, yaw, hit.propShape) : hit;
      if (tangent.distance <= EPSILON) break;
      const nx = tangent.unitNormal ? tangent.nx : tangent.nx / tangent.distance;
      const nz = tangent.unitNormal ? tangent.nz : tangent.nz / tangent.distance;
      mx *= 1 - safe;
      mz *= 1 - safe;
      const inward = Math.min(0, mx * nx + mz * nz);
      if (inward === 0) break;
      const skin = tangent.unitNormal ? 0.0001 : 0;
      mx += nx * (-inward + skin);
      mz += nz * (-inward + skin);
    }
  }
  return { x, z };
}

let _barrierCachePen = null;
let _barrierCacheProps = null;
let _barrierCacheResult = null;

export function worldBarriers({ pen, props }) {
  const penBarriers = pen?.barriers ?? null;
  const propColliders = props?.colliders?.length ? props.colliders : null;
  if (penBarriers === _barrierCachePen && propColliders === _barrierCacheProps) {
    return _barrierCacheResult;
  }
  _barrierCachePen = penBarriers;
  _barrierCacheProps = propColliders;
  _barrierCacheResult = propColliders
    ? [...(penBarriers ?? []), ...propColliders]
    : penBarriers;
  return _barrierCacheResult;
}

export function propBarrierShape(prop, feet, head) {
  if (feet >= prop.top - EPSILON || head <= prop.bottom + EPSILON) return false;
  return prop.footprintBetween?.(feet, head) ?? true;
}

export function groundBarrierFilter(terrain, height) {
  return (prop, x, z) => {
    const feet = terrain?.getHeightAt(x, z) ?? 0;
    return propBarrierShape(prop, feet, feet + height);
  };
}

export function overlapsProp(prop, x, z, footprint, yaw, slice) {
  if (slice === false || (Array.isArray(slice) && slice.length < 3)) return false;
  const span = Math.hypot(prop.radiusX, prop.radiusZ) + Math.max(footprint.side, footprint.front, footprint.back);
  if (Math.abs(x - prop.x) > span || Math.abs(z - prop.z) > span) return false;
  return obstacleGap(prop, x, z, footprint, yaw, Array.isArray(slice) ? slice : undefined).gap < -EPSILON;
}
