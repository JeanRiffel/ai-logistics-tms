import { describe, expect, it } from 'vitest';
import { canonicalize, normalizeCarrierStatus } from './carrier-status.js';

describe('carrier status mapping', () => {
  it.each([
    ['In transit', 'in_transit'],
    ['  IN-TRANSIT ', 'in_transit'],
    ['Objeto em trânsito', 'in_transit'],
    ['Saiu para entrega', 'out_for_delivery'],
    ['Tentativa de entrega', 'delivery_attempt_failed'],
    ['Entregue', 'delivered'],
    ['Objeto postado', 'dispatched'],
    ['Em devolução', 'returning'],
    ['Devolvido', 'returned'],
    ['Extraviado', 'lost'],
  ])('maps %j to %s', (raw, expected) => {
    expect(normalizeCarrierStatus(raw)).toBe(expected);
  });

  it('maps wording it does not know to unknown instead of guessing', () => {
    expect(normalizeCarrierStatus('Aguardando retirada na agência')).toBe('unknown');
  });

  it('canonicalizes accents, case and punctuation', () => {
    expect(canonicalize('  Em Trânsito!! ')).toBe('em_transito');
  });
});
