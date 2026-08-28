import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The embeddable build.
 *
 * One IIFE file, React bundled in, CSS inlined as a string (see src/mount.tsx),
 * so the restaurant's site needs exactly one tag:
 *
 *   <script src="https://your-host/embed/aha-catering.js"
 *           data-api-base="https://your-host" defer></script>
 *
 * `cssCodeSplit: false` plus the `?inline` import means no stylesheet asset is
 * emitted at all — there is nothing else to host or keep in sync.
 */
export default defineConfig({
  plugins: [react()],
  define: {
    // React reads this; without it the IIFE build ships dev warnings.
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: 'dist/widget',
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: true,
    lib: {
      entry: 'src/main.tsx',
      name: 'AhaCatering',
      formats: ['iife'],
      fileName: () => 'aha-catering.js',
    },
    rollupOptions: {
      output: {
        // No hashing: the script tag on the restaurant's page is written once
        // and must keep working across deploys.
        entryFileNames: 'aha-catering.js',
        assetFileNames: 'aha-catering.[ext]',
      },
    },
  },
});
