import { ApiErrorResponseSchema, CarrierSchema, ListCarriersResponseSchema } from '@tms/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppInstance } from '../../../shared/http/types.js';
import { buildSignedInTestApp } from '../../../testing/build-test-app.js';
import { InMemoryCarrierRepository } from '../testing/in-memory-carrier-repository.js';
import { createCarriersApi } from '../index.js';
import { CALLER } from '../../../testing/callers.js';

const CNPJ = '11222333000181';
const BASE = '/api/v1/carriers';

describe('carriers HTTP API', () => {
  let app: AppInstance;
  let repository: InMemoryCarrierRepository;

  beforeEach(async () => {
    repository = new InMemoryCarrierRepository();
    app = await buildSignedInTestApp(undefined, {}, { carriers: repository });
  });

  afterEach(async () => {
    await app.close();
  });

  async function register(payload: Record<string, unknown> = {}) {
    return app.inject({
      method: 'POST',
      url: BASE,
      payload: { legalName: 'Rapido Ltda', tradeName: 'Rapido', cnpj: CNPJ, ...payload },
    });
  }

  describe('POST /api/v1/carriers', () => {
    it('creates a carrier and returns 201 with the contract shape', async () => {
      const response = await register();

      expect(response.statusCode).toBe(201);
      expect(CarrierSchema.parse(response.json())).toMatchObject({
        legalName: 'Rapido Ltda',
        tradeName: 'Rapido',
        cnpj: CNPJ,
        active: true,
      });
    });

    it.each([
      ['missing legalName', { legalName: undefined }, 'body.legalName'],
      ['cnpj with punctuation', { cnpj: '11.222.333/0001-81' }, 'body.cnpj'],
      ['unknown field type', { tradeName: 42 }, 'body.tradeName'],
    ])('returns 400 for %s', async (_label, payload, path) => {
      const response = await register(payload);

      expect(response.statusCode).toBe(400);
      const body = ApiErrorResponseSchema.parse(response.json());
      expect(body.error.code).toBe('VALIDATION_FAILED');
      expect(body.error.details).toEqual([expect.objectContaining({ path })]);
    });

    it('returns 400 INVALID_CNPJ when the check digits are wrong', async () => {
      const response = await register({ cnpj: '11222333000180' });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'INVALID_CNPJ' } });
    });

    it('returns 409 when the CNPJ is already registered', async () => {
      await register();

      const response = await register({ legalName: 'Outra Ltda' });

      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({ error: { code: 'CARRIER_CNPJ_ALREADY_REGISTERED' } });
    });
  });

  describe('GET /api/v1/carriers/:id', () => {
    it('returns the carrier', async () => {
      const { id } = CarrierSchema.parse((await register()).json());

      const response = await app.inject({ method: 'GET', url: `${BASE}/${id}` });

      expect(response.statusCode).toBe(200);
      expect(CarrierSchema.parse(response.json()).id).toBe(id);
    });

    it('returns 404 for an unknown carrier', async () => {
      const response = await app.inject({
        method: 'GET',
        url: `${BASE}/6f1c1d4e-0000-4000-8000-000000000000`,
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
    });

    it('returns 400 for an id that is not a UUID', async () => {
      const response = await app.inject({ method: 'GET', url: `${BASE}/abc` });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    });
  });

  describe('GET /api/v1/carriers', () => {
    it('lists carriers with pagination metadata', async () => {
      await register({ legalName: 'Zeta Ltda' });
      await register({ legalName: 'Alfa Ltda', cnpj: '11444777000161' });

      const response = await app.inject({ method: 'GET', url: `${BASE}?limit=1` });

      expect(response.statusCode).toBe(200);
      const body = ListCarriersResponseSchema.parse(response.json());
      expect(body).toMatchObject({ total: 2, limit: 1, offset: 0 });
      expect(body.items.map((c) => c.legalName)).toEqual(['Alfa Ltda']);
    });

    it('filters by active', async () => {
      const { id } = CarrierSchema.parse((await register()).json());
      await app.inject({ method: 'PATCH', url: `${BASE}/${id}`, payload: { active: false } });

      const active = await app.inject({ method: 'GET', url: `${BASE}?active=true` });
      const inactive = await app.inject({ method: 'GET', url: `${BASE}?active=false` });

      expect(ListCarriersResponseSchema.parse(active.json()).total).toBe(0);
      expect(ListCarriersResponseSchema.parse(inactive.json()).total).toBe(1);
    });

    it.each(['limit=0', 'limit=101', 'offset=-1', 'active=maybe'])(
      'returns 400 for ?%s',
      async (query) => {
        const response = await app.inject({ method: 'GET', url: `${BASE}?${query}` });

        expect(response.statusCode).toBe(400);
      },
    );
  });

  describe('PATCH /api/v1/carriers/:id', () => {
    it('updates the given fields only', async () => {
      const { id } = CarrierSchema.parse((await register()).json());

      const response = await app.inject({
        method: 'PATCH',
        url: `${BASE}/${id}`,
        payload: { legalName: 'Rapido SA', tradeName: null },
      });

      expect(response.statusCode).toBe(200);
      expect(CarrierSchema.parse(response.json())).toMatchObject({
        legalName: 'Rapido SA',
        tradeName: null,
        cnpj: CNPJ,
        active: true,
      });
    });

    it('returns 400 for an empty body', async () => {
      const { id } = CarrierSchema.parse((await register()).json());

      const response = await app.inject({ method: 'PATCH', url: `${BASE}/${id}`, payload: {} });

      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    });

    it('does not accept a CNPJ change', async () => {
      const { id } = CarrierSchema.parse((await register()).json());

      await app.inject({
        method: 'PATCH',
        url: `${BASE}/${id}`,
        payload: { active: false, cnpj: '11444777000161' },
      });

      const stored = CarrierSchema.parse(
        (await app.inject({ method: 'GET', url: `${BASE}/${id}` })).json(),
      );
      expect(stored.cnpj).toBe(CNPJ);
    });

    it('returns 404 for an unknown carrier', async () => {
      const response = await app.inject({
        method: 'PATCH',
        url: `${BASE}/6f1c1d4e-0000-4000-8000-000000000000`,
        payload: { active: false },
      });

      expect(response.statusCode).toBe(404);
    });
  });

  describe('public module API', () => {
    it('resolves a carrier summary without exposing the entity', async () => {
      const { id } = CarrierSchema.parse((await register()).json());
      const api = createCarriersApi({
        db: {} as never,
        repository,
        trackingSecretKey: '00'.repeat(32),
      });

      await expect(api.findCarrier(CALLER, id)).resolves.toEqual({
        id,
        legalName: 'Rapido Ltda',
        tradeName: 'Rapido',
        cnpj: CNPJ,
        active: true,
      });
      await expect(api.findCarrier(CALLER, 'unknown')).resolves.toBeNull();
    });

    it('lists only active carriers, ordered by legal name', async () => {
      const veloz = CarrierSchema.parse(
        (await register({ legalName: 'Veloz Ltda', cnpj: '11444777000161' })).json(),
      );
      const rapido = CarrierSchema.parse((await register()).json());
      const inactive = CarrierSchema.parse(
        (await register({ legalName: 'Antiga Ltda', cnpj: '45723174000110' })).json(),
      );
      await app.inject({
        method: 'PATCH',
        url: `${BASE}/${inactive.id}`,
        payload: { active: false },
      });
      const api = createCarriersApi({
        db: {} as never,
        repository,
        trackingSecretKey: '00'.repeat(32),
      });

      const active = await api.listActiveCarriers(CALLER);
      expect(active.map((carrier) => carrier.id)).toEqual([rapido.id, veloz.id]);
    });
  });
});
