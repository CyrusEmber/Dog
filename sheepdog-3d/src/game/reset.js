import { getDogs } from '../entities/dogs.js';

export function captureWorldSpawn(context) {
  context.dogSpawns = new Map(getDogs(context).map((dog, index) =>
    [dog.id ?? index, { pos: dog.position.clone(), yaw: dog.yaw }]));
  context.sheep?.captureSpawn?.();
}

export function resetWorld(context) {
  if (!context.dogSpawns || context.sheep?.list.some(sheep => !sheep.spawnPosition)) {
    throw new Error('resetWorld: captureWorldSpawn must run first');
  }
  context.flow?.reset?.();
  context.sheep?.reset?.();
  getDogs(context).forEach((dog, i) => {
    const spawn = context.dogSpawns.get(dog.id ?? i);
    if (spawn) dog.reset?.(spawn.pos, spawn.yaw);
  });
  context.terrain?.grazing?.reset?.();
  context.dogCamera?.restartIntro?.();
  context.events.emit('game:reset');
  context.input?.setEnabled?.(true);
}
