import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { hrefWith, type SearchParams } from '@/lib/url-state';

/** Offset pagination for the `{ total, limit, offset }` list responses of the API. */
export function Pagination({
  total,
  limit,
  offset,
  pathname,
  searchParams,
}: {
  total: number;
  limit: number;
  offset: number;
  pathname: string;
  searchParams: SearchParams;
}) {
  const link = (label: string, target: number, enabled: boolean) =>
    enabled ? (
      <Button asChild variant="outline" size="sm">
        <Link href={hrefWith(pathname, searchParams, { offset: target || undefined })}>
          {label}
        </Link>
      </Button>
    ) : (
      <Button variant="outline" size="sm" disabled>
        {label}
      </Button>
    );

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 text-sm">
      <p className="text-muted-foreground">
        {offset + 1}–{Math.min(offset + limit, total)} of {total}
      </p>
      <div className="flex gap-2">
        {link('Previous', Math.max(offset - limit, 0), offset > 0)}
        {link('Next', offset + limit, offset + limit < total)}
      </div>
    </nav>
  );
}
