import type { FastifyRequest } from 'fastify';
import { describe, expect, it } from 'vitest';
import { rejectUnstorableText } from './reject-unstorable-text.js';

const check = (body: unknown, query: unknown = {}) =>
  rejectUnstorableText({ body, query } as FastifyRequest);

describe('rejectUnstorableText', () => {
  it('accepts accents, emoji, line breaks, other types and a missing body', async () => {
    await expect(
      check({ a: 'João 🚚\n\t', b: [1, true, null, {}] }, { q: 'x' }),
    ).resolves.toBeUndefined();
    await expect(check(undefined)).resolves.toBeUndefined();
  });

  it.each([
    ['NUL', 'a\u0000b'],
    ['a lone high surrogate', 'a\ud800'],
    ['a lone low surrogate', '\udc00a'],
  ])('refuses %s, naming the field', async (_label, value) => {
    await expect(check({ items: [{ sku: value }] })).rejects.toMatchObject({
      kind: 'validation',
      details: [expect.objectContaining({ path: 'body.items.0.sku' })],
    });
  });

  it('checks the query string, including repeated parameters', async () => {
    await expect(check(undefined, { assignee: ['ok', '\u0000'] })).rejects.toMatchObject({
      details: [expect.objectContaining({ path: 'querystring.assignee.1' })],
    });
  });

  it('survives a very deeply nested body', async () => {
    let body: unknown = 'a\u0000';
    for (let depth = 0; depth < 100_000; depth++) body = [body];
    await expect(check(body)).rejects.toMatchObject({ kind: 'validation' });
  });
});
