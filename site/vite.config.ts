import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
// The page uses the app's own icons and measured costs, and /demo is the app itself, so the site cannot drift from the product
export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react()],
  resolve: {
    alias: [
      { find: 'node:crypto', replacement: here('demo/uuid.ts') },
      { find: /^occt-import-js\/.*\.wasm\?url$/, replacement: here('demo/no-step.ts') },
      { find: /^occt-import-js$/, replacement: here('demo/no-step.ts') },
      { find: /^zxing-wasm\/reader(\/.*)?(\?url)?$/, replacement: here('demo/no-scan.ts') },
    ],
    // Files in ../web find their packages here, because only this folder is installed when the site is built
    dedupe: ['react', 'react-dom', 'three', '@tabler/icons-react', '@fontsource-variable/archivo'],
  },
  server: { fs: { allow: ['..'] } },
  worker: { format: 'es' as const },
  build: { target: 'es2022', ...(!isSsrBuild && { rollupOptions: { input: { main: here('index.html'), demo: here('demo/index.html') } } }) },
}));
