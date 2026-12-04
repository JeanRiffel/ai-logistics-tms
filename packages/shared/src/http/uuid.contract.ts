import { z } from 'zod';

/**
 * A UUID in any letter case, normalized to lowercase while parsing. IDs are compared as strings and
 * PostgreSQL returns them in lowercase, so every contract uses this instead of `z.uuid()`.
 */
export const UuidSchema = z.uuid().toLowerCase();
