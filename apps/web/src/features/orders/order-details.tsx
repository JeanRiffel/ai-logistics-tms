import type { Order } from '@tms/shared';
import { LocalDateTime } from '@/components/local-date-time';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatBrl, formatCep, formatDocument, formatInteger } from '@/lib/format';
import { OrderStatusBadge } from './status';

/** What the order is waiting for, when the page offers no action for it. */
const NEXT_STEP: Partial<Record<Order['status'], string>> = {
  pending_data:
    'Some items have no weight and dimensions, so this order cannot be quoted. Orders cannot be edited yet.',
};

export function OrderDetails({
  order,
  actions,
}: {
  order: Order;
  /** What can be done with the order, provided by the page: other modules own those actions. */
  actions?: React.ReactNode;
}) {
  const { recipient, deliveryAddress: address, items } = order;
  // Every item is measured, or the total weight would understate the parcel.
  const totalGrams = items.every((item) => item.weightGrams !== null)
    ? items.reduce((sum, item) => sum + (item.weightGrams ?? 0) * item.quantity, 0)
    : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Order {order.externalReference}</h1>
        <OrderStatusBadge status={order.status} />
      </div>
      {NEXT_STEP[order.status] && (
        <p className="text-sm text-muted-foreground">{NEXT_STEP[order.status]}</p>
      )}
      {actions}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <Section title="Order">
          <Field label="Source">{order.source}</Field>
          <Field label="Declared value">{formatBrl(order.declaredValueCents)}</Field>
          <Field label="Total weight">
            {totalGrams === null ? 'Not informed' : `${formatInteger(totalGrams)} g`}
          </Field>
          <Field label="Received">
            <LocalDateTime value={order.receivedAt} />
          </Field>
          <Field label="Last update">
            <LocalDateTime value={order.updatedAt} />
          </Field>
        </Section>

        <Section title="Recipient">
          <Field label="Name">{recipient.name}</Field>
          <Field label="CPF/CNPJ">{formatDocument(recipient.document)}</Field>
          <Field label="Email">{recipient.email ?? 'Not informed'}</Field>
          <Field label="Phone">{recipient.phone ?? 'Not informed'}</Field>
        </Section>

        <Section title="Delivery address">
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

      <Card>
        <CardHeader>
          <CardTitle>Items</CardTitle>
        </CardHeader>
        <CardContent className="relative overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Items of the order</caption>
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="py-2 pr-4 font-medium">
                  Item
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Quantity
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Unit value
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  Unit weight
                </th>
                <th scope="col" className="py-2 font-medium">
                  L × W × H
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                // The same SKU may appear twice, and items never change: the position identifies one.
                <tr key={index} className="border-b last:border-0">
                  <td className="py-2 pr-4">
                    {item.description}
                    <span className="block text-xs text-muted-foreground">{item.sku}</span>
                  </td>
                  <td className="py-2 pr-4 tabular-nums">{formatInteger(item.quantity)}</td>
                  <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                    {formatBrl(item.unitValueCents)}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                    {item.weightGrams === null ? '—' : `${formatInteger(item.weightGrams)} g`}
                  </td>
                  <td className="py-2 whitespace-nowrap tabular-nums">
                    {item.lengthMm === null
                      ? '—'
                      : `${item.lengthMm} × ${item.widthMm} × ${item.heightMm} mm`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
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
