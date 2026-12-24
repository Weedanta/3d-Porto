/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    reportCompressedSize: true,
    // The lazy game chunk is mostly Three.js; all of it is ~282 KB gzip. Keep it under 290 KB.
    chunkSizeWarningLimit: 960,
  },
  // The promo video project writes thousands of frames while it captures from this dev server.
  server: { watch: { ignored: ['**/promo/**'] } },
  test: {
    exclude: ['**/node_modules/**', 'promo/**'],
    environment: 'node',
  },
});
