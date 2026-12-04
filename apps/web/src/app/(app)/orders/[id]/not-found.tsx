import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';

export default function OrderNotFound() {
  return (
    <div className="mx-auto max-w-7xl">
      <EmptyState title="Order not found" description="It does not exist or the address is wrong.">
        <Link href="/orders" className="underline">
          Back to orders
        </Link>
      </EmptyState>
    </div>
  );
}
