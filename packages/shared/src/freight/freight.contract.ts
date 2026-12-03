import { z } from 'zod';

export const QUOTATION_STATUSES = [
  'requested',
  'quoted',
  'selected',
  'no_quote',
  'expired',
] as const;
export const QUOTE_RANKINGS = ['cheapest', 'fastest', 'balanced'] as const;

const QuoteFailureSchema = z.object({ code: z.string(), message: z.string() });

export const QuoteSchema = z.object({
  id: z.uuid(),
  carrierId: z.uuid(),
  serviceCode: z.string(),
  serviceName: z.string(),
  /** Price in BRL centavos; `null` when the quote failed. */
  priceCents: z.number().int().nonnegative().nullable(),
  /** Lead time in business days; `null` when the quote failed. */
  leadTimeBusinessDays: z.number().int().positive().nullable(),
  validUntil: z.iso.datetime().nullable(),
  /** Set exactly when the carrier could not quote this service. */
  failure: QuoteFailureSchema.nullable(),
  /** Position among the valid quotes for the requested ranking; `null` for failed quotes. */
  rank: z.number().int().positive().nullable(),
});

export const QuotationSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  status: z.enum(QUOTATION_STATUSES),
  request: z.object({
    destinationCep: z.string(),
    weightGrams: z.number().int().positive(),
    lengthMm: z.number().int().positive(),
    widthMm: z.number().int().positive(),
    heightMm: z.number().int().positive(),
    declaredValueCents: z.number().int().nonnegative(),
  }),
  /** Valid quotes first, in ranking order, then failed quotes. */
  quotes: z.array(QuoteSchema),
  selectedQuoteId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const QuotationParamsSchema = z.object({ id: z.uuid() });

export const CreateQuotationRequestSchema = z.object({ orderId: z.uuid() });

export const SelectQuoteRequestSchema = z.object({ quoteId: z.uuid() });

export const GetQuotationQuerySchema = z.object({
  rankBy: z.enum(QUOTE_RANKINGS).default('cheapest'),
});

export const ListQuotationsQuerySchema = z.object({
  orderId: z.uuid().optional(),
  status: z.enum(QUOTATION_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ListQuotationsResponseSchema = z.object({
  items: z.array(QuotationSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
});

export type Quote = z.infer<typeof QuoteSchema>;
export type Quotation = z.infer<typeof QuotationSchema>;
export type QuoteRanking = (typeof QUOTE_RANKINGS)[number];
export type ListQuotationsResponse = z.infer<typeof ListQuotationsResponseSchema>;
