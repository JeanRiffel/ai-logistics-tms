/* eslint-disable no-console -- command-line tool: its output is the console. */
import { parseArgs } from 'node:util';
import { signTrackingRequest } from '../modules/tracking/index.js';
import { loadCarrierSecret } from '../shared/config/env.js';

// `pnpm tracking:send`: plays the carrier. Signs one event and posts it to a running API, so it
// needs only the carrier's secret, never the database.
const USAGE =
  'Usage: CARRIER_SECRET=<secret> pnpm tracking:send --carrier <id> --code <trackingCode> ' +
  '--status "<carrier status>" [--location <text>] [--at <ISO instant>] [--url <API URL>]';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      carrier: { type: 'string' },
      code: { type: 'string' },
      status: { type: 'string' },
      location: { type: 'string' },
      at: { type: 'string' },
      url: { type: 'string', default: 'http://localhost:3333' },
    },
  });
  const secret = loadCarrierSecret();
  const { carrier, code, status, location, at, url } = values;
  if (!secret || !carrier || !code || !status) throw new Error(USAGE);

  const rawBody = JSON.stringify({
    carrierId: carrier,
    trackingCode: code,
    carrierStatus: status,
    occurredAt: at ?? new Date().toISOString(),
    ...(location && { location }),
  });
  const response = await fetch(new URL('/api/v1/tracking/events', url), {
    method: 'POST',
    headers: signTrackingRequest({ carrierId: carrier, secret, rawBody }),
    body: rawBody,
  });
  console.log(response.status, await response.text());
  if (!response.ok) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
