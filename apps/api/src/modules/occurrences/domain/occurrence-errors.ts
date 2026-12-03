import {
  BusinessRuleViolationError,
  ConflictError,
} from '../../../shared/errors/application-error.js';
import type { OccurrenceStatus } from './occurrence.js';

export function occurrenceAlreadyOpen(): ConflictError {
  return new ConflictError(
    'This shipment already has an active occurrence of this type and cause; add to it instead',
    { code: 'OCCURRENCE_ALREADY_OPEN' },
  );
}

export function invalidTransition(
  from: OccurrenceStatus,
  action: string,
): BusinessRuleViolationError {
  return new BusinessRuleViolationError(`A ${from} occurrence cannot be ${action}`, {
    code: 'OCCURRENCE_INVALID_TRANSITION',
  });
}

export function trackingEventNotMatched(): BusinessRuleViolationError {
  return new BusinessRuleViolationError(
    'The tracking event matches no shipment, so an occurrence cannot be opened from it',
    { code: 'TRACKING_EVENT_NOT_MATCHED' },
  );
}

export function trackingEventShipmentMismatch(): BusinessRuleViolationError {
  return new BusinessRuleViolationError('The tracking event belongs to a different shipment', {
    code: 'TRACKING_EVENT_SHIPMENT_MISMATCH',
  });
}
