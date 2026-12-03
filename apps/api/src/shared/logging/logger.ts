import type { FastifyRequest } from 'fastify';
import type { FastifyLoggerOptions, PinoLoggerOptions } from 'fastify/types/logger.js';
import type { AppConfig } from '../config/env.js';

const CENSOR = '[REDACTED]';

/** Request headers that carry credentials. Add every new credential carrier here. */
const CREDENTIAL_HEADERS = [
  'authorization',
  'proxy-authorization',
  'cookie',
  'x-api-key',
  'x-auth-token',
];

/** Query parameter names whose values are secrets, compared without case, `-` or `_`. */
const SENSITIVE_QUERY_PARAMS = new Set(
  [
    'access_token',
    'refresh_token',
    'id_token',
    'token',
    'api_key',
    'key',
    'client_secret',
    'secret',
    'password',
    'authorization',
    'auth',
    'jwt',
    'session',
    'signature',
    'sig',
    'code',
  ].map(normalizeName),
);

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[-_]/g, '');
}

function decodeName(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Replaces the values of sensitive query parameters; everything else is kept as sent. */
export function redactUrl(url: string): string {
  const start = url.indexOf('?');
  if (start === -1) return url;
  const query = url
    .slice(start + 1)
    .split('&')
    .map((pair) => {
      const name = pair.split('=', 1)[0] ?? '';
      return SENSITIVE_QUERY_PARAMS.has(normalizeName(decodeName(name)))
        ? `${name}=${CENSOR}`
        : pair;
    })
    .join('&');
  return `${url.slice(0, start)}?${query}`;
}

/** Same fields as Fastify's own request serializer (no headers, no body), with a safe URL. */
function serializeRequest(request: FastifyRequest) {
  const version = request.headers?.['accept-version'];
  return {
    method: request.method,
    url: redactUrl(request.url ?? ''),
    version: typeof version === 'string' ? version : undefined,
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}

export function buildLoggerOptions(
  config: AppConfig['log'],
): FastifyLoggerOptions & PinoLoggerOptions {
  return {
    level: config.level,
    serializers: { req: serializeRequest },
    redact: {
      paths: [
        // Headers are not logged by default; these cover code that logs them explicitly.
        ...CREDENTIAL_HEADERS.flatMap((name) => [`req.headers["${name}"]`, `headers["${name}"]`]),
        'res.headers["set-cookie"]',
        'headers["set-cookie"]',
      ],
      censor: CENSOR,
    },
    ...(config.pretty && {
      transport: {
        target: 'pino-pretty',
        options: { translateTime: 'HH:MM:ss.l', ignore: 'pid,hostname', singleLine: true },
      },
    }),
  };
}
