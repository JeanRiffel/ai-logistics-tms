import { CreateCarrierRequestSchema, UpdateCarrierRequestSchema } from '@tms/shared';
import { describe, expect, it } from 'vitest';
import { readText, validateForm } from './form-state';

describe('validateForm', () => {
  it('returns the parsed contract', () => {
    const input = { legalName: '  Acme  ', cnpj: '11222333000181' };

    expect(validateForm(CreateCarrierRequestSchema, input)).toEqual({
      ok: true,
      data: { legalName: 'Acme', cnpj: '11222333000181' },
    });
  });

  it('keys errors by field and words missing values plainly', () => {
    const result = validateForm(CreateCarrierRequestSchema, { legalName: ' ', cnpj: '123' });

    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        legalName: 'This field is required.',
        cnpj: 'Must be 14 digits, without punctuation',
      },
    });
  });

  it('reports a rule about the whole form separately', () => {
    expect(validateForm(UpdateCarrierRequestSchema, {})).toEqual({
      ok: false,
      fieldErrors: {},
      formError: 'Send at least one field to update',
    });
  });
});

describe('readText', () => {
  it('reads a text field and treats anything else as empty', () => {
    const formData = new FormData();
    formData.set('name', 'Acme');
    formData.set('file', new Blob(['x']));

    expect(readText(formData, 'name')).toBe('Acme');
    expect(readText(formData, 'file')).toBe('');
    expect(readText(formData, 'missing')).toBe('');
  });
});
