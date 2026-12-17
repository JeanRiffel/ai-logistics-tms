import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';
import type { AppConfig } from '../config/env.js';
import type { AppInstance } from './types.js';

/**
 * Generates the OpenAPI document from the Zod route schemas.
 * Must be registered before any route so every route is captured.
 */
export async function registerOpenApi(app: AppInstance, config: AppConfig): Promise<void> {
  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'AI Logistics TMS API',
        description: 'Transportation Management System for e-commerce logistics.',
        version: config.version,
      },
      tags: [{ name: 'Health', description: 'Operational status' }],
      components: {
        securitySchemes: {
          session: {
            type: 'http',
            scheme: 'bearer',
            description: 'The token returned by `POST /api/v1/auth/sessions`.',
          },
        },
      },
      // Public routes say so with `security: []` in their schema.
      security: [{ session: [] }],
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, { routePrefix: '/docs' });
}
