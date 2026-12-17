import type { Shipment } from '@tms/shared';
import Link from 'next/link';
import { LocalDateTime } from '@/components/local-date-time';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBrl, formatCep, formatInteger } from '@/lib/format';
import { ShipmentStatusBadge } from './status';

/** What the shipment is waiting for, when the page offers no action for it. */
const NEXT_STEP: Partial<Record<Shipment['status'], string>> = {
  created: 'Not dispatched yet. Record the dispatch with the tracking code issued by the carrier.',
  cancelled: 'This shipment was cancelled.',
};

export function ShipmentDetails({
  shipment,
  actions,
  canReport,
}: {
  shipment: Shipment;
  /** What can be done with the shipment, provided by the page. */
  actions?: React.ReactNode;
  /** Whether to offer opening an occurrence. */
  canReport: boolean;
}) {
  const { carrier, parcel, destination: address } = shipment;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Shipment</h1>
        <ShipmentStatusBadge status={shipment.status} />
      </div>
      {NEXT_STEP[shipment.status] && (
        <p className="text-sm text-muted-foreground">{NEXT_STEP[shipment.status]}</p>
      )}
      <p className="text-sm">
        <Link href={`/orders/${shipment.orderId}`} className="underline">
          View order
        </Link>{' '}
        ·{' '}
        <Link href={`/freight/${shipment.quotationId}`} className="underline">
          View quotation
        </Link>{' '}
        ·{' '}
        <Link href={`/shipments/${shipment.id}/tracking`} className="underline">
          Tracking timeline
        </Link>{' '}
        ·{' '}
        <Link href={`/occurrences?shipmentId=${shipment.id}`} className="underline">
          Occurrences
        </Link>
        {canReport && (
          <>
            {' '}
            ·{' '}
            <Link href={`/occurrences/new?shipmentId=${shipment.id}`} className="underline">
              Report an occurrence
            </Link>
          </>
        )}
      </p>
      {actions}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <Section title="Carrier">
          <Field label="Carrier">
            <Link href={`/carriers/${carrier.id}`} className="underline">
              {carrier.name}
            </Link>
          </Field>
          <Field label="Service">{carrier.serviceName}</Field>
          <Field label="Agreed price">{formatBrl(shipment.agreedPriceCents)}</Field>
          <Field label="Promised by">
            <LocalDateTime value={shipment.promisedBy} />
          </Field>
        </Section>

        <Section title="Dispatch">
          <Field label="Tracking code">{shipment.trackingCode ?? 'Not dispatched'}</Field>
          <Field label="Dispatched">
            {shipment.dispatchedAt ? <LocalDateTime value={shipment.dispatchedAt} /> : '—'}
          </Field>
          <Field label="Delivered">
            {shipment.deliveredAt ? <LocalDateTime value={shipment.deliveredAt} /> : '—'}
          </Field>
          <Field label="Created">
            <LocalDateTime value={shipment.createdAt} />
          </Field>
          <Field label="Last update">
            <LocalDateTime value={shipment.updatedAt} />
          </Field>
        </Section>

        <Section title="Parcel">
          <Field label="Weight">{formatInteger(parcel.weightGrams)} g</Field>
          <Field label="L × W × H">
            {parcel.lengthMm} × {parcel.widthMm} × {parcel.heightMm} mm
          </Field>
        </Section>
      </div>

      <Section title="Destination">
        <Field label="Recipient">{address.recipientName}</Field>
        <Field label="Street">
          {address.street}, {address.number}
        </Field>
        {address.complement && <Field label="Complement">{address.complement}</Field>}
        <Field label="District">{address.district}</Field>
        <Field label="City">
          {address.city}/{address.state}
        </Field>
        <Field label="CEP">{formatCep(address.cep)}</Field>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="space-y-2 text-sm">{children}</dl>
      </CardContent>
    </Card>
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
