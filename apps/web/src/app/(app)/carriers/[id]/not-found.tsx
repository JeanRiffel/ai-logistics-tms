import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';

export default function CarrierNotFound() {
  return (
    <div className="mx-auto max-w-7xl">
      <EmptyState
        title="Carrier not found"
        description="It does not exist or the address is wrong."
      >
        <Link href="/carriers" className="underline">
          Back to carriers
        </Link>
      </EmptyState>
    </div>
  );
}
