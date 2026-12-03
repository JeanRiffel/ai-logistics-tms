import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Migrates the test database once so parallel integration files do not race on it.
    globalSetup: ['./src/testing/global-setup.ts'],
    include: ['src/**/*.test.ts', 'eslint/**/*.test.js'],
  },
});
