import Link from 'next/link';
import { EmptyState } from '@/components/feedback/empty-state';

export default function OccurrenceNotFound() {
  return (
    <div className="mx-auto max-w-7xl">
      <EmptyState
        title="Occurrence not found"
        description="It does not exist or the address is wrong."
      >
        <Link href="/occurrences" className="underline">
          Back to occurrences
        </Link>
      </EmptyState>
    </div>
  );
}
