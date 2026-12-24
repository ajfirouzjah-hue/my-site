import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// base './' + singlefile => dist/index.html is a portable, fully offline app
// (fonts, JS and CSS are inlined), which also makes file:// preview work.
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
  build: {
    target: 'es2022',
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 8000,
  },
  // `npm test` runs the unit suite only; the platform API suite runs via `npm run platform:test`.
  test: { include: ['tests/unit.test.ts'] },
  server: { port: 5173, host: '127.0.0.1' },
  preview: { port: 4173, host: '127.0.0.1' },
});
