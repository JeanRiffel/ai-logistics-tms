import type { Carrier } from '@tms/shared';
import { LocalDateTime } from '@/components/local-date-time';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCnpj } from '@/lib/format';
import { CarrierStatusBadge } from './status';

export function CarrierDetails({ carrier }: { carrier: Carrier }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{carrier.legalName}</h1>
        <CarrierStatusBadge active={carrier.active} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Registration</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="space-y-2 text-sm">
            <Field label="Trade name">{carrier.tradeName ?? 'Not informed'}</Field>
            <Field label="CNPJ">{formatCnpj(carrier.cnpj)}</Field>
            <Field label="Registered">
              <LocalDateTime value={carrier.createdAt} />
            </Field>
            <Field label="Last update">
              <LocalDateTime value={carrier.updatedAt} />
            </Field>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}
