/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    reportCompressedSize: true,
    // The lazy game chunk is mostly Three.js; all of it is ~249 KB gzip, just within the 250 KB budget.
    chunkSizeWarningLimit: 860,
  },
  // The promo video project writes thousands of frames while it captures from this dev server.
  server: { watch: { ignored: ['**/promo/**'] } },
  test: {
    exclude: ['**/node_modules/**', 'promo/**'],
    environment: 'node',
  },
});
