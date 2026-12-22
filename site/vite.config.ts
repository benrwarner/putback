import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The drawers use the app's own icons and the measured costs, so the site can never drift from the product
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: ['..'] } },
  build: { target: 'es2022' },
});
