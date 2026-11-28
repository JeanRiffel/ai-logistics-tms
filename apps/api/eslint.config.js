import { node } from '@tms/config/eslint';
import { defineConfig } from 'eslint/config';
import moduleBoundaries from './eslint/module-boundaries.js';

// Infrastructure and transport libraries the domain layer must stay independent of.
const FRAMEWORK_IMPORTS = [
  'fastify',
  'fastify/*',
  'fastify-*',
  '@fastify/*',
  'drizzle-orm',
  'drizzle-orm/*',
  'drizzle-kit',
  'postgres',
  'zod',
  'zod/*',
  '@tms/shared',
];

export default defineConfig(
  node,
  {
    files: ['src/**/*.ts'],
    plugins: { architecture: { rules: { 'module-boundaries': moduleBoundaries } } },
    rules: { 'architecture/module-boundaries': 'error' },
  },
  {
    files: ['src/modules/*/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: FRAMEWORK_IMPORTS,
              message:
                'The domain layer must be pure TypeScript: no Fastify, Drizzle, Zod or HTTP contracts. Define a port and implement it in infrastructure/.',
            },
          ],
        },
      ],
    },
  },
);
