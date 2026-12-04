import type { Order } from '@tms/shared';

/** Fictitious data shared by the order tests. */
export const filledOrder: Record<string, string> = {
  source: 'manual',
  externalReference: 'PED-1',
  declaredValueCents: '139,80',
  'recipient.name': 'Cliente Demo',
  'recipient.document': '123.456.789-09',
  'recipient.email': '',
  'recipient.phone': '',
  'deliveryAddress.cep': '01310-100',
  'deliveryAddress.street': 'Rua Exemplo',
  'deliveryAddress.number': '10',
  'deliveryAddress.complement': '',
  'deliveryAddress.district': 'Centro',
  'deliveryAddress.city': 'Sao Paulo',
  'deliveryAddress.state': 'SP',
  'items.0.sku': 'BOOK-01',
  'items.0.description': 'Livro',
  'items.0.quantity': '2',
  'items.0.unitValueCents': '69,90',
  'items.0.weightGrams': '450',
  'items.0.lengthMm': '230',
  'items.0.widthMm': '160',
  'items.0.heightMm': '40',
};

export const orderResponse: Order = {
  id: '3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10',
  source: 'manual',
  externalReference: 'PED-1',
  status: 'ready_to_ship',
  recipient: { name: 'Cliente Demo', document: '12345678909', email: null, phone: null },
  deliveryAddress: {
    street: 'Rua Exemplo',
    number: '10',
    complement: null,
    district: 'Centro',
    city: 'Sao Paulo',
    state: 'SP',
    cep: '01310100',
  },
  items: [
    {
      sku: 'BOOK-01',
      description: 'Livro',
      quantity: 2,
      unitValueCents: 6990,
      weightGrams: 450,
      lengthMm: 230,
      widthMm: 160,
      heightMm: 40,
    },
  ],
  declaredValueCents: 13_980,
  receivedAt: '2026-01-10T12:00:00.000Z',
  updatedAt: '2026-01-10T12:00:00.000Z',
};
