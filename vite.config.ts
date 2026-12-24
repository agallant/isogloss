import { defineConfig } from 'vitest/config';
import { pwa } from './pwa/plugin.ts';

const base = process.env.BASE_PATH || '/';

export default defineConfig({
  base,
  define: {
    __BUILD_SHA__: JSON.stringify(process.env.BUILD_SHA ?? 'dev'),
    __BUILD_LABEL__: JSON.stringify(process.env.BUILD_LABEL ?? 'local'),
  },
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  build: { outDir: process.env.BUILD_DIR || 'dist', target: 'es2022', assetsInlineLimit: 0 },
  plugins: [pwa(base)],
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 120_000 },
});
