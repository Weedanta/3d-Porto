/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    reportCompressedSize: true,
    // The lazy game chunk is mostly Three.js (~150 KB gzip), within the PRD budget of 250 KB.
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'node',
  },
});
