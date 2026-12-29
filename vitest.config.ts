import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(import.meta.dirname, 'shared/src'),
      '@client': path.resolve(import.meta.dirname, 'client/src'),
      '@server': path.resolve(import.meta.dirname, 'server/src'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/e2e/**'],
    globals: false,
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
