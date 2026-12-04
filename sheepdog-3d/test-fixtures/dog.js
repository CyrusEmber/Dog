import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createDogFromModel } from '../src/entities/dog.js';

const bytes = await readFile(new URL('../src/assets/models/dog.glb', import.meta.url));
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const { scene } = await new GLTFLoader().parseAsync(buffer, '');

export function createTestDog(context) {
  return createDogFromModel(context, scene.clone());
}

export function getDogLimbs(dog) {
  return ['FR', 'FL', 'BR', 'BL'].map(suffix => ({
    hip: dog.group.getObjectByName(`Leg_${suffix}`),
    paw: dog.group.getObjectByName(`Paw_${suffix}`)
  }));
}
