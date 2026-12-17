import { ApplicationError } from '../../../shared/errors/application-error.js';
import { invalidTransition } from './occurrence-errors.js';

export const OCCURRENCE_TYPES = [
  'delay',
  'failed_delivery_attempt',
  'damage',
  'loss',
  'return',
  'address_problem',
  'other',
] as const;
export const OCCURRENCE_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const RESOLUTION_OUTCOMES = ['delivered', 'returned', 'compensated', 'other'] as const;

export type OccurrenceType = (typeof OCCURRENCE_TYPES)[number];
export type OccurrenceSeverity = (typeof OCCURRENCE_SEVERITIES)[number];
export type ResolutionOutcome = (typeof RESOLUTION_OUTCOMES)[number];
export type OccurrenceStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type OccurrenceSource = 'manual' | 'tracking_event';
export type CloseReason = 'resolved' | 'false_positive';
export type ActionKind = 'opened' | 'assigned' | 'note' | 'resolved' | 'closed' | 'reopened';

/** Statuses that count as "the problem is still being handled" (one per shipment, type, cause). */
export const ACTIVE_STATUSES: readonly OccurrenceStatus[] = ['open', 'in_progress', 'resolved'];

export interface Resolution {
  outcome: ResolutionOutcome;
  summary: string;
}

/** One entry of the append-only handling history. Never edited or deleted. */
export interface OccurrenceAction {
  id: string;
  kind: ActionKind;
  /** Who did it, as shown to people: derived from the caller's verified identity. */
  actor: string;
  /** `false` only for rows recorded when the actor was declared by the client (before sign-in). */
  verified: boolean;
  note: string | null;
  fromStatus: OccurrenceStatus | null;
  toStatus: OccurrenceStatus;
  createdAt: Date;
}

export interface OccurrenceProps {
  id: string;
  shipmentId: string;
  /** Tracking evidence that raised it, by ID only. */
  trackingEventId: string | null;
  type: OccurrenceType;
  severity: OccurrenceSeverity;
  /** Short normalized reason; with shipment and type it identifies "the same problem". */
  cause: string;
  description: string;
  source: OccurrenceSource;
  status: OccurrenceStatus;
  assignee: string | null;
  resolution: Resolution | null;
  closeReason: CloseReason | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  actions: OccurrenceAction[];
  /** Optimistic concurrency token: the stored version this object was read at. */
  version: number;
}

/** Context of one handling step. */
export interface Step {
  actionId: string;
  actor: string;
  now: Date;
}

export type OpenOccurrenceInput = Step & {
  id: string;
  shipmentId: string;
  trackingEventId: string | null;
  type: OccurrenceType;
  severity: OccurrenceSeverity;
  cause: string;
  description: string;
  source: OccurrenceSource;
};

/** Paths name the request field (`body.<field>`), as in Orders and Carriers, so a client can show
 *  the error next to the field that caused it. */
function invalid(path: string, message: string): never {
  throw new ApplicationError('validation', message, {
    details: [{ path: `body.${path}`, message }],
  });
}

function text(path: string, value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > max)
    invalid(path, `Must have 1 to ${max} characters`);
  return trimmed;
}

function optionalText(path: string, value: string | null | undefined, max: number) {
  return value === undefined || value === null || value.trim() === ''
    ? null
    : text(path, value, max);
}

/**
 * A logistics problem handled until it is resolved. It owns its lifecycle, assignee, resolution
 * and append-only history. The shipment and tracking evidence are referenced by ID. Suggestions
 * (for example from the AI assistant) are not part of this state: they only become fact when a
 * person or the assistant records an action here.
 *
 *   open ──► in_progress ──► resolved ──► closed ──(reopen)──► open
 *    └──────────┴──(false positive)───────────►┘
 */
export class Occurrence {
  private constructor(private props: OccurrenceProps) {}

  static open(input: OpenOccurrenceInput): Occurrence {
    const actor = text('actor', input.actor, 100);
    return new Occurrence({
      id: input.id,
      shipmentId: input.shipmentId,
      trackingEventId: input.trackingEventId,
      type: input.type,
      severity: input.severity,
      cause: text('cause', input.cause, 100).toLowerCase(),
      description: text('description', input.description, 2000),
      source: input.source,
      status: 'open',
      assignee: null,
      resolution: null,
      closeReason: null,
      resolvedAt: null,
      closedAt: null,
      createdAt: input.now,
      updatedAt: input.now,
      version: 1,
      actions: [
        {
          id: input.actionId,
          kind: 'opened',
          actor,
          verified: true,
          note: null,
          fromStatus: null,
          toStatus: 'open',
          createdAt: input.now,
        },
      ],
    });
  }

  /** Rebuilds an occurrence from stored data. Stored values were validated when written. */
  static restore(props: OccurrenceProps): Occurrence {
    return new Occurrence(Occurrence.copy(props));
  }

  private static copy(props: OccurrenceProps): OccurrenceProps {
    return {
      ...props,
      resolution: props.resolution && { ...props.resolution },
      actions: props.actions.map((a) => ({ ...a })),
    };
  }

  /** Gives it an owner. Starts the work when it was `open`; a new owner can replace the old one. */
  assign(assignee: string, step: Step, note?: string | null): void {
    if (this.props.status !== 'open' && this.props.status !== 'in_progress') {
      throw invalidTransition(this.props.status, 'assigned');
    }
    const owner = text('assignee', assignee, 100);
    this.record('assigned', step, 'in_progress', optionalText('note', note, 2000), {
      assignee: owner,
    });
  }

  /** Investigation notes can be added until the occurrence is closed. */
  addNote(note: string, step: Step): void {
    if (this.props.status === 'closed') throw invalidTransition('closed', 'changed');
    this.record('note', step, this.props.status, text('note', note, 2000));
  }

  resolve(outcome: ResolutionOutcome, summary: string, step: Step): void {
    if (this.props.status !== 'open' && this.props.status !== 'in_progress') {
      throw invalidTransition(this.props.status, 'resolved');
    }
    const resolution = { outcome, summary: text('summary', summary, 2000) };
    this.record('resolved', step, 'resolved', resolution.summary, {
      resolution,
      resolvedAt: step.now,
    });
  }

  /**
   * Closes a `resolved` occurrence once confirmed (`resolved`), or an unresolved one that should
   * never have been raised (`false_positive`, which needs the reason in the note).
   */
  close(reason: CloseReason, step: Step, note?: string | null): void {
    const { status } = this.props;
    if (
      reason === 'resolved' ? status !== 'resolved' : status !== 'open' && status !== 'in_progress'
    ) {
      throw invalidTransition(
        status,
        reason === 'resolved' ? 'closed as resolved' : 'closed as a false positive',
      );
    }
    const text_ =
      reason === 'false_positive'
        ? text('note', note ?? '', 2000)
        : optionalText('note', note, 2000);
    this.record('closed', step, 'closed', text_, { closeReason: reason, closedAt: step.now });
  }

  /** A closed occurrence that came back. The earlier resolution stays in the history. */
  reopen(step: Step, note?: string | null): void {
    if (this.props.status !== 'closed') throw invalidTransition(this.props.status, 'reopened');
    this.record('reopened', step, 'open', optionalText('note', note, 2000), {
      resolution: null,
      closeReason: null,
      resolvedAt: null,
      closedAt: null,
    });
  }

  private record(
    kind: ActionKind,
    step: Step,
    to: OccurrenceStatus,
    note: string | null,
    changes: Partial<OccurrenceProps> = {},
  ): void {
    const actor = text('actor', step.actor, 100);
    const action: OccurrenceAction = {
      id: step.actionId,
      kind,
      actor,
      verified: true,
      note,
      fromStatus: this.props.status,
      toStatus: to,
      createdAt: step.now,
    };
    this.props = {
      ...this.props,
      ...changes,
      status: to,
      updatedAt: step.now,
      actions: [...this.props.actions, action],
    };
  }

  get id(): string {
    return this.props.id;
  }
  get shipmentId(): string {
    return this.props.shipmentId;
  }
  get type(): OccurrenceType {
    return this.props.type;
  }
  get cause(): string {
    return this.props.cause;
  }
  get status(): OccurrenceStatus {
    return this.props.status;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }

  /** Called by the repository once the changes are stored. */
  markSaved(): void {
    this.props = { ...this.props, version: this.props.version + 1 };
  }

  snapshot(): OccurrenceProps {
    return Occurrence.copy(this.props);
  }
}

export function isActive(status: OccurrenceStatus): boolean {
  return ACTIVE_STATUSES.includes(status);
}
