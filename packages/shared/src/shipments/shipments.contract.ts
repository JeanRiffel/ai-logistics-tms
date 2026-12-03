import { z } from 'zod';

export const SHIPMENT_STATUSES = [
  'created',
  'dispatched',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'returning',
  'returned',
  'lost',
  'cancelled',
] as const;

export const ShipmentSchema = z.object({
  id: z.uuid(),
  orderId: z.uuid(),
  quotationId: z.uuid(),
  quoteId: z.uuid(),
  status: z.enum(SHIPMENT_STATUSES),
  carrier: z.object({
    id: z.uuid(),
    /** Carrier name as it was when the shipment was created. */
    name: z.string(),
    serviceCode: z.string(),
    serviceName: z.string(),
  }),
  parcel: z.object({
    weightGrams: z.number().int().positive(),
    lengthMm: z.number().int().positive(),
    widthMm: z.number().int().positive(),
    heightMm: z.number().int().positive(),
  }),
  destination: z.object({
    recipientName: z.string(),
    street: z.string(),
    number: z.string(),
    complement: z.string().nullable(),
    district: z.string(),
    city: z.string(),
    state: z.string(),
    cep: z.string(),
  }),
  agreedPriceCents: z.number().int().nonnegative(),
  promisedBy: z.iso.datetime(),
  trackingCode: z.string().nullable(),
  dispatchedAt: z.iso.datetime().nullable(),
  deliveredAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const ShipmentParamsSchema = z.object({ id: z.uuid() });

export const CreateShipmentRequestSchema = z.object({ quotationId: z.uuid() });

export const DispatchShipmentRequestSchema = z.object({
  /** Issued by the carrier; unique per carrier. */
  trackingCode: z.string().trim().min(1).max(100),
});

export const ListShipmentsQuerySchema = z.object({
  orderId: z.uuid().optional(),
  status: z.enum(SHIPMENT_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const ListShipmentsResponseSchema = z.object({
  items: z.array(ShipmentSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int(),
  offset: z.number().int(),
});

export type Shipment = z.infer<typeof ShipmentSchema>;
export type ListShipmentsResponse = z.infer<typeof ListShipmentsResponseSchema>;
