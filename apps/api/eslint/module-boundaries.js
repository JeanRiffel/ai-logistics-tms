// @ts-check
import path from 'node:path';

/**
 * Enforces the modular-monolith boundaries described in docs/architecture/architecture.md §4.3.
 *
 * Relative import paths are resolved against the importing file, so the rule knows precisely which
 * module both sides belong to (string patterns alone cannot tell `../domain` in the same module from
 * `../../carriers/domain` in another one). Absolute file paths are resolved the same way.
 *
 * Checked syntaxes: `import`, `export … from`, `import()`, `import type`, `import('…')` type
 * queries and `import x = require('…')`.
 *
 * Bare specifiers are ignored: packages (`fastify`, `@tms/shared`) are not module imports. The
 * project defines no path aliases (no tsconfig `paths`, no package.json `imports`; resolution is
 * NodeNext), so an alias cannot reach `src/modules` today. If one is ever added, resolve it here
 * and add tests, otherwise it would silently bypass this rule.
 *
 *   1. Code outside module X may only import X through `modules/X/index.ts`.
 *   2. `src/shared/**` must not import anything from `src/modules/**`.
 *   3. A module's `index.ts` must not re-export its persistence layer (tables stay private).
 */

const SRC_DIR = path.resolve(import.meta.dirname, '../src');
const MODULES_DIR = path.join(SRC_DIR, 'modules');
const SHARED_DIR = path.join(SRC_DIR, 'shared');
const PUBLIC_ENTRY = /^index\.(ts|js)$/;
const PERSISTENCE_DIR = 'infrastructure/persistence/';

/** @param {string} dir @param {string} file */
function isInside(dir, file) {
  const relative = path.relative(dir, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/**
 * @param {string} file absolute path
 * @returns {{ name: string, inner: string } | undefined} module name and path inside the module
 */
function locateModule(file) {
  if (!isInside(MODULES_DIR, file)) return undefined;
  const [name, ...rest] = path.relative(MODULES_DIR, file).split(path.sep);
  // `modules/index.ts` (the registry) belongs to no module.
  if (!name || rest.length === 0) return undefined;
  return { name, inner: rest.join('/') };
}

/** @param {any} node @returns {unknown} */
function literalValue(node) {
  return node?.type === 'Literal' ? node.value : undefined;
}

/** @type {import('eslint').Rule.RuleModule} */
const moduleBoundaries = {
  meta: {
    type: 'problem',
    docs: { description: 'Enforce modular-monolith import boundaries' },
    schema: [],
    messages: {
      deepImport:
        "'{{source}}' reaches into the internals of module '{{module}}'. Import from its public entry point (modules/{{module}}/index.ts) instead.",
      sharedImportsModule:
        "Shared infrastructure must not depend on business modules ('{{source}}'). Invert the dependency: let the module depend on shared.",
      persistenceLeak:
        "A module's public entry point must not re-export its persistence layer ('{{source}}'). Other modules must not access its tables.",
    },
  },

  create(context) {
    const importer = context.filename;
    const importerModule = locateModule(importer);
    const importerIsShared = isInside(SHARED_DIR, importer);
    const importerIsModuleEntry = !!importerModule && PUBLIC_ENTRY.test(importerModule.inner);

    /**
     * @param {import('estree').Node} node
     * @param {unknown} source
     * @param {boolean} isReexport
     */
    function check(node, source, isReexport) {
      if (typeof source !== 'string') return;
      const isRelative = source.startsWith('.');
      if (!isRelative && !path.isAbsolute(source)) return;
      const target = path.resolve(path.dirname(importer), source);

      if (importerIsShared && (target === MODULES_DIR || isInside(MODULES_DIR, target))) {
        context.report({ node, messageId: 'sharedImportsModule', data: { source } });
        return;
      }

      const targetModule = locateModule(target);
      if (!targetModule) return;

      if (importerModule?.name === targetModule.name) {
        if (isReexport && importerIsModuleEntry && targetModule.inner.startsWith(PERSISTENCE_DIR)) {
          context.report({ node, messageId: 'persistenceLeak', data: { source } });
        }
        return;
      }

      if (!PUBLIC_ENTRY.test(targetModule.inner)) {
        context.report({
          node,
          messageId: 'deepImport',
          data: { source, module: targetModule.name },
        });
      }
    }

    return {
      ImportDeclaration: (node) => check(node, node.source.value, false),
      ExportAllDeclaration: (node) => check(node, node.source.value, true),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source.value, true),
      ImportExpression: (node) =>
        node.source.type === 'Literal' && check(node, node.source.value, false),
      // TypeScript-only syntaxes (visited when parsed with @typescript-eslint/parser).
      TSImportType: (node) =>
        check(node, literalValue(node.argument?.literal ?? node.argument), false),
      TSExternalModuleReference: (node) => check(node, literalValue(node.expression), false),
    };
  },
};

export default moduleBoundaries;
