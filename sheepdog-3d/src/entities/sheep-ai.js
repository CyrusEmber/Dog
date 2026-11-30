import * as THREE from 'three';
import { updateSheepAnimation, triggerBarkJump } from './sheep-animation.js';

const YIELD_DIST  = 8;
const FLEE_DIST   = 11;
const FLEE_SPEED  = 6;
const YIELD_SPEED = 2;

export function initSheepBarkListener(context) {
  context.events.on('dog:bark', ({ pos }) => {
    for (const sheep of context.sheep.list) {
      if (sheep.state === 'penned') continue;
      if (sheep.position.distanceTo(pos) <= FLEE_DIST) {
        sheep.state     = 'flee';
        sheep.fleeTimer = 1.5;
        triggerBarkJump(sheep);
      }
    }
  });
}

export function updateSheepAI(sheep, context, dt) {
  const { dog } = context;
  const distToDog = sheep.position.distanceTo(dog.position);

  // --- state transitions ---
  if (sheep.state === 'flee') {
    sheep.fleeTimer -= dt;
    if (sheep.fleeTimer <= 0) sheep.state = 'roam';
  } else if (sheep.state === 'yield') {
    if (distToDog > YIELD_DIST + 2) sheep.state = 'graze';
  } else if (sheep.state === 'graze' || sheep.state === 'roam') {
    if (distToDog <= YIELD_DIST) sheep.state = 'yield';
  }

  // --- behaviour ---
  const away = new THREE.Vector3()
    .subVectors(sheep.position, dog.position)
    .normalize();

  if (sheep.state === 'flee') {
    sheep.velocity.copy(away.multiplyScalar(FLEE_SPEED));
  } else if (sheep.state === 'yield') {
    sheep.velocity.copy(away.multiplyScalar(YIELD_SPEED));
  } else {
    sheep.velocity.multiplyScalar(0.92);
  }

  sheep.position.x += sheep.velocity.x * dt;
  sheep.position.z += sheep.velocity.z * dt;

  if (context.terrain) {
    const y = context.terrain.getHeightAt(sheep.position.x, sheep.position.z);
    sheep.position.y = y;
  }

  if (sheep.velocity.length() > 0.1) {
    sheep.model.rotation.y = Math.atan2(sheep.velocity.x, sheep.velocity.z);
  }
  
  updateSheepAnimation(sheep, dt);
}
