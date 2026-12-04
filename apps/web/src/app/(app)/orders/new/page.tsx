import type { Metadata } from 'next';
import Link from 'next/link';
import { OrderForm } from '@/features/orders/order-form';

export const metadata: Metadata = { title: 'New order' };

export default function NewOrderPage() {
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <Link href="/orders" className="text-sm text-muted-foreground underline">
        Back to orders
      </Link>
      <h1 className="text-2xl font-semibold tracking-tight">New order</h1>
      <OrderForm />
    </div>
  );
}
