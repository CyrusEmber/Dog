export const NEIGHBOR_COUNT = 7;

export function snapshotFlock(list) {
  return list.filter(sheep => sheep.state !== 'penned').map(sheep => ({
    id: sheep.id,
    model: sheep.model,
    state: sheep.state,
    personality: sheep.personality,
    sizeClass: sheep.sizeClass,
    team: sheep.team,
    signal: sheep.behavior.signal,
    position: sheep.position.clone(),
    velocity: sheep.velocity.clone(),
    heading: sheep.model.rotation.y,
    startedWalking: sheep.startedWalking
  }));
}

export function nearestSheep(sheep, snapshot) {
  const neighbors = [];
  for (const other of snapshot) {
    if (other.id === sheep.id) continue;
    const distanceSq = sheep.position.distanceToSquared(other.position);
    const index = neighbors.findIndex(entry => entry.distanceSq > distanceSq);
    if (index >= 0) neighbors.splice(index, 0, { other, distanceSq });
    else if (neighbors.length < NEIGHBOR_COUNT) neighbors.push({ other, distanceSq });
    if (neighbors.length > NEIGHBOR_COUNT) neighbors.pop();
  }
  return neighbors;
}
