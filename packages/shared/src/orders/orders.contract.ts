import { z } from 'zod';
import { countsOf, PeriodQuerySchema, PeriodSchema } from '../http/period.contract.js';
import { UuidSchema } from '../http/uuid.contract.js';

export const BRAZILIAN_STATES = [
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MT',
  'MS',
  'MG',
  'PA',
  'PB',
  'PR',
  'PE',
  'PI',
  'RJ',
  'RN',
  'RS',
  'RO',
  'RR',
  'SC',
  'SP',
  'SE',
  'TO',
] as const;

export const ORDER_STATUSES = [
  'received',
  'pending_data',
  'ready_to_ship',
  'shipped',
  'cancelled',
] as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const positiveInt = z.number().int().positive();

/**
 * Largest values accepted on input; the API's domain enforces the same ones. Responses are not
 * limited, so records stored earlier stay readable.
 */
export const ORDER_LIMITS = {
  /** Money in centavos: what a PostgreSQL `integer` holds, about R$ 21.4 million. */
  cents: 2_147_483_647,
  quantity: 10_000,
  /** Per unit. */
  weightGrams: 1_000_000,
  /** Per unit, for each of length, width and height. */
  sideMm: 20_000,
} as const;

const cents = z.number().int().nonnegative().max(ORDER_LIMITS.cents);
const side = positiveInt.max(ORDER_LIMITS.sideMm);

const RecipientSchema = z.object({
  name: text(200),
  /** CPF (11 digits) or CNPJ (14 digits), without punctuation. */
  document: z.string().regex(/^(\d{11}|\d{14})$/, 'Must be 11 (CPF) or 14 (CNPJ) digits'),
  email: z.email().max(200).nullable(),
  phone: text(30).nullable(),
});

const DeliveryAddressSchema = z.object({
  street: text(200),
  number: text(20),
  complement: text(100).nullable(),
  district: text(100),
  city: text(100),
  state: z.enum(BRAZILIAN_STATES),
  /** 8 digits, without punctuation. */
  cep: z.string().regex(/^\d{8}$/, 'Must be 8 digits, without punctuation'),
});

const OrderItemSchema = z.object({
  sku: text(60),
  description: text(200),
  quantity: positiveInt,
  /** Unit value in BRL centavos. */
  unitValueCents: z.number().int().nonnegative(),
  weightGrams: positiveInt.nullable(),
  lengthMm: positiveInt.nullable(),
  widthMm: positiveInt.nullable(),
  heightMm: positiveInt.nullable(),
});

export const OrderSchema = z.object({
  id: UuidSchema,
  source: z.string(),
  externalReference: z.string(),
  status: z.enum(ORDER_STATUSES),
  recipient: RecipientSchema,
  // The domain stores the UF as text; the request contract is what restricts it to known UFs.
  deliveryAddress: DeliveryAddressSchema.extend({ state: z.string() }),
  items: z.array(OrderItemSchema),
  declaredValueCents: z.number().int().nonnegative(),
  receivedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const OrderParamsSchema = z.object({ id: UuidSchema });

const CreateItemSchema = OrderItemSchema.extend({
  quantity: positiveInt.max(ORDER_LIMITS.quantity),
  unitValueCents: cents,
  weightGrams: positiveInt.max(ORDER_LIMITS.weightGrams).optional(),
  lengthMm: side.optional(),
  widthMm: side.optional(),
  heightMm: side.optional(),
}).refine(
  (item) =>
    [item.weightGrams, item.lengthMm, item.widthMm, item.heightMm].every((v) => v === undefined) ||
    [item.weightGrams, item.lengthMm, item.widthMm, item.heightMm].every((v) => v !== undefined),
  { message: 'Send weight and all dimensions together, or none of them' },
);

export const CreateOrderRequestSchema = z.object({
  source: text(50),
  externalReference: text(100),
  recipient: RecipientSchema.extend({
    email: z.email().max(200).optional(),
    phone: text(30).optional(),
  }),
  deliveryAddress: DeliveryAddressSchema.extend({ complement: text(100).optional() }),
  items: z.array(CreateItemSchema).min(1).max(100),
  declaredValueCents: cents,
});

export const ListOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ListOrdersResponseSchema = z.object({
  items: z.array(OrderSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
});

/** Period of `received` in `GET /orders/summary`. */
export const OrdersSummaryQuerySchema = PeriodQuerySchema;

export const OrdersSummarySchema = z.object({
  /** Orders currently in each status, over all orders. */
  byStatus: countsOf(ORDER_STATUSES),
  /** Orders whose `receivedAt` falls in the requested period. */
  received: z.object({ period: PeriodSchema, count: z.number().int().nonnegative() }),
});

export type Order = z.infer<typeof OrderSchema>;
export type CreateOrderRequest = z.infer<typeof CreateOrderRequestSchema>;
export type ListOrdersResponse = z.infer<typeof ListOrdersResponseSchema>;
export type OrdersSummary = z.infer<typeof OrdersSummarySchema>;
export type OrdersSummaryQuery = z.infer<typeof OrdersSummaryQuerySchema>;
