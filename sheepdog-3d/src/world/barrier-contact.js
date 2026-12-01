const STEP = 0.10;
const EPSILON = 0.00001;

export function bodyReach(footprint, angle) {
  const forward = Math.cos(angle);
  return Math.hypot(Math.sin(angle) * footprint.side,
    forward * (forward >= 0 ? footprint.front : footprint.back));
}

function obstacleGap(segment, x, z, footprint, yaw) {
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

function blocked(segments, fx, fz, x, z, footprint, yaw, oldYaw) {
  const reach = Math.max(footprint.side, footprint.front, footprint.back);
  let result = null;
  for (const segment of segments ?? []) {
    const margin = reach + segment.thickness / 2;
    if (x < Math.min(segment.x1, segment.x2) - margin ||
        x > Math.max(segment.x1, segment.x2) + margin ||
        z < Math.min(segment.z1, segment.z2) - margin ||
        z > Math.max(segment.z1, segment.z2) + margin) continue;
    const hit = obstacleGap(segment, x, z, footprint, yaw);
    if (hit.gap >= -EPSILON) continue;
    const prior = obstacleGap(segment, fx, fz, footprint, oldYaw);
    if (hit.gap > prior.gap + EPSILON && (hit.distance > prior.distance || (fx === x && fz === z))) continue;
    if (!result || hit.gap < result.gap) result = hit.distance > EPSILON ? hit : prior;
  }
  return result;
}

export function barrierAllows(segments, fromX, fromZ, x, z, footprint, yaw, oldYaw = yaw) {
  return !blocked(segments, fromX, fromZ, x, z, footprint, yaw, oldYaw);
}

export function limitBarrierTurn(segments, { x, z }, footprint, oldYaw, newYaw) {
  if (barrierAllows(segments, x, z, x, z, footprint, newYaw, oldYaw)) return newYaw;
  let safe = 0;
  let stop = 1;
  const rotation = newYaw - oldYaw;
  for (let search = 0; search < 8; search++) {
    const middle = (safe + stop) / 2;
    if (barrierAllows(segments, x, z, x, z, footprint, oldYaw + rotation * middle, oldYaw)) safe = middle;
    else stop = middle;
  }
  return oldYaw + rotation * safe;
}

export function resolveBarrierMotion(segments, x, z, dx, dz, footprint, yaw, oldYaw = yaw) {
  if (!segments?.length) return { x: x + dx, z: z + dz };
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / STEP));
  for (let step = 0; step < steps; step++) {
    let mx = dx / steps;
    let mz = dz / steps;
    for (let turn = 0; turn < 3; turn++) {
      const hit = blocked(segments, x, z, x + mx, z + mz, footprint, yaw, oldYaw);
      if (!hit) {
        x += mx;
        z += mz;
        break;
      }
      let safe = 0;
      let stop = 1;
      for (let search = 0; search < 8; search++) {
        const middle = (safe + stop) / 2;
        if (barrierAllows(segments, x, z, x + mx * middle, z + mz * middle, footprint, yaw, oldYaw)) {
          safe = middle;
        } else {
          stop = middle;
        }
      }
      x += mx * safe;
      z += mz * safe;
      if (hit.distance <= EPSILON) break;
      const nx = hit.nx / hit.distance;
      const nz = hit.nz / hit.distance;
      mx *= 1 - safe;
      mz *= 1 - safe;
      const inward = Math.min(0, mx * nx + mz * nz);
      if (inward === 0) break;
      mx -= nx * inward;
      mz -= nz * inward;
    }
  }
  return { x, z };
}
