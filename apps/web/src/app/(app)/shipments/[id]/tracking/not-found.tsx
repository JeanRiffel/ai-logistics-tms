import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';

export default function TrackingNotFound() {
  return (
    <div className="mx-auto max-w-7xl">
      <EmptyState
        title="Shipment not found"
        description="It does not exist or the address is wrong, so there is no timeline."
      >
        <Link href="/shipments" className="underline">
          Back to shipments
        </Link>
      </EmptyState>
    </div>
  );
}
