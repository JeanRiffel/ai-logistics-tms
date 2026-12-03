export const NORMALIZED_STATUSES = [
  'dispatched',
  'in_transit',
  'out_for_delivery',
  'delivery_attempt_failed',
  'delivered',
  'returning',
  'returned',
  'lost',
  'unknown',
] as const;

export type NormalizedStatus = (typeof NORMALIZED_STATUSES)[number];

/**
 * Carrier wording (already reduced by `canonicalize`) → normalized status. Carrier-specific
 * payloads are translated here, at the edge of the domain; nothing else knows the raw wording.
 */
const MAPPING: Readonly<Record<string, NormalizedStatus>> = {
  dispatched: 'dispatched',
  collected: 'dispatched',
  picked_up: 'dispatched',
  objeto_postado: 'dispatched',
  coletado: 'dispatched',

  in_transit: 'in_transit',
  em_transito: 'in_transit',
  objeto_em_transito: 'in_transit',

  out_for_delivery: 'out_for_delivery',
  saiu_para_entrega: 'out_for_delivery',
  objeto_saiu_para_entrega: 'out_for_delivery',

  delivery_attempt_failed: 'delivery_attempt_failed',
  tentativa_de_entrega: 'delivery_attempt_failed',
  destinatario_ausente: 'delivery_attempt_failed',

  delivered: 'delivered',
  entregue: 'delivered',
  objeto_entregue: 'delivered',

  returning: 'returning',
  em_devolucao: 'returning',

  returned: 'returned',
  devolvido: 'returned',

  lost: 'lost',
  extraviado: 'lost',
  objeto_extraviado: 'lost',
};

/** Lowercase, without accents, runs of other characters collapsed to a single underscore. */
export function canonicalize(rawStatus: string): string {
  return rawStatus
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Wording that is not mapped becomes `unknown`: it is stored raw and never guessed. */
export function normalizeCarrierStatus(rawStatus: string): NormalizedStatus {
  return MAPPING[canonicalize(rawStatus)] ?? 'unknown';
}
