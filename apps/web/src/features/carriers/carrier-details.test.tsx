import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CarrierDetails } from './carrier-details';

describe('CarrierDetails', () => {
  it('shows the registration with a formatted CNPJ and a missing trade name', () => {
    const html = renderToStaticMarkup(
      <CarrierDetails
        carrier={{
          id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
          legalName: 'Acme Ltda',
          tradeName: null,
          cnpj: '11222333000181',
          active: true,
          createdAt: '2026-01-10T12:00:00.000Z',
          updatedAt: '2026-01-10T12:00:00.000Z',
        }}
      />,
    );

    expect(html).toContain('Acme Ltda');
    expect(html).toContain('11.222.333/0001-81');
    expect(html).toContain('Not informed');
    expect(html).toContain('Active');
  });
});
