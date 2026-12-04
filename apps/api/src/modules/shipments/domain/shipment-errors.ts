import {
  BusinessRuleViolationError,
  ConflictError,
} from '../../../shared/errors/application-error.js';
import type { ShipmentStatus } from './shipment.js';

export function shipmentAlreadyActive(): ConflictError {
  return new ConflictError('This order already has an active shipment', {
    code: 'SHIPMENT_ALREADY_ACTIVE',
  });
}

export function trackingCodeAlreadyUsed(): ConflictError {
  return new ConflictError('This carrier already has a shipment with that tracking code', {
    code: 'TRACKING_CODE_ALREADY_USED',
  });
}

export function invalidTransition(
  from: ShipmentStatus,
  to: ShipmentStatus,
): BusinessRuleViolationError {
  return new BusinessRuleViolationError(`A ${from} shipment cannot become ${to}`, {
    code: 'SHIPMENT_INVALID_TRANSITION',
  });
}

export function eventBeforeDispatch(): BusinessRuleViolationError {
  return new BusinessRuleViolationError('A shipment cannot progress before it was dispatched', {
    code: 'SHIPMENT_EVENT_BEFORE_DISPATCH',
  });
}

export function quotationNotSelected(): BusinessRuleViolationError {
  return new BusinessRuleViolationError('A shipment needs a quotation with a selected quote', {
    code: 'QUOTATION_NOT_SELECTED',
  });
}

export function selectedQuoteExpired(): BusinessRuleViolationError {
  return new BusinessRuleViolationError(
    'The selected quote is no longer valid; request a new quotation',
    {
      code: 'QUOTE_EXPIRED',
    },
  );
}

export function orderNotShippable(status: string): BusinessRuleViolationError {
  return new BusinessRuleViolationError(
    `Only a ready_to_ship order can be shipped; this one is ${status}`,
    {
      code: 'ORDER_NOT_SHIPPABLE',
    },
  );
}
