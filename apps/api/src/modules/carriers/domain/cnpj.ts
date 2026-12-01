import { ApplicationError } from '../../../shared/errors/application-error.js';

/** Brazilian company tax ID: 14 digits, stored without punctuation, check digits validated. */
export type Cnpj = string & { readonly __brand: 'Cnpj' };

const WEIGHTS_FIRST = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
const WEIGHTS_SECOND = [6, ...WEIGHTS_FIRST];

function checkDigit(digits: number[], weights: number[]): number {
  const sum = weights.reduce((total, weight, index) => total + weight * (digits[index] ?? 0), 0);
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

export function isValidCnpj(value: string): boolean {
  if (!/^\d{14}$/.test(value)) return false;
  // Sequences like 00000000000000 pass the checksum but are not real registrations.
  if (/^(\d)\1{13}$/.test(value)) return false;

  const digits = [...value].map(Number);
  return (
    checkDigit(digits, WEIGHTS_FIRST) === digits[12] &&
    checkDigit(digits, WEIGHTS_SECOND) === digits[13]
  );
}

/** Accepts digits or the usual `00.000.000/0000-00` formatting; returns the normalized digits. */
export function parseCnpj(input: string): Cnpj {
  const digits = input.replace(/[.\-/\s]/g, '');
  if (!isValidCnpj(digits)) {
    throw new ApplicationError('validation', 'Invalid CNPJ', {
      code: 'INVALID_CNPJ',
      details: [{ path: 'body.cnpj', message: 'Not a valid CNPJ' }],
    });
  }
  return digits as Cnpj;
}
