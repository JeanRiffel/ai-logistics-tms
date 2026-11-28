import { z } from 'zod';

export const DependencyCheckSchema = z.object({
  status: z.enum(['up', 'down']),
  latencyMs: z.number().nonnegative().optional(),
});

export const HealthCheckResponseSchema = z.object({
  /** `ok` when every dependency is up, `degraded` otherwise. */
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: z.iso.datetime(),
  checks: z.object({
    database: DependencyCheckSchema,
  }),
});

export type DependencyCheck = z.infer<typeof DependencyCheckSchema>;
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;
