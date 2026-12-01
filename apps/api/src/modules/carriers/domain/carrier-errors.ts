import { ConflictError } from '../../../shared/errors/application-error.js';

export function duplicateCnpj(): ConflictError {
  return new ConflictError('A carrier with this CNPJ is already registered', {
    code: 'CARRIER_CNPJ_ALREADY_REGISTERED',
  });
}
