/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './': läuft unter jeder Adresse, auch unter https://<user>.github.io/schwimmbad/
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'es2021', chunkSizeWarningLimit: 1000, rollupOptions: { output: { manualChunks: { maplibre: ['maplibre-gl'] } } } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
