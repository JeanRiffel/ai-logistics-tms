import { CarrierSchema, ListCarriersResponseSchema } from '@tms/shared';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../../../shared/database/database.js';
import { buildSignedInTestApp } from '../../../../testing/build-test-app.js';
import { describeWithDatabase, testDatabaseUrl } from '../../../../testing/test-database.js';
import { Carrier } from '../../domain/carrier.js';
import type { Cnpj } from '../../domain/cnpj.js';
import { createDrizzleCarrierRepository } from './drizzle-carrier.repository.js';
import { createDrizzleTrackingSecretRepository } from './drizzle-tracking-secret.repository.js';

const T0 = new Date('2026-12-01T10:00:00.123Z');
const T1 = new Date('2026-12-02T10:00:00.456Z');

function carrier(id: string, legalName: string, cnpj: string) {
  return Carrier.register({ id, legalName, cnpj: cnpj as Cnpj, now: T0 });
}

describeWithDatabase('Drizzle carrier repository (PostgreSQL)', () => {
  let connection: DatabaseConnection;
  let repository: ReturnType<typeof createDrizzleCarrierRepository>;

  beforeAll(async () => {
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 2 });
    // Applies the committed migrations, so the test also proves they match the schema file.
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    repository = createDrizzleCarrierRepository(connection.db);
  });

  beforeEach(async () => {
    await connection.db.execute(sql`truncate table carriers.carriers cascade`);
  });

  afterAll(async () => {
    await connection.close();
  });

  const ID_A = '6f1c1d4e-0000-4000-8000-00000000000a';
  const ID_B = '6f1c1d4e-0000-4000-8000-00000000000b';
  const CNPJ_A = '11222333000181';
  const CNPJ_B = '11444777000161';

  it('stores and reads back a carrier, keeping timestamps to the millisecond', async () => {
    await repository.add(carrier(ID_A, 'Rapido Ltda', CNPJ_A));

    const found = await repository.findById(ID_A);

    expect(found?.snapshot()).toEqual({
      id: ID_A,
      legalName: 'Rapido Ltda',
      tradeName: null,
      cnpj: CNPJ_A,
      active: true,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
  });

  it('finds by CNPJ and returns null when nothing matches', async () => {
    await repository.add(carrier(ID_A, 'Rapido Ltda', CNPJ_A));

    expect((await repository.findByCnpj(CNPJ_A as Cnpj))?.id).toBe(ID_A);
    expect(await repository.findByCnpj(CNPJ_B as Cnpj)).toBeNull();
    expect(await repository.findById(ID_B)).toBeNull();
  });

  it('reports a duplicate CNPJ as a conflict', async () => {
    await repository.add(carrier(ID_A, 'Rapido Ltda', CNPJ_A));

    await expect(repository.add(carrier(ID_B, 'Outra Ltda', CNPJ_A))).rejects.toMatchObject({
      kind: 'conflict',
      code: 'CARRIER_CNPJ_ALREADY_REGISTERED',
    });
  });

  it('saves changes without touching the CNPJ or creation time', async () => {
    const original = carrier(ID_A, 'Rapido Ltda', CNPJ_A);
    await repository.add(original);

    original.update({ legalName: 'Rapido SA', tradeName: 'Rapido', active: false, now: T1 });
    await repository.save(original);

    expect((await repository.findById(ID_A))?.snapshot()).toEqual({
      id: ID_A,
      legalName: 'Rapido SA',
      tradeName: 'Rapido',
      cnpj: CNPJ_A,
      active: false,
      createdAt: T0,
      updatedAt: T1,
      version: 2,
    });
  });

  it('lists ordered by legal name, filtered, paginated, with the total', async () => {
    await repository.add(carrier(ID_A, 'Zeta Ltda', CNPJ_A));
    const alfa = carrier(ID_B, 'Alfa Ltda', CNPJ_B);
    alfa.update({ active: false, now: T1 });
    await repository.add(alfa);

    const all = await repository.list({ limit: 10, offset: 0 });
    const active = await repository.list({ active: true, limit: 10, offset: 0 });
    const second = await repository.list({ limit: 1, offset: 1 });

    expect(all.items.map((c) => c.legalName)).toEqual(['Alfa Ltda', 'Zeta Ltda']);
    expect(all.total).toBe(2);
    expect(active.items.map((c) => c.legalName)).toEqual(['Zeta Ltda']);
    expect(active.total).toBe(1);
    expect(second.items.map((c) => c.legalName)).toEqual(['Zeta Ltda']);
    expect(second.total).toBe(2);
  });

  it('serves the whole HTTP flow through the real adapter', async () => {
    const app = await buildSignedInTestApp(connection);
    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/v1/carriers',
        payload: { legalName: 'Rapido Ltda', cnpj: CNPJ_A },
      });
      expect(created.statusCode).toBe(201);
      const { id } = CarrierSchema.parse(created.json());

      const duplicate = await app.inject({
        method: 'POST',
        url: '/api/v1/carriers',
        payload: { legalName: 'Outra Ltda', cnpj: CNPJ_A },
      });
      expect(duplicate.statusCode).toBe(409);

      await app.inject({
        method: 'PATCH',
        url: `/api/v1/carriers/${id}`,
        payload: { active: false },
      });
      const listed = await app.inject({ method: 'GET', url: '/api/v1/carriers?active=false' });
      expect(ListCarriersResponseSchema.parse(listed.json())).toMatchObject({ total: 1 });
    } finally {
      await app.close();
    }
  });

  it('lets exactly one of two concurrent changes win', async () => {
    await repository.add(carrier(ID_A, 'Rapido Ltda', CNPJ_A));
    const first = (await repository.findById(ID_A)) as Carrier;
    const second = (await repository.findById(ID_A)) as Carrier;
    first.update({ legalName: 'Outro Nome Ltda', now: T1 });
    second.update({ active: false, now: T1 });

    const results = await Promise.allSettled([repository.save(first), repository.save(second)]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'CONCURRENT_MODIFICATION' },
    });
    const winner = results[0].status === 'fulfilled' ? first : second;
    expect((await repository.findById(ID_A))?.snapshot()).toEqual(winner.snapshot());
  });

  it('rotates tracking secrets, keeping at most the current and the previous one', async () => {
    const ID = '6f1c1d4e-0000-4000-8000-00000000000a';
    await repository.add(carrier(ID, '11222333000181', 'Rapido Transportes'));
    const secrets = createDrizzleTrackingSecretRepository(connection.db);
    const at = (hour: number) => new Date(Date.UTC(2026, 11, 16, hour));
    const secret = (n: number) => ({
      id: `6f1c1d4e-0000-4000-8000-00000000010${n}`,
      carrierId: ID,
      sealed: `sealed-${n}`,
      createdAt: at(n),
      expiresAt: null,
    });

    for (const n of [1, 2, 3]) await secrets.rotate(secret(n), at(n + 1));

    const sealed = async (hour: number) =>
      (await secrets.listValid(ID, at(hour))).map((s) => s.sealed).sort();
    expect(await sealed(3)).toEqual(['sealed-2', 'sealed-3']);
    expect(await sealed(4)).toEqual(['sealed-3']);
  });
});
