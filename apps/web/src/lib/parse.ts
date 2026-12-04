/** Turns what a person types into the form the contracts take. */

/**
 * Reais to centavos, without floating point: `1.234,56`, `1234,56`, `1234` or `1234.56`.
 * A dot followed by exactly three digits separates thousands, as in Brazil.
 * Returns `NaN` for anything else, which every number contract rejects.
 */
export function parseCents(text: string): number {
  const value = text.replace(/^\s*(R\$)?\s*|\s+$/g, '');
  const match =
    /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(value) ?? /^(\d+)\.(\d{1,2})$/.exec(value);
  if (!match) return Number.NaN;
  const [, reais = '', centavos = ''] = match;
  return Number(reais.replaceAll('.', '')) * 100 + Number(centavos.padEnd(2, '0'));
}

/** Digits only; `NaN` for signs, decimals or other text. */
export function parseWholeNumber(text: string): number {
  const value = text.trim();
  return /^\d+$/.test(value) ? Number(value) : Number.NaN;
}

/** Removes the usual punctuation of CPF, CNPJ and CEP; other characters stay and are rejected. */
export function stripPunctuation(text: string): string {
  return text.replace(/[.\-/\s]/g, '');
}
