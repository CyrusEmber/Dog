import { readFileSync } from 'node:fs';

const data = readFileSync(new URL('./lamb.glb', import.meta.url)).toString('base64');

export default `data:model/gltf-binary;base64,${data}`;
