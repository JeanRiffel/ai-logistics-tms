import { z } from 'zod';
import { UuidSchema } from '../http/uuid.contract.js';

export const USER_ROLES = ['viewer', 'operator', 'admin'] as const;

export const SignInRequestSchema = z.object({
  email: z.string().trim().min(3).max(254),
  // Bounded so hashing a hostile value stays cheap.
  password: z.string().min(1).max(200),
});

export const SessionUserSchema = z.object({
  id: UuidSchema,
  email: z.string(),
  name: z.string(),
  role: z.enum(USER_ROLES),
});

export const SignInResponseSchema = z.object({
  /** Sent as `Authorization: Bearer <token>`. Shown only here. */
  token: z.string(),
  /** The session ends then at the latest; earlier after 8 hours without use. */
  expiresAt: z.iso.datetime(),
  user: SessionUserSchema,
});

export const SignOutResponseSchema = z.object({});

export const CurrentSessionResponseSchema = z.object({
  user: z.object({ id: UuidSchema, name: z.string() }),
  /** Named `<area>:<operation>`, for example `orders:write`. */
  permissions: z.array(z.string()),
});

export type UserRole = (typeof USER_ROLES)[number];
export type SignInRequest = z.infer<typeof SignInRequestSchema>;
export type SignInResponse = z.infer<typeof SignInResponseSchema>;
export type CurrentSessionResponse = z.infer<typeof CurrentSessionResponseSchema>;
