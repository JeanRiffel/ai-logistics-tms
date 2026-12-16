/** Used only outside production, so local development works without an `.env` file. */
export const DEVELOPMENT_API_URL = 'http://localhost:3333';

/** Typed, validated server-side configuration. The rest of the web app never reads `process.env`. */
export interface ServerEnv {
  apiUrl: string;
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/**
 * Resolves the server-side configuration. In production `API_URL` is mandatory: a missing value
 * fails loudly instead of silently pointing requests at localhost.
 */
export function loadServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const raw = source.API_URL?.trim();

  if (!raw) {
    if (source.NODE_ENV === 'production') {
      throw new ConfigError(
        'Invalid environment configuration: API_URL is required in production ' +
          '(the base URL of @tms/api, e.g. https://api.example.com).',
      );
    }
    return { apiUrl: DEVELOPMENT_API_URL };
  }

  return { apiUrl: parseHttpUrl(raw) };
}

function parseHttpUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(
      `Invalid environment configuration: API_URL is not a valid URL ("${value}").`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError(
      `Invalid environment configuration: API_URL must use http or https ("${value}").`,
    );
  }
  return value;
}

/** Recorded as the actor of occurrence steps when `DEMO_OPERATOR` is unset. */
export const DEFAULT_DEMO_OPERATOR = 'demo-operator';

/**
 * The name the web app declares as `actor` in occurrence requests. There is no sign-in yet, so this
 * one server-side setting stands for every person using the web app: it is a demo identity, not an
 * authenticated user, and the API records it without verifying it. It disappears when the actor is
 * derived from the caller (authentication readiness §7.1).
 *
 * `assistant` is refused: in the history it marks the AI assistant's own actions.
 */
export function loadDemoOperator(source: NodeJS.ProcessEnv = process.env): string {
  const name = source.DEMO_OPERATOR?.trim() || DEFAULT_DEMO_OPERATOR;
  if (name.length > 100) {
    throw new ConfigError(
      'Invalid environment configuration: DEMO_OPERATOR must have at most 100 characters.',
    );
  }
  if (name.toLowerCase() === 'assistant') {
    throw new ConfigError(
      'Invalid environment configuration: DEMO_OPERATOR cannot be "assistant", which marks the AI assistant.',
    );
  }
  return name;
}

/** Decides what only production requires, such as cookies sent over TLS alone. */
export function isProduction(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.NODE_ENV === 'production';
}
