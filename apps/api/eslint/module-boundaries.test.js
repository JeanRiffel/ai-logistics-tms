import path from 'node:path';
import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import moduleBoundaries from './module-boundaries.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const src = (file) => path.resolve(import.meta.dirname, '../src', file);
const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
});

ruleTester.run('module-boundaries', moduleBoundaries, {
  valid: [
    {
      name: 'same-module imports are unrestricted',
      filename: src('modules/orders/application/create-order.ts'),
      code: "import { Order } from '../domain/order.js';",
    },
    {
      name: 'cross-module import through the public entry point',
      filename: src('modules/shipments/application/dispatch.ts'),
      code: "import { carriersApi } from '../../carriers/index.js';",
    },
    {
      name: 'registry imports module entry points',
      filename: src('modules/index.ts'),
      code: "import { ordersModule } from './orders/index.js';",
    },
    {
      name: 'shared may import shared',
      filename: src('shared/http/error-handler.ts'),
      code: "import { ApplicationError } from '../errors/application-error.js';",
    },
    {
      name: 'module entry may wire its persistence internally',
      filename: src('modules/orders/index.ts'),
      code: "import { ordersTable } from './infrastructure/persistence/orders.schema.js';",
    },
    {
      name: 'package imports are not this rule’s concern',
      filename: src('modules/orders/http/routes.ts'),
      code: "import Fastify from 'fastify';",
    },
  ],
  invalid: [
    {
      name: 'deep import into another module',
      filename: src('modules/shipments/application/dispatch.ts'),
      code: "import { Carrier } from '../../carriers/domain/carrier.js';",
      errors: [{ messageId: 'deepImport' }],
    },
    {
      name: "direct access to another module's tables",
      filename: src('modules/shipments/infrastructure/shipment-repository.ts'),
      code: "import { carriersTable } from '../../carriers/infrastructure/persistence/carriers.schema.js';",
      errors: [{ messageId: 'deepImport' }],
    },
    {
      name: 'application code outside modules must use the entry point too',
      filename: src('app.ts'),
      code: "import { healthRoutes } from './modules/health/http/health.routes.js';",
      errors: [{ messageId: 'deepImport' }],
    },
    {
      name: 'shared importing a module',
      filename: src('shared/database/database.ts'),
      code: "import { ordersModule } from '../../modules/orders/index.js';",
      errors: [{ messageId: 'sharedImportsModule' }],
    },
    {
      name: 'module entry re-exporting its tables',
      filename: src('modules/orders/index.ts'),
      code: "export * from './infrastructure/persistence/orders.schema.js';",
      errors: [{ messageId: 'persistenceLeak' }],
    },
    {
      name: 'dynamic deep import',
      filename: src('modules/shipments/application/dispatch.ts'),
      code: "await import('../../carriers/domain/carrier.js');",
      errors: [{ messageId: 'deepImport' }],
    },
  ],
});
