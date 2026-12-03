import type { ToolAuditSink, ToolInvocationRecord } from '../application/tool.js';

/** Keeps the records in memory. Lost on restart: the persistent audit trail is a later card. */
export class InMemoryToolAuditSink implements ToolAuditSink {
  readonly records: ToolInvocationRecord[] = [];

  record(entry: ToolInvocationRecord): Promise<void> {
    this.records.push(entry);
    return Promise.resolve();
  }
}
