/* eslint-disable no-console -- command-line tool: its output is the console. */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { createUserAdmin, ROLES, type Role } from '../modules/identity/index.js';
import { systemCaller } from '../shared/application/authorization.js';
import { loadConfig, loadUserPassword } from '../shared/config/env.js';
import { createDatabaseConnection } from '../shared/database/database.js';

// Composition root of `pnpm users:create | users:set-password | users:deactivate` (ADR-009).
// The password comes from USER_PASSWORD, never from an argument, which the shell would keep.
const USAGE = [
  'Usage:',
  '  pnpm users:create --email <email> --name <name> --role viewer|operator|admin',
  '  pnpm users:set-password --email <email>',
  '  pnpm users:deactivate --email <email>',
].join('\n');

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' } },
    allowPositionals: true,
  });
  const [command] = positionals;
  const { email, name, role } = values;
  if (!email) throw new Error(USAGE);

  const caller = systemCaller('users-cli', ['users:manage']);
  const chosen = loadUserPassword();
  const password = chosen ?? randomBytes(18).toString('base64url');
  const database = createDatabaseConnection(loadConfig().database);
  try {
    const users = createUserAdmin({ db: database.db });
    if (command === 'create') {
      if (!name || !ROLES.includes(role as Role)) throw new Error(USAGE);
      const user = await users.createUser(caller, { email, name, role: role as Role, password });
      console.log(`Created ${user.role} ${user.email}`);
    } else if (command === 'set-password') {
      await users.setPassword(caller, email, password);
      console.log('Password changed; the sessions of the user ended.');
    } else if (command === 'deactivate') {
      await users.deactivateUser(caller, email);
      console.log('User deactivated; its sessions ended.');
      return;
    } else {
      throw new Error(USAGE);
    }
    if (!chosen) console.log(`Password, shown only now: ${password}`);
  } finally {
    await database.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
