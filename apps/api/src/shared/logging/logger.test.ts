import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { notFoundHandler } from '../http/error-handler.js';
import { buildLoggerOptions, redactUrl } from './logger.js';

describe('redactUrl', () => {
  it.each([
    ['/a', '/a'],
    ['/a?limit=10&status=open', '/a?limit=10&status=open'],
    ['/a?token=s3cret&limit=10', '/a?token=[REDACTED]&limit=10'],
    ['/a?Access-Token=s3cret', '/a?Access-Token=[REDACTED]'],
    ['/a?api%5Fkey=s3cret&apiKey=s3cret', '/a?api%5Fkey=[REDACTED]&apiKey=[REDACTED]'],
    ['/a?password=a=b&password=c', '/a?password=[REDACTED]&password=[REDACTED]'],
    ['/a?%E0%A4%A=1&sig=s3cret', '/a?%E0%A4%A=1&sig=[REDACTED]'],
    ['/a?trackingCode=BR123', '/a?trackingCode=BR123'],
  ])('turns %s into %s', (input, expected) => {
    expect(redactUrl(input)).toBe(expected);
  });
});

describe('logger output', () => {
  let app: FastifyInstance;
  let output: string;

  beforeEach(() => {
    output = '';
    app = Fastify({
      logger: {
        ...buildLoggerOptions({ level: 'info', pretty: false }),
        stream: { write: (line: string) => void (output += line) },
      },
    });
    // As in app.ts. Fastify's default 404 handler would log the raw URL.
    app.setNotFoundHandler(notFoundHandler);
    app.get('/echo', (request) => {
      request.log.info({ headers: request.headers }, 'headers logged on purpose');
      request.log.info({ req: request }, 'request logged on purpose');
      return {};
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const credentials = {
    authorization: 'Bearer secret-1',
    'proxy-authorization': 'Basic secret-2',
    cookie: 'session=secret-3',
    'x-api-key': 'secret-4',
    'x-auth-token': 'secret-5',
  };

  it('keeps credentials out of the logs and tracing fields in them', async () => {
    await app.inject({
      method: 'GET',
      url: '/echo?token=secret-6&limit=5',
      headers: { ...credentials, 'user-agent': 'vitest-agent' },
    });

    expect(output).not.toContain('secret-');
    expect(output).toContain('[REDACTED]');
    expect(output).toContain('/echo?token=[REDACTED]&limit=5');
    expect(output).toContain('"reqId"');
    expect(output).toContain('"method":"GET"');
    expect(output).toContain('vitest-agent');
  });

  it('redacts the URL of unknown routes too', async () => {
    await app.inject({ method: 'GET', url: '/nope?client_secret=secret-7' });

    expect(output).toContain('/nope?client_secret=[REDACTED]');
    expect(output).not.toContain('secret-7');
  });
});
