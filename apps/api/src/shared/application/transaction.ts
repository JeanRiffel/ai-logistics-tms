declare const transactionContext: unique symbol;

/** An open database transaction. Opaque: only persistence adapters look inside it. */
export interface TransactionContext {
  readonly [transactionContext]: true;
}

/**
 * Runs `work` in one transaction: it commits when `work` resolves and rolls back when it rejects.
 * Every read and write made inside `work` must receive the context, or it would use another
 * connection, outside the transaction. Writing to more than one module's schema needs an ADR
 * (see ADR-005).
 */
export type TransactionRunner = <T>(work: (tx: TransactionContext) => Promise<T>) => Promise<T>;
