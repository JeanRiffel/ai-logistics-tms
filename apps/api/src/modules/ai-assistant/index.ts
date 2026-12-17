import type { CarriersApi } from '../carriers/index.js';
import type { FreightApi } from '../freight/index.js';
import type { OccurrencesApi } from '../occurrences/index.js';
import type { OrdersApi } from '../orders/index.js';
import type { ShipmentsApi } from '../shipments/index.js';
import type { TrackingApi } from '../tracking/index.js';
import { createToolRegistry, type ToolRegistry } from './application/tool-registry.js';
import type { ToolAuditSink } from './application/tool.js';
import { InMemoryToolAuditSink } from './infrastructure/in-memory-tool-audit-sink.js';
import { createReadTools } from './tools/read-tools.js';

export interface AiAssistantOptions {
  /** Other modules, consumed only through their public APIs. */
  orders: Pick<OrdersApi, 'findOrder'>;
  carriers: Pick<CarriersApi, 'findCarrier'>;
  freight: Pick<FreightApi, 'findQuotation'>;
  shipments: Pick<ShipmentsApi, 'findShipment'>;
  tracking: Pick<TrackingApi, 'listShipmentTimeline'>;
  occurrences: Pick<OccurrencesApi, 'findOccurrence' | 'listOccurrences'>;
  /** Defaults to an in-memory sink until the persistent audit trail exists. */
  audit?: ToolAuditSink;
  now?: () => Date;
}

/**
 * The AI assistant module. For now it only owns the tool registry: no HTTP route, no schema and
 * no language model, so nothing of it is reachable from outside the process until authentication
 * exists (docs/architecture/ai-assistant-architecture.md).
 */
export interface AiAssistant {
  tools: ToolRegistry;
}

export function createAiAssistant(options: AiAssistantOptions): AiAssistant {
  const now = options.now ?? (() => new Date());
  const tools = createToolRegistry({
    tools: createReadTools({ ...options, now }),
    audit: options.audit ?? new InMemoryToolAuditSink(),
    now,
  });
  return { tools };
}

export type { CallerContext } from './domain/caller-context.js';
export { assistantCallerFor, ASSISTANT_PERMISSIONS } from './domain/caller-context.js';
export type { EvidenceRef } from './domain/evidence.js';
export type {
  ToolAuditSink,
  ToolDescriptor,
  ToolInvocationRecord,
  ToolResult,
} from './application/tool.js';
export type { ToolCall, ToolRegistry } from './application/tool-registry.js';
