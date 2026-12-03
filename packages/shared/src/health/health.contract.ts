import { z } from 'zod';

export const DependencyCheckSchema = z.object({
  status: z.enum(['up', 'down']),
  latencyMs: z.number().nonnegative().optional(),
});

export const HealthCheckResponseSchema = z.object({
  /** `ok` when every dependency is up, `degraded` otherwise. */
  status: z.enum(['ok', 'degraded']),
  /** Deployment details: omitted by the API in production, to not ease fingerprinting. */
  version: z.string().optional(),
  uptimeSeconds: z.number().nonnegative().optional(),
  timestamp: z.iso.datetime(),
  checks: z.object({
    database: DependencyCheckSchema,
  }),
});

export type DependencyCheck = z.infer<typeof DependencyCheckSchema>;
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;
