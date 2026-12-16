import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // Migrates the test database once so parallel integration files do not race on it.
    globalSetup: ['./src/testing/global-setup.ts'],
    include: ['src/**/*.test.ts', 'eslint/**/*.test.js'],
    // The first test of a file pays for loading the application, which takes more than Vitest's 5 s
    // default when the CPU is shared (a full `pnpm test` runs every workspace at once). A passing
    // test never waits this long; only a hung one does.
    testTimeout: 20_000,
  },
});
