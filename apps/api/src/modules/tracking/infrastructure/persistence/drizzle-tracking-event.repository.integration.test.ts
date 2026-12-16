import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from '../../../../shared/database/database.js';
import { describeWithDatabase, testDatabaseUrl } from '../../../../testing/test-database.js';
import { TrackingEvent } from '../../domain/tracking-event.js';
import { eventInput, HOUR, SHIPMENT_ID } from '../../testing/tracking-fixtures.js';
import { createDrizzleTrackingEventRepository } from './drizzle-tracking-event.repository.js';

const T0 = new Date('2026-12-01T10:00:00.123Z');
let counter = 0;
const event = (overrides = {}, shipmentId: string | null = SHIPMENT_ID) =>
  TrackingEvent.record({
    ...eventInput(overrides),
    id: `6f1c1d4e-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    shipmentId,
    now: new Date(T0.getTime() + counter),
  });

describeWithDatabase('Drizzle tracking event repository (PostgreSQL)', () => {
  let connection: DatabaseConnection;
  let repository: ReturnType<typeof createDrizzleTrackingEventRepository>;

  beforeAll(async () => {
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 2 });
    await migrate(connection.db, {
      migrationsFolder: './drizzle',
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    });
    repository = createDrizzleTrackingEventRepository(connection.db);
  });

  beforeEach(async () => {
    await connection.db.execute(sql`truncate table tracking.tracking_events`);
  });

  afterAll(async () => {
    await connection.close();
  });

  it('stores an event and reads it back with millisecond timestamps', async () => {
    const stored = event({ occurredAt: new Date(T0.getTime() + HOUR + 7) });
    expect(await repository.add(stored)).toMatchObject({ duplicate: false });

    const [found] = await repository.listByShipment(SHIPMENT_ID);
    expect(found?.snapshot()).toEqual(stored.snapshot());
  });

  it('ignores a duplicate report and returns the stored one', async () => {
    const first = event();
    await repository.add(first);
    const second = event({ rawReference: 'mock:other' });

    const result = await repository.add(second);

    expect(result.duplicate).toBe(true);
    expect(result.event.id).toBe(first.id);
    expect(await repository.listByShipment(SHIPMENT_ID)).toHaveLength(1);
  });

  it('treats a different status or time as another event', async () => {
    await repository.add(event());
    await repository.add(event({ carrierStatus: 'Delivered' }));
    await repository.add(event({ occurredAt: new Date(T0.getTime() + 2 * HOUR) }));

    expect(await repository.listByShipment(SHIPMENT_ID)).toHaveLength(3);
  });

  it('lists a shipment timeline by carrier time, arrival time, then id', async () => {
    const late = event({ carrierStatus: 'C', occurredAt: new Date(T0.getTime() + 3 * HOUR) });
    const early = event({ carrierStatus: 'A', occurredAt: new Date(T0.getTime() + HOUR) });
    const middle = event({ carrierStatus: 'B', occurredAt: new Date(T0.getTime() + 2 * HOUR) });
    for (const e of [late, early, middle]) await repository.add(e);

    const timeline = await repository.listByShipment(SHIPMENT_ID);

    expect(timeline.map((e) => e.snapshot().carrierStatus)).toEqual(['A', 'B', 'C']);
  });

  it('finds an event by id', async () => {
    const stored = event();
    await repository.add(stored);

    expect((await repository.findById(stored.id))?.snapshot()).toEqual(stored.snapshot());
    expect(await repository.findById('6f1c1d4e-0000-4000-8000-0000000000ff')).toBeNull();
  });

  it('keeps unmatched events out of any shipment timeline', async () => {
    await repository.add(event({}, null));

    expect(await repository.listByShipment(SHIPMENT_ID)).toEqual([]);
  });

  it('counts and purges unmatched events only, and recognizes a stored report', async () => {
    const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);
    const recordedAt = (hours: number, carrierStatus: string, shipmentId: string | null = null) =>
      TrackingEvent.record({
        ...eventInput({ carrierStatus }),
        id: `6f1c1d4e-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
        shipmentId,
        now: at(hours),
      });
    const unmatched = recordedAt(1, 'U1');
    await repository.add(unmatched);
    await repository.add(recordedAt(5, 'U2'));
    await repository.add(recordedAt(1, 'M', SHIPMENT_ID));
    const { carrierId } = unmatched.snapshot();

    expect(await repository.isRecorded(unmatched)).toBe(true);
    expect(await repository.isRecorded(recordedAt(1, 'never'))).toBe(false);
    expect(await repository.countUnmatchedSince(carrierId, at(1))).toBe(2);
    expect(await repository.countUnmatchedSince(carrierId, at(2))).toBe(1);

    expect(await repository.deleteUnmatchedBefore(at(5))).toBe(1);
    expect(await repository.findById(unmatched.id)).toBeNull();
    expect(await repository.listByShipment(SHIPMENT_ID)).toHaveLength(1);
  });
});
