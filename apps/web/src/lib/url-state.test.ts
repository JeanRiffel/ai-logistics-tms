import { ListCarriersQuerySchema } from '@tms/shared';
import { describe, expect, it } from 'vitest';
import { hrefWith, parseListQuery } from './url-state';

describe('parseListQuery', () => {
  it('applies the contract defaults', () => {
    expect(parseListQuery(ListCarriersQuerySchema, {})).toEqual({ limit: 50, offset: 0 });
  });

  it('reads filters and pagination, taking the first of repeated values', () => {
    const params = { active: ['false', 'true'], limit: '10', offset: '20' };

    expect(parseListQuery(ListCarriersQuerySchema, params)).toEqual({
      active: false,
      limit: 10,
      offset: 20,
    });
  });

  it('ignores only the invalid or empty parameters', () => {
    const params = { active: 'maybe', limit: '1000', offset: '40', other: '' };

    expect(parseListQuery(ListCarriersQuerySchema, params)).toEqual({ limit: 50, offset: 40 });
  });
});

describe('hrefWith', () => {
  it('changes and removes parameters while keeping the others', () => {
    expect(
      hrefWith('/carriers', { active: 'true', limit: '10', offset: '10' }, { offset: undefined }),
    ).toBe('/carriers?active=true&limit=10');
    expect(hrefWith('/carriers', { active: 'true' }, { offset: 50 })).toBe(
      '/carriers?active=true&offset=50',
    );
  });

  it('drops the question mark when nothing is left', () => {
    expect(hrefWith('/carriers', { active: 'true' }, { active: undefined })).toBe('/carriers');
  });
});
