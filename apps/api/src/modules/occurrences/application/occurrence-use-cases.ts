import type { CallerContext } from '../../../shared/application/caller-context.js';
import { requirePermission } from '../../../shared/application/authorization.js';
import { ApplicationError, NotFoundError } from '../../../shared/errors/application-error.js';
import type { ShipmentsApi } from '../../shipments/index.js';
import type { TrackingApi } from '../../tracking/index.js';
import {
  trackingEventNotMatched,
  trackingEventShipmentMismatch,
} from '../domain/occurrence-errors.js';
import {
  Occurrence,
  type CloseReason,
  type OccurrenceSeverity,
  type OccurrenceType,
  type ResolutionOutcome,
} from '../domain/occurrence.js';
import type {
  ListOccurrencesCriteria,
  OccurrenceCounts,
  OccurrencePage,
  OccurrenceRepository,
} from '../domain/occurrence.repository.js';

/**
 * Who a history entry names: always the verified caller, never something the request says. A user
 * shows by name; the assistant shows as itself, with the user it acts for.
 */
export function actorOf(caller: CallerContext): string {
  const who = caller.name ?? caller.callerId;
  return caller.onBehalfOf ? `${who} (for ${caller.onBehalfOf})` : who;
}

export interface OccurrenceUseCaseDeps {
  occurrences: OccurrenceRepository;
  shipments: Pick<ShipmentsApi, 'findShipment'>;
  tracking: Pick<TrackingApi, 'findEvent'>;
  newId: () => string;
  now: () => Date;
}

export interface OpenOccurrenceCommand {
  /** Required unless the tracking event identifies the shipment. */
  shipmentId?: string | undefined;
  /** Evidence: opening from an event derives (and checks) the shipment. */
  trackingEventId?: string | undefined;
  type: OccurrenceType;
  severity: OccurrenceSeverity;
  cause: string;
  description: string;
}

export function makeOpenOccurrence({
  occurrences,
  shipments,
  tracking,
  newId,
  now,
}: OccurrenceUseCaseDeps) {
  return async (caller: CallerContext, command: OpenOccurrenceCommand): Promise<Occurrence> => {
    requirePermission(caller, 'occurrences:write');
    let shipmentId = command.shipmentId;
    let trackingEventId: string | null = null;

    if (command.trackingEventId) {
      const event = await tracking.findEvent(caller, command.trackingEventId);
      if (!event) throw new NotFoundError('Tracking event', command.trackingEventId);
      if (!event.shipmentId) throw trackingEventNotMatched();
      if (shipmentId && shipmentId !== event.shipmentId) throw trackingEventShipmentMismatch();
      shipmentId = event.shipmentId;
      trackingEventId = event.id;
    }
    if (!shipmentId) {
      throw new ApplicationError('validation', 'Provide a shipmentId or a trackingEventId', {
        details: [
          { path: 'body.shipmentId', message: 'Required when there is no trackingEventId' },
        ],
      });
    }
    if (!(await shipments.findShipment(caller, shipmentId)))
      throw new NotFoundError('Shipment', shipmentId);

    const occurrence = Occurrence.open({
      id: newId(),
      actionId: newId(),
      shipmentId,
      trackingEventId,
      type: command.type,
      severity: command.severity,
      cause: command.cause,
      description: command.description,
      source: trackingEventId ? 'tracking_event' : 'manual',
      actor: actorOf(caller),
      now: now(),
    });
    // The adapter also reports an active duplicate, which covers two requests racing past a check.
    await occurrences.add(occurrence);
    return occurrence;
  };
}

export function makeGetOccurrence({ occurrences }: OccurrenceUseCaseDeps) {
  return async (caller: CallerContext, id: string): Promise<Occurrence> => {
    requirePermission(caller, 'occurrences:read');
    const occurrence = await occurrences.findById(id);
    if (!occurrence) throw new NotFoundError('Occurrence', id);
    return occurrence;
  };
}

export function makeListOccurrences({ occurrences }: OccurrenceUseCaseDeps) {
  return async (
    caller: CallerContext,
    criteria: ListOccurrencesCriteria,
  ): Promise<OccurrencePage> => {
    requirePermission(caller, 'occurrences:read');
    return occurrences.list(criteria);
  };
}

/** Occurrences by status and severity now. */
export function makeSummarizeOccurrences({
  occurrences,
}: Pick<OccurrenceUseCaseDeps, 'occurrences'>) {
  return async (caller: CallerContext): Promise<OccurrenceCounts> => {
    requirePermission(caller, 'occurrences:read');
    return occurrences.summarize();
  };
}

/** Loads, applies one handling step, saves. Each step appends to the occurrence's history. */
function makeStep<Command extends { id: string }>(
  { occurrences, newId, now }: OccurrenceUseCaseDeps,
  apply: (
    occurrence: Occurrence,
    command: Command,
    step: { actionId: string; actor: string; now: Date },
  ) => void,
) {
  return async (caller: CallerContext, command: Command): Promise<Occurrence> => {
    requirePermission(caller, 'occurrences:write');
    const occurrence = await occurrences.findById(command.id);
    if (!occurrence) throw new NotFoundError('Occurrence', command.id);
    apply(occurrence, command, { actionId: newId(), actor: actorOf(caller), now: now() });
    await occurrences.save(occurrence);
    return occurrence;
  };
}

export function makeOccurrenceUseCases(deps: OccurrenceUseCaseDeps) {
  return {
    openOccurrence: makeOpenOccurrence(deps),
    getOccurrence: makeGetOccurrence(deps),
    listOccurrences: makeListOccurrences(deps),
    summarizeOccurrences: makeSummarizeOccurrences(deps),
    assignOccurrence: makeStep<{
      id: string;
      assignee: string;
      note?: string | null;
    }>(deps, (o, c, step) => o.assign(c.assignee, step, c.note)),
    addNote: makeStep<{ id: string; note: string }>(deps, (o, c, step) => o.addNote(c.note, step)),
    resolveOccurrence: makeStep<{
      id: string;
      outcome: ResolutionOutcome;
      summary: string;
    }>(deps, (o, c, step) => o.resolve(c.outcome, c.summary, step)),
    closeOccurrence: makeStep<{
      id: string;
      reason: CloseReason;
      note?: string | null;
    }>(deps, (o, c, step) => o.close(c.reason, step, c.note)),
    reopenOccurrence: makeStep<{ id: string; note?: string | null }>(deps, (o, c, step) =>
      o.reopen(step, c.note),
    ),
  };
}

export type OccurrenceUseCases = ReturnType<typeof makeOccurrenceUseCases>;
