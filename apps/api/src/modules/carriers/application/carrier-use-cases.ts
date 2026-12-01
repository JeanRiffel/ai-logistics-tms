import { NotFoundError } from '../../../shared/errors/application-error.js';
import { duplicateCnpj } from '../domain/carrier-errors.js';
import { Carrier } from '../domain/carrier.js';
import type {
  CarrierPage,
  CarrierRepository,
  ListCarriersCriteria,
} from '../domain/carrier.repository.js';
import { parseCnpj } from '../domain/cnpj.js';

export interface CarrierUseCaseDeps {
  carriers: CarrierRepository;
  newId: () => string;
  now: () => Date;
}

export interface RegisterCarrierCommand {
  legalName: string;
  tradeName?: string | undefined;
  cnpj: string;
}

export interface UpdateCarrierCommand {
  id: string;
  legalName?: string | undefined;
  tradeName?: string | null | undefined;
  active?: boolean | undefined;
}

export function makeRegisterCarrier({ carriers, newId, now }: CarrierUseCaseDeps) {
  return async (command: RegisterCarrierCommand): Promise<Carrier> => {
    const cnpj = parseCnpj(command.cnpj);
    if (await carriers.findByCnpj(cnpj)) throw duplicateCnpj();

    const carrier = Carrier.register({
      id: newId(),
      legalName: command.legalName,
      tradeName: command.tradeName,
      cnpj,
      now: now(),
    });
    // The adapter also reports a duplicate, which covers two requests racing past the check above.
    await carriers.add(carrier);
    return carrier;
  };
}

export function makeUpdateCarrier({ carriers, now }: CarrierUseCaseDeps) {
  return async (command: UpdateCarrierCommand): Promise<Carrier> => {
    const carrier = await carriers.findById(command.id);
    if (!carrier) throw new NotFoundError('Carrier', command.id);

    carrier.update({
      legalName: command.legalName,
      tradeName: command.tradeName,
      active: command.active,
      now: now(),
    });
    await carriers.save(carrier);
    return carrier;
  };
}

export function makeGetCarrier({ carriers }: CarrierUseCaseDeps) {
  return async (id: string): Promise<Carrier> => {
    const carrier = await carriers.findById(id);
    if (!carrier) throw new NotFoundError('Carrier', id);
    return carrier;
  };
}

export function makeListCarriers({ carriers }: CarrierUseCaseDeps) {
  return (criteria: ListCarriersCriteria): Promise<CarrierPage> => carriers.list(criteria);
}

export type CarrierUseCases = {
  registerCarrier: ReturnType<typeof makeRegisterCarrier>;
  updateCarrier: ReturnType<typeof makeUpdateCarrier>;
  getCarrier: ReturnType<typeof makeGetCarrier>;
  listCarriers: ReturnType<typeof makeListCarriers>;
};

export function makeCarrierUseCases(deps: CarrierUseCaseDeps): CarrierUseCases {
  return {
    registerCarrier: makeRegisterCarrier(deps),
    updateCarrier: makeUpdateCarrier(deps),
    getCarrier: makeGetCarrier(deps),
    listCarriers: makeListCarriers(deps),
  };
}
