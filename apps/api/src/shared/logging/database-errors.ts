import { DrizzleQueryError } from 'drizzle-orm/errors';
import postgres from 'postgres';

const OMITTED = 'details omitted';

/** Limits how far a `cause` chain is followed, so a cycle cannot hang a log call. */
const MAX_CAUSES = 5;

/** PostgreSQL error fields that name the problem without carrying row or parameter values. */
const SAFE_FIELDS = [
  'code',
  'severity',
  'schema_name',
  'table_name',
  'column_name',
  'constraint_name',
  'routine',
] as const;

function isDatabaseError(error: Error): boolean {
  return error instanceof DrizzleQueryError || error instanceof postgres.PostgresError;
}

function hasDatabaseError(error: unknown, depth = 0): boolean {
  if (!(error instanceof Error) || depth > MAX_CAUSES) return false;
  return isDatabaseError(error) || hasDatabaseError(error.cause, depth + 1);
}

/**
 * The stack frames without the header, which repeats the message. The message is cut out as a
 * whole: it may hold values that look like frames. Nothing is kept if it cannot be located.
 */
function framesOf(error: Error): string {
  const stack = error.stack ?? '';
  const start = stack.indexOf(error.message);
  if (start === -1) return '';
  return stack
    .slice(start + error.message.length)
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n');
}

/**
 * A copy that keeps the error's type and stack frames and only what is passed in. The safe fields
 * of the cause are repeated on it: the logger prints a cause's message and stack, not its fields.
 */
function copyOf(error: Error, message: string, fields: object, cause?: Error): Error {
  const copy = new Error(message, cause ? { cause } : undefined);
  const frames = framesOf(error);
  Object.defineProperty(copy, 'name', { value: error.name });
  copy.stack = `${error.name}: ${message}${frames && `\n${frames}`}`;
  // The logger reports the constructor name as the error type.
  Object.defineProperty(copy, 'constructor', { value: error.constructor });
  return Object.assign(copy, cause && safeFields(cause), fields);
}

function safeFields(error: Error): Record<string, unknown> {
  const source = error as unknown as Record<string, unknown>;
  return Object.fromEntries(
    SAFE_FIELDS.filter((field) => typeof source[field] === 'string').map((field) => [
      field,
      source[field],
    ]),
  );
}

function sanitize(error: Error, insideQuery: boolean, depth: number): Error {
  const cause =
    error.cause instanceof Error && depth < MAX_CAUSES
      ? sanitize(error.cause, insideQuery || isDatabaseError(error), depth + 1)
      : undefined;

  if (error instanceof DrizzleQueryError) {
    // The statement holds placeholders ($1, ...); the values are only in `params`.
    return copyOf(error, `Failed query: ${error.query}`, { query: error.query }, cause);
  }
  // PostgreSQL's message, detail, hint and context can all quote values, and so can whatever the
  // driver throws while running a query. The code and names identify the failure.
  if (insideQuery || isDatabaseError(error)) {
    return copyOf(error, OMITTED, safeFields(error), cause);
  }
  // A wrapper around a database error: keep its own message unless it repeats the original one.
  const repeats = error.cause instanceof Error && error.message.includes(error.cause.message);
  return copyOf(error, repeats ? OMITTED : error.message, safeFields(error), cause);
}

/**
 * Returns a version of `error` that is safe to log: when a database error is involved, query
 * parameters and the server's free text are removed. Any other value is returned unchanged.
 */
export function withoutQueryValues(error: unknown): unknown {
  return error instanceof Error && hasDatabaseError(error) ? sanitize(error, false, 0) : error;
}
