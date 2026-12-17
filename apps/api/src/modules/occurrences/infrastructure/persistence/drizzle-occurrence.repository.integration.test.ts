import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../../../shared/database/database.js';
import { describeWithDatabase, testDatabaseUrl } from '../../../../testing/test-database.js';
import { Occurrence } from '../../domain/occurrence.js';
import { openInput, OTHER_SHIPMENT_ID, step } from '../../testing/occurrence-fixtures.js';
import { createDrizzleOccurrenceRepository } from './drizzle-occurrence.repository.js';

const ID_A = '6f1c1d4e-0000-4000-8000-00000000000a';
const ID_B = '6f1c1d4e-0000-4000-8000-00000000000b';
let n = 0;
const occurrence = (id: string, overrides = {}) =>
  Occurrence.open(
    openInput({
      id,
      actionId: `6f1c1d4e-0000-4000-8000-${String(2000 + ++n).padStart(12, '0')}`,
      now: new Date('2026-12-01T10:00:00.123Z'),
      ...overrides,
    }),
  );

describeWithDatabase('Drizzle occurrence repository (PostgreSQL)', () => {
  let connection: DatabaseConnection;
  let repository: ReturnType<typeof createDrizzleOccurrenceRepository>;

  beforeAll(async () => {
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 2 });
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    repository = createDrizzleOccurrenceRepository(connection.db);
  });

  beforeEach(async () => {
    await connection.db.execute(
      sql`truncate table occurrences.occurrence_actions, occurrences.occurrences`,
    );
  });

  afterAll(async () => {
    await connection.close();
  });

  it('stores an occurrence with its history and reads it back', async () => {
    const created = occurrence(ID_A);
    await repository.add(created);

    expect((await repository.findById(ID_A))?.snapshot()).toEqual(created.snapshot());
    expect(await repository.findById(ID_B)).toBeNull();
  });

  it('stores new history as verified and reads rows written without the flag as unverified', async () => {
    const o = occurrence(ID_A);
    await repository.add(o);
    // A row as written before the actor came from the caller: the column is not given.
    await connection.db.execute(sql`
      insert into occurrences.occurrence_actions (id, occurrence_id, kind, actor, to_status, created_at)
      values ('6f1c1d4e-0000-4000-8000-0000000000f1', ${ID_A}, 'note', 'declared-name', 'open',
              '2026-12-01T11:00:00Z')`);

    const actions = (await repository.findById(ID_A))?.snapshot().actions;
    expect(actions?.map((a) => [a.actor, a.verified])).toEqual([
      ['ana', true],
      ['declared-name', false],
    ]);
  });

  it('saves each step, appending history without rewriting it', async () => {
    const o = occurrence(ID_A);
    await repository.add(o);
    o.assign('bruno', step());
    await repository.save(o);
    o.resolve('delivered', 'Delivered', step());
    await repository.save(o);

    const stored = (await repository.findById(ID_A))?.snapshot();
    expect(stored).toEqual(o.snapshot());
    expect(stored?.actions.map((a) => a.kind)).toEqual(['opened', 'assigned', 'resolved']);
  });

  it('allows one active occurrence per shipment, type and cause, and another once closed', async () => {
    await repository.add(occurrence(ID_A));
    await expect(repository.add(occurrence(ID_B))).rejects.toMatchObject({
      code: 'OCCURRENCE_ALREADY_OPEN',
    });
    await expect(
      repository.add(occurrence(ID_B, { shipmentId: OTHER_SHIPMENT_ID })),
    ).resolves.toBeUndefined();

    const first = (await repository.findById(ID_A)) as Occurrence;
    first.close('false_positive', step(), 'Misfired');
    await repository.save(first);
    await expect(
      repository.add(occurrence('6f1c1d4e-0000-4000-8000-00000000000c')),
    ).resolves.toBeUndefined();
  });

  it('refuses to reopen into an active duplicate and keeps the stored state', async () => {
    const first = occurrence(ID_A);
    await repository.add(first);
    first.close('false_positive', step(), 'Misfired');
    await repository.save(first);
    await repository.add(occurrence(ID_B));

    first.reopen(step());
    await expect(repository.save(first)).rejects.toMatchObject({ code: 'OCCURRENCE_ALREADY_OPEN' });

    const stored = (await repository.findById(ID_A))?.snapshot();
    expect(stored?.status).toBe('closed');
    expect(stored?.actions.map((a) => a.kind)).toEqual(['opened', 'closed']);
  });

  it('lists newest first with filters and a total', async () => {
    await repository.add(occurrence(ID_A, { now: new Date('2026-12-01T10:00:00.000Z') }));
    await repository.add(
      occurrence(ID_B, {
        cause: 'other',
        severity: 'high',
        now: new Date('2026-12-01T11:00:00.000Z'),
      }),
    );

    const all = await repository.list({ limit: 10, offset: 0 });
    expect(all.items.map((o) => o.id)).toEqual([ID_B, ID_A]);
    expect(all.total).toBe(2);
    expect(all.items[0]?.snapshot().actions).toHaveLength(1);

    const high = await repository.list({ severity: 'high', limit: 10, offset: 0 });
    expect(high.items.map((o) => o.id)).toEqual([ID_B]);
    expect((await repository.list({ limit: 1, offset: 1 })).items[0]?.id).toBe(ID_A);
  });

  it('lets exactly one of two concurrent steps win, even when the status does not change', async () => {
    await repository.add(occurrence(ID_A));
    const first = (await repository.findById(ID_A)) as Occurrence;
    const second = (await repository.findById(ID_A)) as Occurrence;
    first.assign('bruno', step());
    second.addNote('Called the carrier', step());

    const results = await Promise.allSettled([repository.save(first), repository.save(second)]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { code: 'CONCURRENT_MODIFICATION' },
    });
    const winner = results[0].status === 'fulfilled' ? first : second;
    expect((await repository.findById(ID_A))?.snapshot()).toEqual(winner.snapshot());
    // The loser's history entry was rolled back with its change.
    expect((await repository.findById(ID_A))?.snapshot().actions).toHaveLength(2);
  });
  it('summarizes over every occurrence by status and severity', async () => {
    expect(await repository.summarize()).toEqual({});

    await repository.add(occurrence(ID_A, { severity: 'high', cause: 'a' }));
    const assigned = occurrence(ID_B, { severity: 'high', cause: 'b' });
    await repository.add(assigned);
    assigned.assign('bruno', step());
    await repository.save(assigned);
    await repository.add(
      occurrence('6f1c1d4e-0000-4000-8000-00000000000c', {
        severity: 'critical',
        cause: 'c',
        shipmentId: OTHER_SHIPMENT_ID,
      }),
    );

    expect(await repository.summarize()).toEqual({
      open: { high: 1, critical: 1 },
      in_progress: { high: 1 },
    });
  });
});
