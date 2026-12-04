import { describe, expect, it } from 'vitest';
import { formatBrl, formatCep, formatDocument } from './format';
import { parseCents, parseWholeNumber, stripPunctuation } from './parse';

describe('formatting', () => {
  it('formats centavos as BRL', () => {
    expect(formatBrl(123_456).replace(/\s/g, ' ')).toBe('R$ 1.234,56');
  });

  it('formats documents and CEP', () => {
    expect(formatDocument('12345678909')).toBe('123.456.789-09');
    expect(formatDocument('11222333000181')).toBe('11.222.333/0001-81');
    expect(formatCep('01310100')).toBe('01310-100');
  });
});

describe('parseCents', () => {
  it.each([
    ['1.234,56', 123_456],
    ['1234,5', 123_450],
    ['1234', 123_400],
    ['1.234', 123_400],
    ['12.5', 1_250],
    ['69.90', 6_990],
    [' R$ 0,07 ', 7],
  ])('reads %s', (text, cents) => {
    expect(parseCents(text)).toBe(cents);
  });

  it.each(['', 'abc', '-1', '1,234', '1,2,3', '12.34,5', '1e3'])('rejects "%s"', (text) => {
    expect(parseCents(text)).toBeNaN();
  });
});

describe('parseWholeNumber and stripPunctuation', () => {
  it('accepts digits only', () => {
    expect(parseWholeNumber(' 12 ')).toBe(12);
    expect(parseWholeNumber('1.5')).toBeNaN();
    expect(parseWholeNumber('-1')).toBeNaN();
  });

  it('strips punctuation but keeps letters for validation to reject', () => {
    expect(stripPunctuation('123.456.789-09')).toBe('12345678909');
    expect(stripPunctuation('0131a-100')).toBe('0131a100');
  });
});
