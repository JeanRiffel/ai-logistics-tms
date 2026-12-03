import { DrizzleQueryError } from 'drizzle-orm/errors';
import Fastify, { type FastifyInstance } from 'fastify';
import postgres from 'postgres';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { errorHandler } from '../http/error-handler.js';
import { buildLoggerOptions } from './logger.js';

const SECRET = 'Maria Segredo';
const QUERY = 'insert into "orders"."orders" ("recipient") values ($1)';

/** What PostgreSQL reports, with the value echoed everywhere the server may echo it. */
function postgresError() {
  const PostgresError = postgres.PostgresError as unknown as new (
    fields: Record<string, string>,
  ) => Error;
  return new PostgresError({
    message: `invalid input value: "${SECRET}"`,
    severity: 'ERROR',
    code: '23505',
    detail: `Key (name)=(${SECRET}) already exists.`,
    where: `COPY orders, line 1: "${SECRET}"`,
    hint: SECRET,
    constraint_name: 'orders_source_external_reference_unique',
    table_name: 'orders',
  });
}

// A parameter imitating a stack frame must not survive with the real frames.
const queryError = (cause: Error = postgresError()) =>
  new DrizzleQueryError(QUERY, [SECRET, `x\n    at ${SECRET}`], cause);

describe('database errors in logs', () => {
  let app: FastifyInstance;
  let output: string;
  let failure: Error;

  beforeEach(() => {
    output = '';
    app = Fastify({
      logger: {
        ...buildLoggerOptions({ level: 'info', pretty: false }),
        stream: { write: (line: string) => void (output += line) },
      },
    });
    app.setErrorHandler(errorHandler);
    app.get('/fail', () => Promise.reject(failure));
    // The shapes pino accepts; without a message it would copy the error's own.
    app.get('/log', (request) => {
      request.log.error(failure);
      request.log.warn({ err: failure });
      request.log.error({ err: failure }, failure.message);
      return {};
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const errorLine = () =>
    output
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { msg: string; err?: Record<string, unknown> })
      .find((line) => line.err);

  it('logs what identifies an unhandled query failure, and none of its values', async () => {
    failure = queryError();

    const response = await app.inject({ method: 'GET', url: '/fail' });

    expect(response.statusCode).toBe(500);
    expect(output).not.toContain(SECRET);
    const line = errorLine();
    expect(line?.msg).toBe('Unhandled error');
    expect(line?.err).toMatchObject({ type: 'DrizzleQueryError', query: QUERY });
    expect(line?.err?.message).toContain(QUERY);
    expect(line?.err?.stack).toMatch(/\n\s+at /);
    expect(output).toContain('PostgresError');
    expect(output).toContain('23505');
    expect(output).toContain('orders_source_external_reference_unique');
  });

  it.each([
    ['a query error', () => queryError()],
    ['a bare PostgreSQL error', () => postgresError()],
    ['a wrapped query error', () => new Error('Could not save', { cause: queryError() })],
    [
      'a wrapper repeating the message',
      () => {
        const cause = queryError();
        return new Error(`Could not save: ${cause.message}`, { cause });
      },
    ],
    ['an unknown cause of a query', () => queryError(new TypeError(`Cannot encode ${SECRET}`))],
  ])('keeps values out for every way of logging %s', async (_name, build) => {
    failure = build();

    await app.inject({ method: 'GET', url: '/log' });

    expect(errorLine()).toBeDefined();
    expect(output).not.toContain(SECRET);
  });

  it('keeps the connection failure code of a query', async () => {
    failure = queryError(Object.assign(new Error('connect failed'), { code: 'ECONNREFUSED' }));

    await app.inject({ method: 'GET', url: '/fail' });

    expect(output).toContain('ECONNREFUSED');
  });

  it('leaves other errors as they are', async () => {
    failure = new Error('Something else broke', { cause: new Error('root cause') });

    await app.inject({ method: 'GET', url: '/log' });

    expect(output).toContain('Something else broke');
    expect(output).toContain('root cause');
  });
});
