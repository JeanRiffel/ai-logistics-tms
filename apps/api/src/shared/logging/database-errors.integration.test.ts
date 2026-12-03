import { sql } from 'drizzle-orm';
import Fastify from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseConnection, type DatabaseConnection } from '../database/database.js';
import { buildLoggerOptions } from './logger.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const SECRET = 'Maria Segredo';

// Real driver errors: their shape is what the sanitizer depends on.
describe.skipIf(!testDatabaseUrl)('database errors in logs (PostgreSQL)', () => {
  let connection: DatabaseConnection;

  beforeAll(() => {
    // One connection, so the temporary table is visible to every statement.
    connection = createDatabaseConnection({ url: testDatabaseUrl as string, poolMax: 1 });
  });

  afterAll(async () => {
    await connection.close();
  });

  async function logFailureOf(run: () => Promise<unknown>): Promise<string> {
    let output = '';
    const app = Fastify({
      logger: {
        ...buildLoggerOptions({ level: 'info', pretty: false }),
        stream: { write: (line: string) => void (output += line) },
      },
    });
    const error = await run().then(
      () => undefined,
      (failure: unknown) => failure,
    );
    // The premise of the test: unsanitized, the error carries the value.
    expect(String(error)).toContain(SECRET);
    app.log.error({ err: error }, 'Unhandled error');
    await app.close();
    return output;
  }

  it('omits a value that PostgreSQL quotes in its message', async () => {
    const output = await logFailureOf(() => connection.db.execute(sql`select ${SECRET}::integer`));

    expect(output).not.toContain(SECRET);
    expect(output).toContain('22P02');
    expect(output).toContain('select $1::integer');
  });

  it('omits the row that PostgreSQL echoes in the detail of a violation', async () => {
    await connection.db.execute(
      sql`create temporary table log_probe (name text constraint log_probe_name_unique unique)`,
    );
    await connection.db.execute(sql`insert into log_probe values (${SECRET})`);

    const output = await logFailureOf(() =>
      connection.db.execute(sql`insert into log_probe values (${SECRET})`),
    );

    expect(output).not.toContain(SECRET);
    expect(output).toContain('23505');
    expect(output).toContain('log_probe_name_unique');
  });
});
