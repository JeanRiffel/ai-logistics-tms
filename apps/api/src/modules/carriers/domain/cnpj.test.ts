import { describe, expect, it } from 'vitest';
import { ApplicationError } from '../../../shared/errors/application-error.js';
import { isValidCnpj, parseCnpj } from './cnpj.js';

describe('Cnpj', () => {
  it.each(['11222333000181', '11444777000161'])('accepts the valid CNPJ %s', (value) => {
    expect(isValidCnpj(value)).toBe(true);
  });

  it.each([
    ['wrong check digit', '11222333000182'],
    ['too short', '1122233300018'],
    ['letters', '1122233300018a'],
    ['repeated digits', '00000000000000'],
    ['empty', ''],
  ])('rejects %s', (_label, value) => {
    expect(isValidCnpj(value)).toBe(false);
  });

  it('normalizes the usual formatting to digits', () => {
    expect(parseCnpj('11.222.333/0001-81')).toBe('11222333000181');
  });

  it('throws a validation error with a specific code for an invalid CNPJ', () => {
    expect.assertions(3);
    try {
      parseCnpj('11.222.333/0001-80');
    } catch (error) {
      expect(error).toBeInstanceOf(ApplicationError);
      expect((error as ApplicationError).kind).toBe('validation');
      expect((error as ApplicationError).code).toBe('INVALID_CNPJ');
    }
  });
});
