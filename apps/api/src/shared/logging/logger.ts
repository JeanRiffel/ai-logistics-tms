import type { FastifyServerOptions } from 'fastify';
import type { AppConfig } from '../config/env.js';

export function buildLoggerOptions(config: AppConfig['log']): FastifyServerOptions['logger'] {
  return {
    level: config.level,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    },
    ...(config.pretty && {
      transport: {
        target: 'pino-pretty',
        options: { translateTime: 'HH:MM:ss.l', ignore: 'pid,hostname', singleLine: true },
      },
    }),
  };
}
