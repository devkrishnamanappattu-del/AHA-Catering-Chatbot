import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** Dev server + the local demo page. The embeddable bundle is vite.widget.config.ts. */
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:8787', changeOrigin: true },
      '/admin': { target: 'http://localhost:8787', changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    sourcemap: true,
  },
});
