export const PROTOCOL = 1;
export const MAX_MESSAGE_BYTES = 256 * 1024;
export const DOG_PACKET = 1;
export const WORLD_PACKET = 2;
const DOG_BYTES = 17;
const SHEEP_BYTES = 9;
const HEADER_BYTES = 20;
const ANGLE = Math.PI * 2;
const states = ['graze', 'roam', 'settle', 'alert', 'yield', 'flee', 'recover', 'penned'];
const quantize = (v, min, max, bits) => Math.round(Math.max(0, Math.min(1, (v - min) / (max - min))) * bits);
const expand = (v, min, max, bits) => min + (max - min) * v / bits;
const wrap = yaw => ((yaw % ANGLE) + ANGLE) % ANGLE;
const angleByte = yaw => quantize(wrap(yaw), 0, ANGLE, 255);

function writeXZ(view, at, entity, bounds) {
  view.setUint16(at, quantize(entity.x, bounds.minX, bounds.maxX, 65535));
  view.setUint16(at + 2, quantize(entity.z, bounds.minZ, bounds.maxZ, 65535));
}

function readXZ(view, at, bounds) {
  return {
    x: expand(view.getUint16(at), bounds.minX, bounds.maxX, 65535),
    z: expand(view.getUint16(at + 2), bounds.minZ, bounds.maxZ, 65535)
  };
}

function writeDog(view, at, dog, bounds) {
  view.setUint8(at, dog.id);
  writeXZ(view, at + 1, dog, bounds);
  view.setUint16(at + 5, quantize(dog.y, -32, 96, 65535));
  view.setUint8(at + 7, angleByte(dog.yaw));
  view.setInt8(at + 8, Math.round(Math.max(-12.7, Math.min(12.7, dog.vx)) * 10));
  view.setInt8(at + 9, Math.round(Math.max(-12.7, Math.min(12.7, dog.vy)) * 10));
  view.setInt8(at + 10, Math.round(Math.max(-12.7, Math.min(12.7, dog.vz)) * 10));
  view.setUint8(at + 11, dog.flags ?? 0);
  view.setUint16(at + 12, dog.ride ?? 65535);
  view.setUint8(at + 14, angleByte(dog.camYaw));
  view.setInt8(at + 15, Math.round(dog.camPitch * 80));
  view.setUint8(at + 16, dog.cooldown * 10);
}

function readDog(view, at, bounds) {
  const ride = view.getUint16(at + 12);
  return {
    ...readXZ(view, at + 1, bounds), id: view.getUint8(at),
    y: expand(view.getUint16(at + 5), -32, 96, 65535), yaw: view.getUint8(at + 7) * ANGLE / 255,
    vx: view.getInt8(at + 8) / 10, vy: view.getInt8(at + 9) / 10, vz: view.getInt8(at + 10) / 10,
    flags: view.getUint8(at + 11), ride: ride === 65535 ? null : ride,
    camYaw: view.getUint8(at + 14) * ANGLE / 255, camPitch: view.getInt8(at + 15) / 80,
    cooldown: view.getUint8(at + 16) / 10
  };
}

export function encodeDog(dog, epoch, bounds) {
  const view = new DataView(new ArrayBuffer(2 + DOG_BYTES));
  view.setUint8(0, DOG_PACKET);
  view.setUint8(1, epoch);
  writeDog(view, 2, dog, bounds);
  return view.buffer;
}

export function encodeWorld(world, bounds) {
  const view = new DataView(new ArrayBuffer(HEADER_BYTES + DOG_BYTES * world.dogs.length + SHEEP_BYTES * world.sheep.length));
  view.setUint8(0, WORLD_PACKET);
  view.setUint8(1, world.epoch);
  view.setUint8(2, world.full ? 1 : 0);
  view.setFloat64(3, world.at);
  view.setUint16(11, Math.round(world.timeLeft * 10));
  view.setUint16(13, world.penned);
  view.setUint8(15, world.dogs.length);
  view.setUint16(16, world.sheep.length);
  view.setUint16(18, world.seq ?? 0);
  let at = HEADER_BYTES;
  for (const dog of world.dogs) {
    writeDog(view, at, dog, bounds);
    at += DOG_BYTES;
  }
  for (const sheep of world.sheep) {
    view.setUint16(at, sheep.id);
    writeXZ(view, at + 2, sheep, bounds);
    view.setUint8(at + 6, angleByte(sheep.yaw));
    view.setUint8(at + 7, Math.min(255, Math.round(sheep.speed * 20)));
    view.setUint8(at + 8, states.indexOf(sheep.state));
    at += SHEEP_BYTES;
  }
  return view.buffer;
}

export function decodePacket(buffer, bounds) {
  const view = new DataView(buffer);
  if (view.byteLength < 2) return null;
  const type = view.getUint8(0);
  const epoch = view.getUint8(1);
  if (type === DOG_PACKET) return view.byteLength === DOG_BYTES + 2 ? { type, epoch, dog: readDog(view, 2, bounds) } : null;
  if (type !== WORLD_PACKET || view.byteLength < HEADER_BYTES) return null;
  const dogCount = view.getUint8(15);
  const sheepCount = view.getUint16(16);
  if (dogCount > 4 || view.byteLength !== HEADER_BYTES + dogCount * DOG_BYTES + sheepCount * SHEEP_BYTES) return null;
  let at = HEADER_BYTES;
  const dogs = Array.from({ length: dogCount }, () => {
    const value = readDog(view, at, bounds);
    at += DOG_BYTES;
    return value;
  });
  const sheep = Array.from({ length: sheepCount }, () => {
    const value = {
      ...readXZ(view, at + 2, bounds), id: view.getUint16(at), yaw: view.getUint8(at + 6) * ANGLE / 255,
      speed: view.getUint8(at + 7) / 20, state: states[view.getUint8(at + 8)]
    };
    at += SHEEP_BYTES;
    return value;
  });
  return { type, epoch, dogs, sheep, at: view.getFloat64(3), seq: view.getUint16(18), full: !!view.getUint8(2),
    timeLeft: view.getUint16(11) / 10, penned: view.getUint16(13) };
}
