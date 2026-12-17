/* eslint-disable no-console -- command-line tool: its output is the console. */
import { UuidSchema } from '@tms/shared';
import { createTrackingSecretIssuer } from '../modules/carriers/index.js';
import { systemCaller } from '../shared/application/authorization.js';
import { loadConfig } from '../shared/config/env.js';
import { createDatabaseConnection } from '../shared/database/database.js';

// Composition root of `pnpm tracking:secret <carrierId>`. Issuing needs database access, on
// purpose: there is no HTTP endpoint until users are authenticated (ADR-008).
async function main(): Promise<void> {
  const carrierId = UuidSchema.safeParse(process.argv[2]);
  if (!carrierId.success) throw new Error('Usage: pnpm tracking:secret <carrierId>');

  const config = loadConfig();
  const database = createDatabaseConnection(config.database);
  try {
    const issue = createTrackingSecretIssuer({
      db: database.db,
      trackingSecretKey: config.tracking.secretKey,
    });
    const secret = await issue(
      systemCaller('tracking-secret-cli', ['carriers:write']),
      carrierId.data,
    );
    console.log(
      'Tracking secret of the carrier, shown only now. A previous one works for 24 more hours.',
    );
    console.log(secret);
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
