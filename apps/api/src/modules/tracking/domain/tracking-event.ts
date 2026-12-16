import { ApplicationError } from '../../../shared/errors/application-error.js';
import { normalizeCarrierStatus, type NormalizedStatus } from './carrier-status.js';

export interface TrackingEventProps {
  id: string;
  /** `null` while the tracking code matches no shipment (an unmatched event). */
  shipmentId: string | null;
  carrierId: string;
  trackingCode: string;
  /** Exactly what the carrier reported. */
  carrierStatus: string;
  normalizedStatus: NormalizedStatus;
  /** When the carrier says it happened; drives the timeline order. */
  occurredAt: Date;
  /** When this platform stored it. */
  recordedAt: Date;
  location: string | null;
  /** Which channel delivered the event (for example `mock`, `webhook`, `manual`). */
  source: string;
  /** Opaque pointer to the original provider payload; never parsed by the domain. */
  rawReference: string | null;
}

/** Provider-neutral ingestion contract: what any carrier adapter must hand to Tracking. */
export interface TrackingEventInput {
  carrierId: string;
  trackingCode: string;
  carrierStatus: string;
  occurredAt: Date;
  location?: string | null | undefined;
  source: string;
  rawReference?: string | null | undefined;
}

/** Years a carrier event may report; PostgreSQL refuses some far outside, such as year 0. */
const EARLIEST = Date.UTC(2000, 0, 1);
const LATEST_EXCLUSIVE = Date.UTC(2100, 0, 1);

/** How far ahead of its arrival a carrier time may be before it is taken as wrong. */
export const CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;

/** Paths name the request field (`body.<field>`), as in Orders and Carriers, so a client can show
 *  the error next to the field that caused it. */
function invalid(path: string, message: string): never {
  throw new ApplicationError('validation', message, {
    details: [{ path: `body.${path}`, message }],
  });
}

function requireText(path: string, value: string, max: number): string {
  const text = value.trim();
  if (text.length === 0 || text.length > max) invalid(path, `Must have 1 to ${max} characters`);
  return text;
}

function optionalText(path: string, value: string | null | undefined, max: number) {
  if (value === undefined || value === null) return null;
  const text = value.trim();
  if (text.length > max) invalid(path, `Must have at most ${max} characters`);
  return text.length === 0 ? null : text;
}

/** An immutable fact reported by a carrier. The timeline is a query over these, not an aggregate. */
export class TrackingEvent {
  private constructor(private readonly props: TrackingEventProps) {}

  static record(
    input: TrackingEventInput & { id: string; shipmentId: string | null; now: Date },
  ): TrackingEvent {
    const occurred = input.occurredAt.getTime();
    if (Number.isNaN(occurred)) invalid('occurredAt', 'Must be a valid instant');
    if (occurred < EARLIEST || occurred >= LATEST_EXCLUSIVE) {
      invalid('occurredAt', 'Must be between the years 2000 and 2099');
    }
    const carrierStatus = requireText('carrierStatus', input.carrierStatus, 100);
    return new TrackingEvent({
      id: input.id,
      shipmentId: input.shipmentId,
      carrierId: input.carrierId,
      trackingCode: requireText('trackingCode', input.trackingCode, 100),
      carrierStatus,
      normalizedStatus: normalizeCarrierStatus(carrierStatus),
      occurredAt: input.occurredAt,
      recordedAt: input.now,
      location: optionalText('location', input.location, 200),
      source: requireText('source', input.source, 50),
      rawReference: optionalText('rawReference', input.rawReference, 500),
    });
  }

  /** Rebuilds an event from stored data. Stored values were validated when they were written. */
  static restore(props: TrackingEventProps): TrackingEvent {
    return new TrackingEvent({ ...props });
  }

  get id(): string {
    return this.props.id;
  }
  get shipmentId(): string | null {
    return this.props.shipmentId;
  }
  get normalizedStatus(): NormalizedStatus {
    return this.props.normalizedStatus;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }

  /**
   * The carrier dated it after we received it, beyond the clock-skew tolerance. Judged against
   * `recordedAt`, so the answer never changes as time passes.
   */
  get isFutureDated(): boolean {
    const ahead = this.props.occurredAt.getTime() - this.props.recordedAt.getTime();
    return ahead > CLOCK_SKEW_TOLERANCE_MS;
  }

  snapshot(): TrackingEventProps {
    return { ...this.props };
  }
}

/** Timeline order: carrier time, then arrival time, then id, so it is always deterministic. */
export function compareTimeline(a: TrackingEventProps, b: TrackingEventProps): number {
  return (
    a.occurredAt.getTime() - b.occurredAt.getTime() ||
    a.recordedAt.getTime() - b.recordedAt.getTime() ||
    a.id.localeCompare(b.id)
  );
}
