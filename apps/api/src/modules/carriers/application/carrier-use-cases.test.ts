import { beforeEach, describe, expect, it } from 'vitest';
import {
  ApplicationError,
  ConflictError,
  NotFoundError,
} from '../../../shared/errors/application-error.js';
import { InMemoryCarrierRepository } from '../testing/in-memory-carrier-repository.js';
import { makeCarrierUseCases, type CarrierUseCases } from './carrier-use-cases.js';
import { CALLER } from '../../../testing/callers.js';

const CNPJ_A = '11222333000181';
const CNPJ_B = '11444777000161';

describe('carrier use cases', () => {
  let useCases: CarrierUseCases;
  let clock: Date;
  let sequence: number;

  beforeEach(() => {
    clock = new Date('2026-12-01T10:00:00Z');
    sequence = 0;
    useCases = makeCarrierUseCases({
      carriers: new InMemoryCarrierRepository(),
      newId: () => `carrier-${++sequence}`,
      now: () => clock,
    });
  });

  describe('registerCarrier', () => {
    it('registers an active carrier', async () => {
      const carrier = await useCases.registerCarrier(CALLER, {
        legalName: 'Rapido Ltda',
        tradeName: 'Rapido',
        cnpj: '11.222.333/0001-81',
      });

      expect(carrier.snapshot()).toMatchObject({
        id: 'carrier-1',
        legalName: 'Rapido Ltda',
        cnpj: CNPJ_A,
        active: true,
        createdAt: clock,
      });
      await expect(useCases.getCarrier(CALLER, 'carrier-1')).resolves.toMatchObject({
        cnpj: CNPJ_A,
      });
    });

    it('rejects an invalid CNPJ', async () => {
      await expect(
        useCases.registerCarrier(CALLER, { legalName: 'Rapido Ltda', cnpj: '11222333000180' }),
      ).rejects.toMatchObject({ kind: 'validation', code: 'INVALID_CNPJ' });
    });

    it('rejects a CNPJ that is already registered, even formatted differently', async () => {
      await useCases.registerCarrier(CALLER, { legalName: 'Rapido Ltda', cnpj: CNPJ_A });

      const attempt = useCases.registerCarrier(CALLER, {
        legalName: 'Outra Ltda',
        cnpj: '11.222.333/0001-81',
      });

      await expect(attempt).rejects.toBeInstanceOf(ConflictError);
      await expect(attempt).rejects.toMatchObject({ code: 'CARRIER_CNPJ_ALREADY_REGISTERED' });
    });

    it('rejects an invalid name without storing anything', async () => {
      await expect(
        useCases.registerCarrier(CALLER, { legalName: ' ', cnpj: CNPJ_A }),
      ).rejects.toBeInstanceOf(ApplicationError);

      await expect(useCases.listCarriers(CALLER, { limit: 10, offset: 0 })).resolves.toMatchObject({
        total: 0,
      });
    });
  });

  describe('updateCarrier', () => {
    it('updates and persists the changes', async () => {
      await useCases.registerCarrier(CALLER, { legalName: 'Rapido Ltda', cnpj: CNPJ_A });
      clock = new Date('2026-12-02T10:00:00Z');

      const updated = await useCases.updateCarrier(CALLER, {
        id: 'carrier-1',
        legalName: 'Rapido SA',
        active: false,
      });

      expect(updated).toMatchObject({ legalName: 'Rapido SA', active: false, updatedAt: clock });
      await expect(useCases.getCarrier(CALLER, 'carrier-1')).resolves.toMatchObject({
        legalName: 'Rapido SA',
        active: false,
      });
    });

    it('fails for an unknown carrier', async () => {
      await expect(
        useCases.updateCarrier(CALLER, { id: 'nope', active: false }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('getCarrier', () => {
    it('fails for an unknown carrier', async () => {
      await expect(useCases.getCarrier(CALLER, 'nope')).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('listCarriers', () => {
    beforeEach(async () => {
      await useCases.registerCarrier(CALLER, { legalName: 'Zeta Ltda', cnpj: CNPJ_A });
      await useCases.registerCarrier(CALLER, { legalName: 'Alfa Ltda', cnpj: CNPJ_B });
      await useCases.updateCarrier(CALLER, { id: 'carrier-1', active: false });
    });

    it('orders by legal name and reports the total', async () => {
      const page = await useCases.listCarriers(CALLER, { limit: 10, offset: 0 });

      expect(page.items.map((c) => c.legalName)).toEqual(['Alfa Ltda', 'Zeta Ltda']);
      expect(page.total).toBe(2);
    });

    it('filters by active state', async () => {
      const page = await useCases.listCarriers(CALLER, { active: true, limit: 10, offset: 0 });

      expect(page.items.map((c) => c.legalName)).toEqual(['Alfa Ltda']);
      expect(page.total).toBe(1);
    });

    it('paginates while keeping the total', async () => {
      const page = await useCases.listCarriers(CALLER, { limit: 1, offset: 1 });

      expect(page.items.map((c) => c.legalName)).toEqual(['Zeta Ltda']);
      expect(page.total).toBe(2);
    });
  });
});
