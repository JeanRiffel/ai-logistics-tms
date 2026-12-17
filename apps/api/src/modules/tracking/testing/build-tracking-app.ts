import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { errorHandler, notFoundHandler } from '../../../shared/http/error-handler.js';
import type { AppInstance } from '../../../shared/http/types.js';
import { hmacHex } from '../../carriers/index.js';
import { signTrackingRequest, trackingModule } from '../index.js';
import { InMemoryTrackingEventRepository } from './in-memory-tracking-event-repository.js';
import { carrierSummary, type FakeShipments } from './tracking-fixtures.js';
import { CALLER } from '../../../testing/callers.js';

/** The fake carrier's current secret; no other carrier has one. */
export const CARRIER_SECRET = 'a1'.repeat(32);

/** A signed `POST /tracking/events` request, as the carrier of `body.carrierId` would send it. */
export function signedEvent(
  body: Record<string, unknown>,
  { secret = CARRIER_SECRET, carrierId = String(body.carrierId), url = '/tracking/events' } = {},
) {
  const rawBody = JSON.stringify(body);
  return {
    method: 'POST' as const,
    url,
    headers: signTrackingRequest({ carrierId, secret, rawBody }),
    payload: rawBody,
  };
}

/** Mounts only the Tracking module, with fakes for the public APIs of Shipments and Carriers. */
export async function buildTrackingApp(
  shipments: FakeShipments,
  { unmatchedLimit = 1000 } = {},
): Promise<AppInstance> {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler(notFoundHandler);

  // Stands in for the authentication hook; the signed route makes its own caller.
  app.addHook('onRequest', async (request) => {
    request.caller = CALLER;
  });

  const carrier = carrierSummary();
  await app.register(trackingModule, {
    db: {} as never,
    repository: new InMemoryTrackingEventRepository(),
    shipments,
    carriers: {
      findCarrier: (_caller, id) => Promise.resolve(id === carrier.id ? carrier : null),
      verifyTrackingSignature: (id, message, signature) =>
        Promise.resolve(id === carrier.id && hmacHex(CARRIER_SECRET, message) === signature),
    },
    unmatchedLimit,
    unmatchedRetentionDays: 30,
  });
  return app;
}
