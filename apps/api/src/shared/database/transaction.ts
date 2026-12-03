import type { TransactionContext, TransactionRunner } from '../application/transaction.js';
import type { Database } from './database.js';

export function createTransactionRunner(db: Database): TransactionRunner {
  return (work) => db.transaction((tx) => work(tx as unknown as TransactionContext));
}

/** What a persistence adapter queries with: the given transaction, else the pool. */
export function executorFor(db: Database, tx?: TransactionContext): Database {
  return tx ? (tx as unknown as Database) : db;
}
