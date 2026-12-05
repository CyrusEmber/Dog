import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, normalizePath } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const srcDir = fileURLToPath(new URL('./src', import.meta.url)) + '/';
const DOG_GLB = srcDir + 'assets/models/dog.glb';
const DOG_URL = normalizePath(srcDir + 'assets/models/dog-url.js');
const VIRTUAL = '\0dog-glb-url';

function inlineModels() {
  return {
    name: 'inline-models',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (source === VIRTUAL) return VIRTUAL;
      if (!source.endsWith('dog-url.js')) return null;
      const resolved = await this.resolve(source, importer, { skipSelf: true });
      return resolved && normalizePath(resolved.id).toLowerCase() === DOG_URL.toLowerCase() ? VIRTUAL : null;
    },
    load(id) {
      if (id === VIRTUAL) {
        const data = readFileSync(DOG_GLB).toString('base64');
        return `export default 'data:model/gltf-binary;base64,${data}';`;
      }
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
