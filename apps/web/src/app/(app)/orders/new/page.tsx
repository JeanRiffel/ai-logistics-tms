import { NotAllowed } from '@/components/feedback/not-allowed';
import { getPermissions } from '@/lib/auth/permissions';
import type { Metadata } from 'next';
import Link from 'next/link';
import { OrderForm } from '@/features/orders/order-form';

export const metadata: Metadata = { title: 'New order' };

export default async function NewOrderPage() {
  const permissions = await getPermissions();

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <Link href="/orders" className="text-sm text-muted-foreground underline">
        Back to orders
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">New order</h1>
      {permissions.has('orders:write') ? <OrderForm /> : <NotAllowed />}
    </div>
  );
}
