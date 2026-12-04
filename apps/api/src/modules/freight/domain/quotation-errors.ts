import {
  BusinessRuleViolationError,
  ConflictError,
} from '../../../shared/errors/application-error.js';

export function quotationAlreadySelected(): ConflictError {
  return new ConflictError('A quote was already selected for this quotation', {
    code: 'QUOTATION_ALREADY_SELECTED',
  });
}

export function quotationHasNoQuotes(): BusinessRuleViolationError {
  return new BusinessRuleViolationError('This quotation has no valid quote to select', {
    code: 'QUOTATION_HAS_NO_QUOTES',
  });
}

export function quoteNotSelectable(): BusinessRuleViolationError {
  return new BusinessRuleViolationError('A failed quote cannot be selected', {
    code: 'QUOTE_NOT_SELECTABLE',
  });
}

export function quoteExpired(): BusinessRuleViolationError {
  return new BusinessRuleViolationError('The quote is no longer valid; request a new quotation', {
    code: 'QUOTE_EXPIRED',
  });
}

export function orderNotQuotable(status: string): BusinessRuleViolationError {
  return new BusinessRuleViolationError(
    `Only a ready_to_ship order can be quoted or have a quote selected; it is ${status}`,
    {
      code: 'ORDER_NOT_QUOTABLE',
    },
  );
}

export function parcelTooLarge(): BusinessRuleViolationError {
  return new BusinessRuleViolationError(
    'The order is too large for one parcel: at most 30 t and 20 m on each side',
    { code: 'PARCEL_TOO_LARGE' },
  );
}
