import { describe, expect, it } from 'vitest';
import { ApplicationError } from '../../../shared/errors/application-error.js';
import { Carrier } from './carrier.js';
import { parseCnpj } from './cnpj.js';

const CNPJ = parseCnpj('11222333000181');
const T0 = new Date('2026-12-01T10:00:00Z');
const T1 = new Date('2026-12-02T10:00:00Z');

function register(overrides: Partial<Parameters<typeof Carrier.register>[0]> = {}) {
  return Carrier.register({
    id: 'id-1',
    legalName: 'Rapido Transportes Ltda',
    cnpj: CNPJ,
    now: T0,
    ...overrides,
  });
}

describe('Carrier', () => {
  it('registers an active carrier with matching timestamps', () => {
    const carrier = register({ tradeName: 'Rapido' });

    expect(carrier.snapshot()).toEqual({
      id: 'id-1',
      legalName: 'Rapido Transportes Ltda',
      tradeName: 'Rapido',
      cnpj: CNPJ,
      active: true,
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
  });

  it('trims names and treats a missing trade name as null', () => {
    const carrier = register({ legalName: '  Rapido Ltda  ' });

    expect(carrier.legalName).toBe('Rapido Ltda');
    expect(carrier.tradeName).toBeNull();
  });

  it.each([
    ['empty legal name', { legalName: '   ' }],
    ['legal name too long', { legalName: 'x'.repeat(201) }],
    ['empty trade name', { tradeName: ' ' }],
    ['trade name too long', { tradeName: 'x'.repeat(121) }],
  ])('refuses %s', (_label, overrides) => {
    expect(() => register(overrides)).toThrow(ApplicationError);
  });

  it('updates fields, keeps the CNPJ and bumps updatedAt', () => {
    const carrier = register({ tradeName: 'Rapido' });

    carrier.update({ legalName: 'Rapido Express Ltda', tradeName: null, active: false, now: T1 });

    expect(carrier.snapshot()).toMatchObject({
      legalName: 'Rapido Express Ltda',
      tradeName: null,
      active: false,
      cnpj: CNPJ,
      createdAt: T0,
      updatedAt: T1,
    });
  });

  it('leaves undefined fields unchanged', () => {
    const carrier = register({ tradeName: 'Rapido' });

    carrier.update({ active: false, now: T1 });

    expect(carrier).toMatchObject({ legalName: 'Rapido Transportes Ltda', tradeName: 'Rapido' });
  });

  it('does not touch updatedAt when nothing changes', () => {
    const carrier = register();

    carrier.update({ legalName: 'Rapido Transportes Ltda', active: true, now: T1 });

    expect(carrier.updatedAt).toEqual(T0);
  });

  it('keeps its previous state when an update is invalid', () => {
    const carrier = register();

    expect(() => carrier.update({ legalName: ' ', active: false, now: T1 })).toThrow(
      ApplicationError,
    );

    expect(carrier).toMatchObject({ legalName: 'Rapido Transportes Ltda', active: true });
  });

  it('can be reactivated', () => {
    const carrier = register();
    carrier.update({ active: false, now: T1 });

    carrier.update({ active: true, now: new Date('2026-12-03T10:00:00Z') });

    expect(carrier.active).toBe(true);
  });
});
