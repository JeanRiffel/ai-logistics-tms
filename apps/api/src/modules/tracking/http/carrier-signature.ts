import { UuidSchema } from '@tms/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ForbiddenError, UnauthorizedError } from '../../../shared/errors/application-error.js';
import { hmacHex, type CarriersApi } from '../../carriers/index.js';

/** Carrier authentication of the ingestion endpoint (ADR-008). */
export const CARRIER_ID_HEADER = 'x-tms-carrier-id';
export const TIMESTAMP_HEADER = 'x-tms-timestamp';
export const SIGNATURE_HEADER = 'x-tms-signature';

/** How far a request's timestamp may be from the server's clock, limiting replays. */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const message = (timestamp: string, rawBody: string) => `${timestamp}.${rawBody}`;

/** The headers a carrier sends with `rawBody`. Used by the command line, the seed and tests. */
export function signTrackingRequest(
  { carrierId, secret, rawBody }: { carrierId: string; secret: string; rawBody: string },
  now = new Date(),
): Record<string, string> {
  const timestamp = String(Math.floor(now.getTime() / 1000));
  return {
    'content-type': 'application/json',
    [CARRIER_ID_HEADER]: carrierId,
    [TIMESTAMP_HEADER]: timestamp,
    [SIGNATURE_HEADER]: `v1=${hmacHex(secret, message(timestamp, rawBody))}`,
  };
}

const rejected = () =>
  new UnauthorizedError('Missing or invalid carrier signature', {
    code: 'CARRIER_SIGNATURE_INVALID',
  });

function readHeaders(request: FastifyRequest, now: Date) {
  const carrierId = UuidSchema.safeParse(request.headers[CARRIER_ID_HEADER]);
  const timestamp = request.headers[TIMESTAMP_HEADER];
  const signature = /^v1=([0-9a-f]{64})$/i.exec(String(request.headers[SIGNATURE_HEADER]))?.[1];
  if (!carrierId.success || typeof timestamp !== 'string' || !/^\d{1,12}$/.test(timestamp)) {
    throw rejected();
  }
  if (!signature) throw rejected();
  if (Math.abs(now.getTime() / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) {
    throw new UnauthorizedError('The request timestamp is too far from the server time', {
      code: 'CARRIER_SIGNATURE_EXPIRED',
    });
  }
  return { carrierId: carrierId.data, timestamp, signature };
}

/**
 * Keeps the raw JSON text, which the signature covers, and parses it as Fastify would. Only for the
 * encapsulated scope that holds the signed route.
 */
export function keepRawBody(app: FastifyInstance): void {
  const parse = app.getDefaultJsonParser('error', 'error');
  app.decorateRequest('rawBody', '');
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    (request as FastifyRequest & { rawBody: string }).rawBody = body as string;
    void parse(request, body as string, done);
  });
}

/** Refuses a request whose headers cannot be right before its body is read. */
export function requireSignatureHeaders(now: () => Date) {
  return async (request: FastifyRequest) => {
    readHeaders(request, now());
  };
}

/** Checks the signature over the raw body, and that the body speaks for the same carrier. */
export function verifyCarrierSignature(
  carriers: Pick<CarriersApi, 'verifyTrackingSignature'>,
  now: () => Date,
) {
  return async (request: FastifyRequest) => {
    const { carrierId, timestamp, signature } = readHeaders(request, now());
    const { rawBody } = request as FastifyRequest & { rawBody: string };
    const signed = await carriers.verifyTrackingSignature(
      carrierId,
      message(timestamp, rawBody),
      signature,
    );
    if (!signed) throw rejected();

    const claimed = (request.body as { carrierId?: unknown } | null)?.carrierId;
    if (typeof claimed === 'string' && claimed.toLowerCase() !== carrierId) {
      throw new ForbiddenError('A carrier can only report its own events', {
        code: 'CARRIER_MISMATCH',
      });
    }
  };
}
