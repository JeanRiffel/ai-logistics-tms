import type { Role } from '../modules/identity/index.js';
import type { CreateOrderRequest } from '@tms/shared';

/** Fictitious demo data. Names, documents and addresses do not belong to anyone. */

export const CARRIERS = [
  {
    legalName: 'Expresso Demo Transportes Ltda',
    tradeName: 'Expresso Demo',
    cnpj: '11222333000181',
    active: true,
  },
  {
    legalName: 'Rota Exemplo Logistica SA',
    tradeName: 'Rota Exemplo',
    cnpj: '11444777000161',
    active: true,
  },
  {
    legalName: 'Carga Ficticia Encomendas Ltda',
    tradeName: 'Carga Ficticia',
    cnpj: '12345678000195',
    active: true,
  },
  {
    legalName: 'Transportadora Inativa Exemplo Ltda',
    tradeName: 'Inativa Exemplo',
    cnpj: '98765432000198',
    active: false,
  },
];

/** How far each demo order is taken through the flow. */
export type DemoStage =
  | 'pending_data'
  | 'ready'
  | 'order_cancelled'
  | 'quoted'
  | 'no_quote'
  | 'shipment_created'
  | 'shipment_cancelled'
  | 'dispatched'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'delivery_failed'
  | 'returning'
  | 'lost';

export interface DemoOrder {
  stage: DemoStage;
  request: CreateOrderRequest;
}

type State = CreateOrderRequest['deliveryAddress']['state'];

const PLACES: Record<string, { city: string; state: State; cep: string }> = {
  saoPaulo: { city: 'Sao Paulo', state: 'SP', cep: '01310100' },
  rio: { city: 'Rio de Janeiro', state: 'RJ', cep: '20040002' },
  beloHorizonte: { city: 'Belo Horizonte', state: 'MG', cep: '30130010' },
  salvador: { city: 'Salvador', state: 'BA', cep: '40020000' },
  recife: { city: 'Recife', state: 'PE', cep: '50030000' },
  curitiba: { city: 'Curitiba', state: 'PR', cep: '80010000' },
  portoAlegre: { city: 'Porto Alegre', state: 'RS', cep: '90010000' },
  // The mock quote provider answers "no coverage" for CEPs starting with 99.
  uncovered: { city: 'Passo Fundo', state: 'RS', cep: '99010000' },
};

const PRODUCTS = [
  { sku: 'BOOK-01', description: 'Livro', unitValueCents: 6_990, size: [450, 230, 160, 40] },
  { sku: 'SHOE-42', description: 'Tenis', unitValueCents: 34_900, size: [900, 340, 220, 130] },
  { sku: 'PHONE-X', description: 'Smartphone', unitValueCents: 219_900, size: [500, 180, 100, 70] },
  {
    sku: 'BLEND-5',
    description: 'Liquidificador',
    unitValueCents: 18_990,
    size: [3200, 300, 250, 420],
  },
] as const;

const SCENARIOS: readonly [DemoStage, keyof typeof PLACES, string][] = [
  ['pending_data', 'saoPaulo', 'Cliente Demo Um'],
  ['ready', 'rio', 'Cliente Demo Dois'],
  ['ready', 'curitiba', 'Cliente Demo Tres'],
  ['order_cancelled', 'recife', 'Cliente Demo Quatro'],
  ['quoted', 'salvador', 'Cliente Demo Cinco'],
  ['no_quote', 'uncovered', 'Cliente Demo Seis'],
  ['shipment_created', 'beloHorizonte', 'Cliente Demo Sete'],
  ['shipment_cancelled', 'portoAlegre', 'Cliente Demo Oito'],
  ['dispatched', 'saoPaulo', 'Cliente Demo Nove'],
  ['in_transit', 'recife', 'Cliente Demo Dez'],
  ['in_transit', 'salvador', 'Cliente Demo Onze'],
  ['out_for_delivery', 'rio', 'Cliente Demo Doze'],
  ['delivered', 'curitiba', 'Cliente Demo Treze'],
  ['delivered', 'saoPaulo', 'Cliente Demo Quatorze'],
  ['delivery_failed', 'beloHorizonte', 'Cliente Demo Quinze'],
  ['returning', 'portoAlegre', 'Cliente Demo Dezesseis'],
  ['lost', 'salvador', 'Cliente Demo Dezessete'],
];

export const ORDERS: readonly DemoOrder[] = SCENARIOS.map(([stage, placeKey, name], index) => {
  const place = PLACES[placeKey]!;
  const product = PRODUCTS[index % PRODUCTS.length]!;
  const [weightGrams, lengthMm, widthMm, heightMm] = product.size;
  const quantity = (index % 3) + 1;
  const number = String(index + 1).padStart(4, '0');

  return {
    stage,
    request: {
      source: 'demo-seed',
      externalReference: `PED-${number}`,
      recipient: { name, document: '12345678909', email: `cliente${number}@example.com` },
      deliveryAddress: {
        street: 'Rua Exemplo',
        number: String(100 + index),
        district: 'Centro',
        ...place,
      },
      items: [
        {
          sku: product.sku,
          description: product.description,
          quantity,
          unitValueCents: product.unitValueCents,
          // An order without measures stays `pending_data`.
          ...(stage !== 'pending_data' && { weightGrams, lengthMm, widthMm, heightMm }),
        },
      ],
      declaredValueCents: product.unitValueCents * quantity,
    },
  };
});

/** Public on purpose: these accounts exist only where the seed runs, never in production. */
export const DEMO_PASSWORD = 'tms-demo-password';

export interface DemoUser {
  email: string;
  name: string;
  role: Role;
  password: string;
}

export const USERS: readonly DemoUser[] = (['viewer', 'operator', 'admin'] as const).map(
  (role) => ({
    email: `${role}@example.com`,
    name: `Demo ${role}`,
    role,
    password: DEMO_PASSWORD,
  }),
);
