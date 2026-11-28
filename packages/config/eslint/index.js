// @ts-check
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Base rules shared by every TypeScript package in the monorepo.
 * Intentionally not type-aware to keep linting fast; type safety is enforced by `pnpm typecheck`.
 */
export const base = defineConfig(
  globalIgnores(['**/dist/**', '**/.next/**', '**/coverage/**', '**/.turbo/**', '**/drizzle/**']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      eqeqeq: ['error', 'always'],
      'no-console': 'warn',
    },
  },
);

/** Rules for code running on Node.js (API, tooling, shared libraries). */
export const node = defineConfig(base, {
  languageOptions: { globals: { ...globals.node } },
});
