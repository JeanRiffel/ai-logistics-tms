import { z } from 'zod';
import { UuidSchema } from '../http/uuid.contract.js';

/** 14 digits, no punctuation. Check digits are validated by the API, not by this contract. */
const CnpjSchema = z.string().regex(/^\d{14}$/, 'Must be 14 digits, without punctuation');
const LegalNameSchema = z.string().trim().min(1).max(200);
const TradeNameSchema = z.string().trim().min(1).max(120);

export const CarrierSchema = z.object({
  id: UuidSchema,
  legalName: z.string(),
  tradeName: z.string().nullable(),
  cnpj: CnpjSchema,
  active: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const CarrierParamsSchema = z.object({ id: UuidSchema });

export const CreateCarrierRequestSchema = z.object({
  legalName: LegalNameSchema,
  tradeName: TradeNameSchema.optional(),
  cnpj: CnpjSchema,
});

/** Partial update: send only what changes. `tradeName: null` clears it. */
export const UpdateCarrierRequestSchema = z
  .object({
    legalName: LegalNameSchema.optional(),
    tradeName: TradeNameSchema.nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one field to update',
  });

export const ListCarriersQuerySchema = z.object({
  active: z.stringbool().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ListCarriersResponseSchema = z.object({
  items: z.array(CarrierSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
});

export type Carrier = z.infer<typeof CarrierSchema>;
export type CreateCarrierRequest = z.infer<typeof CreateCarrierRequestSchema>;
export type UpdateCarrierRequest = z.infer<typeof UpdateCarrierRequestSchema>;
export type ListCarriersResponse = z.infer<typeof ListCarriersResponseSchema>;
