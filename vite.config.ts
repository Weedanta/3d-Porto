/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    reportCompressedSize: true,
    // The lazy game chunk is mostly Three.js; all of it is ~212 KB gzip, within the 250 KB budget.
    chunkSizeWarningLimit: 800,
  },
  test: {
    environment: 'node',
  },
});
