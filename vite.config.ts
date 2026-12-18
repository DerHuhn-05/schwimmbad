/// <reference types="vitest" />
import { defineConfig } from 'vite';

// base './': läuft unter jeder Adresse, auch unter https://<user>.github.io/schwimmbad/
export default defineConfig({
  base: './',
  // Preact statt React: gleiche API, ~40 kB (gzip) weniger. JSX übersetzt esbuild (tsconfig: react-jsx);
  // @types/react bleibt nur für die Typprüfung.
  resolve: {
    alias: [
      { find: /^react-dom\/client$/, replacement: 'preact/compat/client' },
      { find: /^react-dom$/, replacement: 'preact/compat' },
      { find: /^react\/jsx-runtime$/, replacement: 'preact/jsx-runtime' },
      { find: /^react\/jsx-dev-runtime$/, replacement: 'preact/jsx-dev-runtime' },
      { find: /^react$/, replacement: 'preact/compat' },
    ],
  },
  build: { target: 'es2021', chunkSizeWarningLimit: 1100, rollupOptions: { output: { manualChunks: { maplibre: ['maplibre-gl'] } } } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
