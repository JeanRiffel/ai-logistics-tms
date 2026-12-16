import { configure } from '@testing-library/dom';

/**
 * How long `findBy*` and `waitFor` wait. Testing Library's 1 s default is too tight for the form
 * tests when the CPU is shared (a full `pnpm test` runs every workspace at once): a form action
 * that settles in ~150 ms on an idle machine then takes more than a second. A passing test never
 * waits this long; only a real failure does. Keep `testTimeout` (vitest.config.ts) well above it,
 * so that such a failure reports what was not found instead of a bare test timeout.
 */
configure({ asyncUtilTimeout: 5_000 });
