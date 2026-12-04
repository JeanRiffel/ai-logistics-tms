/** Display formatting. Values keep their API form (centavos, digits, UTC) everywhere else. */

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const INTEGER = new Intl.NumberFormat('pt-BR');

export function formatBrl(cents: number): string {
  return BRL.format(cents / 100);
}

export function formatInteger(value: number): string {
  return INTEGER.format(value);
}

/** `11222333000181` → `11.222.333/0001-81`. */
export function formatCnpj(cnpj: string): string {
  return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

/** CPF (11 digits) or CNPJ (14 digits). */
export function formatDocument(document: string): string {
  return document.length === 11
    ? document.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
    : formatCnpj(document);
}

export function formatCep(cep: string): string {
  return cep.replace(/^(\d{5})(\d{3})$/, '$1-$2');
}
