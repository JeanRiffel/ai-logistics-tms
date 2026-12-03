import {
  BusinessRuleViolationError,
  ConflictError,
} from '../../../shared/errors/application-error.js';
import type { OrderStatus } from './order.js';

export function duplicateOrder(): ConflictError {
  return new ConflictError('An order with this source and external reference already exists', {
    code: 'ORDER_ALREADY_EXISTS',
  });
}

export function orderNotCancellable(status: OrderStatus): ConflictError {
  return new ConflictError(`An order that is ${status} cannot be cancelled`, {
    code: 'ORDER_NOT_CANCELLABLE',
  });
}

export function orderNotReadyToShip(status: OrderStatus): BusinessRuleViolationError {
  return new BusinessRuleViolationError(`Only a ready_to_ship order can ship; it is ${status}`, {
    code: 'ORDER_NOT_READY_TO_SHIP',
  });
}
