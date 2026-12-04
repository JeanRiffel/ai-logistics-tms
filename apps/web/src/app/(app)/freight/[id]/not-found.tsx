import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';

export default function QuotationNotFound() {
  return (
    <div className="mx-auto max-w-7xl">
      <EmptyState
        title="Quotation not found"
        description="It does not exist or the address is wrong."
      >
        <Link href="/freight" className="underline">
          Back to freight quotes
        </Link>
      </EmptyState>
    </div>
  );
}
