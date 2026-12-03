import type { ApiErrorDetail } from '@tms/shared';
import type { FastifyRequest } from 'fastify';
import { ApplicationError } from '../errors/application-error.js';

/** NUL, or half of a surrogate pair: valid in a JSON string, refused by PostgreSQL. */
// eslint-disable-next-line no-control-regex
const UNSTORABLE = /[\u0000\p{Surrogate}]/u;

/** Walks without recursion, so a deeply nested body cannot overflow the stack. */
function findUnstorable(root: unknown, rootPath: string): ApiErrorDetail[] {
  const details: ApiErrorDetail[] = [];
  const pending: [unknown, string][] = [[root, rootPath]];
  for (let next = pending.pop(); next; next = pending.pop()) {
    const [value, path] = next;
    if (typeof value === 'string') {
      if (UNSTORABLE.test(value)) {
        details.push({ path, message: 'Contains a character that cannot be stored' });
        // One is enough to refuse the request; the rest of a hostile body is not worth reading.
        break;
      }
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, child] of Object.entries(value)) pending.push([child, `${path}.${key}`]);
    }
  }
  return details;
}

/**
 * `preValidation` hook for every route: rejects text the database cannot hold with the usual `400`,
 * instead of letting it fail later as a `500`.
 */
export async function rejectUnstorableText(request: FastifyRequest): Promise<void> {
  const details = [
    ...findUnstorable(request.body, 'body'),
    ...findUnstorable(request.query, 'querystring'),
  ];
  if (details.length > 0) {
    throw new ApplicationError('validation', 'Request validation failed', { details });
  }
}
