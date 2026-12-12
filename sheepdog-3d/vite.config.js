import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const srcDir = fileURLToPath(new URL('./src', import.meta.url)) + '/';
const modelUrls = new Map(['dog', 'lamb'].map(name => [
  normalizePath(srcDir + 'assets/models/' + name + '-url.js').toLowerCase(),
  srcDir + 'assets/models/' + name + '.glb'
]));

function inlineModels() {
  return {
    name: 'inline-models',
    enforce: 'pre',
    load(id) {
      const path = modelUrls.get(normalizePath(id).toLowerCase());
      if (!path) return;
      this.addWatchFile(path);
      const data = readFileSync(path).toString('base64');
      return `export default 'data:model/gltf-binary;base64,${data}';`;
    }
  };
}

export default defineConfig(({ mode }) => {
  const editor = mode === 'editor';
  const page = editor ? './editor.html' : './index.html';
  return {
    define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
    plugins: [inlineModels(), viteSingleFile()],
    build: {
      emptyOutDir: !editor,
      rollupOptions: {
        input: fileURLToPath(new URL(page, import.meta.url))
      }
    }
  };
});
