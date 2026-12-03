import type { TransactionContext, TransactionRunner } from '../shared/application/transaction.js';

/** For in-memory adapters: runs the work with no rollback. Atomicity is tested on PostgreSQL. */
export const runImmediately: TransactionRunner = (work) => work({} as TransactionContext);
