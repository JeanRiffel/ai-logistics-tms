import type {
  Carrier,
  CreateOrderRequest,
  IngestTrackingEventRequest,
  IngestTrackingEventResponse,
  Order,
  Quotation,
  Shipment,
  SignInResponse,
} from '@tms/shared';
import { signTrackingRequest } from '../modules/tracking/index.js';
import type { AppInstance } from '../shared/http/types.js';
import { ConflictError } from '../shared/errors/application-error.js';
import {
  CARRIERS,
  ORDERS,
  USERS,
  type DemoOrder,
  type DemoStage,
  type DemoUser,
} from './demo-data.js';

export interface SeedSummary {
  carriers: number;
  orders: number;
  quotations: number;
  shipments: number;
  trackingEvents: number;
  occurrences: number;
  users: number;
}

/** Carrier wording reported, in order, to bring a dispatched shipment to each stage. */
const TRACKING_PATHS: Partial<Record<DemoStage, readonly string[]>> = {
  in_transit: ['coletado', 'em_transito'],
  out_for_delivery: ['coletado', 'em_transito', 'saiu_para_entrega'],
  delivered: ['coletado', 'em_transito', 'saiu_para_entrega', 'entregue'],
  delivery_failed: ['coletado', 'em_transito', 'saiu_para_entrega', 'destinatario_ausente'],
  returning: ['coletado', 'em_transito', 'em_devolucao'],
  lost: ['coletado', 'em_transito', 'extraviado'],
};

/**
 * Loads the demo data set by calling the application's own HTTP routes, so every record obeys the
 * same rules as real traffic. Refuses to run unless there are no carriers and no orders: it never
 * mixes demo data with existing data and never deletes anything.
 */
export async function seedDemoData(
  app: AppInstance,
  /** A user that can sign in to `app`: the data is loaded through the API as them. */
  operator: { email: string; password: string },
  /** Issues a carrier's tracking secret, so the demo events can be signed like real ones. */
  issueTrackingSecret: (carrierId: string) => Promise<string>,
  /** Creates a demo account; there is no HTTP endpoint for users. */
  createUser: (user: DemoUser) => Promise<unknown>,
): Promise<SeedSummary> {
  const signedIn = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/sessions',
    payload: operator,
  });
  if (signedIn.statusCode !== 201) {
    throw new Error(`The seed could not sign in (${signedIn.statusCode}): ${signedIn.body}`);
  }
  const authorization = `Bearer ${signedIn.json<SignInResponse>().token}`;

  async function call<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: object) {
    const response = await app.inject({
      method,
      url: `/api/v1${path}`,
      headers: { authorization },
      ...(body && { payload: body }),
    });
    if (response.statusCode >= 300) {
      throw new Error(`${method} ${path} failed (${response.statusCode}): ${response.body}`);
    }
    return response.json<T>();
  }

  const secrets = new Map<string, string>();

  async function ingest(carrierId: string, event: IngestTrackingEventRequest) {
    let secret = secrets.get(carrierId);
    if (!secret) {
      secret = await issueTrackingSecret(carrierId);
      secrets.set(carrierId, secret);
    }
    const rawBody = JSON.stringify(event);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/tracking/events',
      headers: signTrackingRequest({ carrierId, secret, rawBody }),
      payload: rawBody,
    });
    if (response.statusCode >= 300) {
      throw new Error(`Tracking event refused (${response.statusCode}): ${response.body}`);
    }
    return response.json<IngestTrackingEventResponse>();
  }

  for (const path of ['/carriers', '/orders']) {
    const { total } = await call<{ total: number }>('GET', `${path}?limit=1`);
    if (total > 0) {
      throw new Error('The database already has data; the demo seed only loads an empty database.');
    }
  }

  const summary: SeedSummary = {
    carriers: 0,
    orders: 0,
    quotations: 0,
    shipments: 0,
    trackingEvents: 0,
    occurrences: 0,
    users: 0,
  };

  for (const user of USERS) {
    try {
      await createUser(user);
      summary.users += 1;
    } catch (error) {
      // Created earlier from the command line: it keeps its own password and role.
      if (!(error instanceof ConflictError)) throw error;
    }
  }

  for (const { active, ...carrier } of CARRIERS) {
    const created = await call<Carrier>('POST', '/carriers', carrier);
    if (!active) await call('PATCH', `/carriers/${created.id}`, { active: false });
    summary.carriers += 1;
  }

  async function seedOrder({ stage, request }: DemoOrder): Promise<void> {
    const order = await call<Order>('POST', '/orders', request satisfies CreateOrderRequest);
    summary.orders += 1;

    if (stage === 'pending_data' || stage === 'ready') return;
    if (stage === 'order_cancelled') {
      await call('POST', `/orders/${order.id}/cancel`, {});
      return;
    }

    const quotation = await call<Quotation>('POST', '/quotations', { orderId: order.id });
    summary.quotations += 1;
    if (stage === 'quoted' || stage === 'no_quote') return;

    const cheapest = quotation.quotes.find((quote) => quote.rank === 1);
    if (!cheapest) throw new Error(`No valid quote for order ${request.externalReference}`);
    await call('POST', `/quotations/${quotation.id}/select`, { quoteId: cheapest.id });

    const shipment = await call<Shipment>('POST', '/shipments', { quotationId: quotation.id });
    summary.shipments += 1;
    if (stage === 'shipment_created') return;
    if (stage === 'shipment_cancelled') {
      await call('POST', `/shipments/${shipment.id}/cancel`, {});
      return;
    }

    const trackingCode = `DEMO-${request.externalReference}`;
    const { dispatchedAt } = await call<Shipment>('POST', `/shipments/${shipment.id}/dispatch`, {
      trackingCode,
    });

    // Carrier events follow the dispatch one second apart, so each timeline is coherent and has a
    // stable order. The few seconds ahead of the clock stay within the API's skew tolerance.
    let clock = Date.parse(dispatchedAt!);
    let lastEventId: string | undefined;
    for (const carrierStatus of TRACKING_PATHS[stage] ?? []) {
      clock += 1000;
      const { event } = await ingest(shipment.carrier.id, {
        carrierId: shipment.carrier.id,
        trackingCode,
        carrierStatus,
        occurredAt: new Date(clock).toISOString(),
        location: `${request.deliveryAddress.city} - ${request.deliveryAddress.state}`,
      });
      lastEventId = event.id;
      summary.trackingEvents += 1;
    }

    await seedOccurrence(stage, shipment.id, lastEventId);
  }

  async function seedOccurrence(stage: DemoStage, shipmentId: string, eventId?: string) {
    const actor = 'demo.operator';
    const open = async (body: object) => {
      const occurrence = await call<{ id: string }>('POST', '/occurrences', {
        shipmentId,
        actor,
        ...body,
      });
      summary.occurrences += 1;
      return `/occurrences/${occurrence.id}`;
    };

    if (stage === 'delivery_failed') {
      await open({
        trackingEventId: eventId,
        type: 'failed_delivery_attempt',
        severity: 'medium',
        cause: 'recipient absent',
        description: 'The carrier did not find anyone at the delivery address.',
      });
    } else if (stage === 'returning') {
      const path = await open({
        trackingEventId: eventId,
        type: 'return',
        severity: 'high',
        cause: 'refused by recipient',
        description: 'The parcel is on its way back to the sender.',
      });
      await call('POST', `${path}/assign`, { assignee: 'ana.souza', actor });
      await call('POST', `${path}/notes`, {
        note: 'Contacted the customer to confirm the address.',
        actor: 'ana.souza',
      });
    } else if (stage === 'lost') {
      const path = await open({
        trackingEventId: eventId,
        type: 'loss',
        severity: 'critical',
        cause: 'lost in transit',
        description: 'The carrier reported the parcel as lost.',
      });
      await call('POST', `${path}/resolve`, {
        outcome: 'compensated',
        summary: 'The carrier agreed to reimburse the declared value.',
        actor,
      });
    } else if (stage === 'delivered') {
      const path = await open({
        type: 'damage',
        severity: 'low',
        cause: 'damaged box',
        description: 'The customer reported a dented box.',
      });
      await call('POST', `${path}/close`, {
        reason: 'false_positive',
        note: 'Only the outer packaging was marked; the product is intact.',
        actor,
      });
    }
  }

  for (const order of ORDERS) await seedOrder(order);

  return summary;
}
