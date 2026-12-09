import { z } from 'zod';

/**
 * Body of a state-changing request that needs no input, such as a cancel. Callers send `{}` with
 * `content-type: application/json`: the API refuses other content types on writes, so a cross-site
 * "simple" request cannot trigger them.
 */
export const EmptyRequestBodySchema = z.strictObject({});

export type EmptyRequestBody = z.infer<typeof EmptyRequestBodySchema>;
