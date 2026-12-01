import * as THREE from 'three';
import { createSheepModel, generateBodyWidth, generateVariant } from './sheep-model.js';
import { createSheepBehavior, updateSheepAI } from './sheep-ai.js';
import { initializeSheepAnimation, updateSheepAnimation } from './sheep-animation.js';
import { keepSheepClearOfDog } from './animal-contact.js';

const DEFAULT_SPAWN = [
  { pos: [10, 10], personality: 'normal' },
  { pos: [12, 10], personality: 'normal' },
  { pos: [14, 10], personality: 'normal' },
  { pos: [10, 15], personality: 'normal' },
  { pos: [12, 15], personality: 'normal' },
  { pos: [14, 15], personality: 'normal' },
  { pos: [20, 10], personality: 'normal' },
  { pos: [22, 10], personality: 'normal' },
  { pos: [20, 15], personality: 'normal' },
  { pos: [22, 15], personality: 'normal' },
  { pos: [30, 10], personality: 'normal' },
  { pos: [30, 15], personality: 'normal' }
];

export function createSheepManager(context, spawnList) {
  const { scene, weather } = context;
  const list = [];
  const mouthPosition = new THREE.Vector3();

  function spawn(pos, personality = 'normal') {
    const rng     = context.rng.fork();
    const variant = generateVariant(rng);
    // 先保留旧的行为和动画分流，再抽取新增的体型变化。
    const behaviorRng = rng.fork();
    const animationRng = rng.fork();
    const model = createSheepModel({ ...variant, bodyWidth: generateBodyWidth(rng.fork()) });

    const initY = context.terrain
      ? context.terrain.getHeightAt(pos[0], pos[1])
      : 0;
    model.position.set(pos[0], initY, pos[1]);
    scene.add(model);
    
    if (weather && weather.registerMaterial && model.userData.materials) {
      for (const mat of model.userData.materials) {
        weather.registerMaterial(mat);
      }
    }

    const sheep = {
      id:           list.length,
      model,
      position:     model.position,
      velocity:     new THREE.Vector3(),
      state:        'graze',
      behavior:     createSheepBehavior(behaviorRng),
      personality,
      fleeTimer:    0,
      prevPosition: model.position.clone()
    };
    initializeSheepAnimation(sheep, animationRng, context.terrain);
    list.push(sheep);
    return sheep;
  }

  for (const { pos, personality } of (spawnList || DEFAULT_SPAWN)) spawn(pos, personality);

  function checkPen(sheep) {
    if (!context.pen?.hasCrossed(sheep.position, sheep.prevPosition)) return;
    sheep.state = 'penned';
    sheep.velocity.set(0, 0, 0);
    context.events.emit('sheep:penned', { id: sheep.id });
  }

  return {
    list,
    spawn,
    moveContact(sheep, x, z) {
      sheep.prevPosition.copy(sheep.position);
      sheep.position.set(x, context.terrain?.getHeightAt(x, z) ?? sheep.position.y, z);
      checkPen(sheep);
    },
    get active() {
      return (context.flow?.state ?? 'playing') === 'playing' && !context.levelSelect?.overlay.isConnected;
    },

    update(dt) {
      if (!this.active) return;
      const terrain = context.terrain;
      const grazing = terrain?.grazing;
      for (const sheep of list) {
        if (sheep.state !== 'penned') {
          sheep.prevPosition.copy(sheep.position);
          updateSheepAI(sheep, context, dt);
          keepSheepClearOfDog(context, sheep, sheep.prevPosition, dt);
          checkPen(sheep);
        }
        const bite = updateSheepAnimation(sheep, terrain, dt);
        if (bite && grazing) {
          sheep.model.userData.mouth.getWorldPosition(mouthPosition);
          grazing.bite(mouthPosition.x, mouthPosition.z);
        }
      }
      grazing?.flush();
      context.dog?.syncRide?.();
    }
  };
}
