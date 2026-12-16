import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  // The tsconfig keeps JSX for Next.js to compile; tests need it compiled here.
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/testing/vitest.setup.ts'],
    // Above `asyncUtilTimeout` in the setup file, with room for several waits in one test.
    testTimeout: 20_000,
  },
});
