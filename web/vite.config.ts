import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.PARTWALL_DEV_API ?? 'http://127.0.0.1:8480';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  build: { outDir: '../dist/web', emptyOutDir: true, target: 'es2022' },
  server: { port: Number(process.env.PARTWALL_DEV_PORT ?? 5173), proxy: { '/api': api, '/mcp': api, '/healthz': api, '/metrics': api } },
});
