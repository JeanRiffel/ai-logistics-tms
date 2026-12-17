import { ApiErrorResponseSchema } from '@tms/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createInMemoryIdentityRepository,
  createUserAdmin,
  ROLE_PERMISSIONS,
  ROLES,
  type Role,
} from './modules/identity/index.js';
import type { Permission } from './shared/application/authorization.js';
import { PUBLIC_ROUTES } from './shared/http/authentication.js';
import type { AppInstance } from './shared/http/types.js';
import { buildTestApp, createFakeDatabase } from './testing/build-test-app.js';
import { CALLER } from './testing/callers.js';

const ID = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';
const PERIOD = 'from=2026-12-01T00:00:00Z&to=2026-12-02T00:00:00Z';
const ORDER = {
  source: 'store',
  externalReference: 'PED-1',
  recipient: { name: 'Maria', document: '12345678901' },
  deliveryAddress: {
    street: 'Rua A',
    number: '1',
    district: 'Centro',
    city: 'São Paulo',
    state: 'SP',
    cep: '01001000',
  },
  items: [{ sku: 'A', description: 'Item', quantity: 1, unitValueCents: 100 }],
  declaredValueCents: 100,
};

/** Each protected operation, the permission it takes and a request that passes validation. */
const OPERATIONS: [route: string, permission: Permission, body?: object, query?: string][] = [
  ['POST /api/v1/carriers', 'carriers:write', { legalName: 'Rapido Ltda', cnpj: '11222333000181' }],
  ['GET /api/v1/carriers', 'carriers:read'],
  ['GET /api/v1/carriers/{id}', 'carriers:read'],
  ['PATCH /api/v1/carriers/{id}', 'carriers:write', { active: false }],
  ['POST /api/v1/orders', 'orders:write', ORDER],
  ['GET /api/v1/orders', 'orders:read'],
  ['GET /api/v1/orders/summary', 'orders:read', undefined, PERIOD],
  ['GET /api/v1/orders/{id}', 'orders:read'],
  ['POST /api/v1/orders/{id}/cancel', 'orders:write', {}],
  ['POST /api/v1/quotations', 'freight:write', { orderId: ID }],
  ['GET /api/v1/quotations', 'freight:read'],
  ['GET /api/v1/quotations/{id}', 'freight:read'],
  ['POST /api/v1/quotations/{id}/select', 'freight:write', { quoteId: ID }],
  ['POST /api/v1/shipments', 'shipments:write', { quotationId: ID }],
  ['GET /api/v1/shipments', 'shipments:read'],
  ['GET /api/v1/shipments/summary', 'shipments:read', undefined, PERIOD],
  ['GET /api/v1/shipments/{id}', 'shipments:read'],
  ['POST /api/v1/shipments/{id}/dispatch', 'shipments:write', { trackingCode: 'TRK-1' }],
  ['POST /api/v1/shipments/{id}/cancel', 'shipments:write', {}],
  ['GET /api/v1/shipments/{shipmentId}/tracking', 'tracking:read'],
  [
    'POST /api/v1/occurrences',
    'occurrences:write',
    {
      shipmentId: ID,
      type: 'delay',
      severity: 'low',
      cause: 'hub',
      description: 'Late',
      actor: 'ana',
    },
  ],
  ['GET /api/v1/occurrences', 'occurrences:read'],
  ['GET /api/v1/occurrences/summary', 'occurrences:read'],
  ['GET /api/v1/occurrences/{id}', 'occurrences:read'],
  [
    'POST /api/v1/occurrences/{id}/assign',
    'occurrences:write',
    { assignee: 'bruno', actor: 'ana' },
  ],
  ['POST /api/v1/occurrences/{id}/notes', 'occurrences:write', { note: 'Called', actor: 'ana' }],
  [
    'POST /api/v1/occurrences/{id}/resolve',
    'occurrences:write',
    { outcome: 'delivered', summary: 'Done', actor: 'ana' },
  ],
  [
    'POST /api/v1/occurrences/{id}/close',
    'occurrences:write',
    { reason: 'false_positive', actor: 'ana' },
  ],
  ['POST /api/v1/occurrences/{id}/reopen', 'occurrences:write', { actor: 'ana' }],
];

/** Signing in is all these take. */
const SESSION_ROUTES = ['GET /api/v1/auth/session', 'POST /api/v1/auth/sessions/end'];

const PASSWORD = 'a test-only password';

describe('authorization by role', () => {
  let app: AppInstance;
  const tokens = new Map<Role | 'nobody', string>();

  beforeAll(async () => {
    const identity = createInMemoryIdentityRepository();
    app = await buildTestApp(createFakeDatabase(), { RATE_LIMIT_ENABLED: 'false' }, { identity });
    const { createUser } = createUserAdmin({ db: {} as never, repository: identity });
    const signIn = async (who: Role | 'nobody', role: Role) => {
      const email = `${who}@example.com`;
      await createUser(CALLER, { email, name: who, role, password: PASSWORD });
      const response = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/sessions',
        payload: { email, password: PASSWORD },
      });
      tokens.set(who, response.json<{ token: string }>().token);
    };
    for (const role of ROLES) await signIn(role, role);
    await signIn('nobody', 'viewer');
    // Four users are hashed with scrypt; as slow as a first test on a shared CPU.
  }, 20_000);

  afterAll(() => app.close());

  const send = (who: Role | 'nobody', route: string, body?: object, query?: string) => {
    const [method = '', path = ''] = route.split(' ');
    return app.inject({
      method: method as 'GET' | 'POST' | 'PATCH',
      url: path.replace(/\{\w+\}/g, ID) + (query ? `?${query}` : ''),
      headers: { authorization: `Bearer ${tokens.get(who)}` },
      ...(body && { payload: body }),
    });
  };

  const expectForbidden = async (response: Awaited<ReturnType<typeof send>>) => {
    expect(response.statusCode).toBe(403);
    expect(ApiErrorResponseSchema.parse(response.json()).error.code).toBe('FORBIDDEN');
  };

  it('covers every protected route', async () => {
    const documented = Object.entries(app.swagger().paths ?? {}).flatMap(([path, operations]) =>
      Object.keys(operations ?? {}).map((method) => `${method.toUpperCase()} ${path}`),
    );
    const protectedRoutes = documented.filter(
      (route) => !PUBLIC_ROUTES.has(route.replace(/\{(\w+)\}/g, ':$1')),
    );

    expect([...OPERATIONS.map(([route]) => route), ...SESSION_ROUTES].sort()).toEqual(
      protectedRoutes.sort(),
    );
  });

  it.each(OPERATIONS)('%s takes %s', async (route, permission, body, query) => {
    for (const role of ROLES) {
      const response = await send(role, route, body, query);
      if (ROLE_PERMISSIONS[role].includes(permission)) {
        // Past the permission check the fake database fails; only the refusal matters here.
        expect(response.statusCode, role).not.toBe(403);
      } else {
        await expectForbidden(response);
      }
    }
  });

  // No role lacks a read permission, so take them all from the viewer's session for these.
  it.each(OPERATIONS)('answers 403 to %s without permissions', async (route, _p, body, query) => {
    const viewer = ROLE_PERMISSIONS.viewer;
    ROLE_PERMISSIONS.viewer = [];
    try {
      await expectForbidden(await send('nobody', route, body, query));
    } finally {
      ROLE_PERMISSIONS.viewer = viewer;
    }
  });

  it('lets a viewer change nothing', () => {
    expect(ROLE_PERMISSIONS.viewer.filter((p) => !p.endsWith(':read'))).toEqual([]);
  });

  it('keeps carriers from an operator', () => {
    expect(ROLE_PERMISSIONS.operator).not.toContain('carriers:write');
  });

  it('tells the caller what it may do', async () => {
    const response = await send('operator', 'GET /api/v1/auth/session');

    expect(response.json()).toMatchObject({
      user: { name: 'operator' },
      permissions: ROLE_PERMISSIONS.operator,
    });
    expect(response.headers['cache-control']).toBe('no-store');
  });
});
