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

/** Decides what only production requires, such as cookies sent over TLS alone. */
export function isProduction(source: NodeJS.ProcessEnv = process.env): boolean {
  return source.NODE_ENV === 'production';
}
