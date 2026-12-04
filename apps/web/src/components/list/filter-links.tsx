import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { hrefWith, type SearchParams } from '@/lib/url-state';

/** One filter as a group of links. Changing it goes back to the first page. */
export function FilterLinks({
  label,
  param,
  options,
  pathname,
  searchParams,
  current,
}: {
  label: string;
  param: string;
  /** `value: undefined` removes the filter. */
  options: { label: string; value: string | undefined }[];
  pathname: string;
  searchParams: SearchParams;
  current: string | undefined;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {options.map((option) => {
        const selected = option.value === current;
        return (
          <Button key={option.label} asChild size="sm" variant={selected ? 'secondary' : 'ghost'}>
            <Link
              href={hrefWith(pathname, searchParams, {
                [param]: option.value,
                offset: undefined,
              })}
              aria-current={selected ? 'true' : undefined}
            >
              {option.label}
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}
