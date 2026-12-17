'use client';

import type { Quotation, Quote } from '@tms/shared';
import Link from 'next/link';
import { useActionState } from 'react';
import { FormMessage } from '@/components/forms/form-message';
import { LocalDateTime } from '@/components/local-date-time';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatBrl } from '@/lib/format';
import { IDLE_FORM } from '@/lib/forms/form-state';
import { selectQuoteAction } from './actions';

const COLUMNS = ['Rank', 'Carrier', 'Service', 'Price', 'Lead time', 'Valid until', 'Status'];

const NOTICE: Partial<Record<Quotation['status'], string>> = {
  selected: 'A quote was selected. A quotation accepts only one selection.',
  no_quote: 'No carrier returned a valid quote, so there is nothing to select.',
  expired: 'Every valid quote has expired and can no longer be selected. Request a new quotation.',
};

type QuoteState = 'selected' | 'failed' | 'expired' | 'valid';

function stateOf(quote: Quote, quotation: Quotation, now: string): QuoteState {
  if (quote.id === quotation.selectedQuoteId) return 'selected';
  if (quote.failure) return 'failed';
  // The same boundary as the API: a quote is no longer valid at `validUntil`.
  return quote.validUntil && Date.parse(quote.validUntil) <= Date.parse(now) ? 'expired' : 'valid';
}

/**
 * The quotes of a quotation, in the order the API ranked them, with the selection buttons. The
 * whole table is one form, so its message stays when the buttons disappear after the answer.
 */
export function QuoteComparison({
  quotation,
  carrierNames,
  now,
  canSelect,
}: {
  quotation: Quotation;
  /** Names by carrier id; a missing one is shown by its id. */
  carrierNames: Record<string, string>;
  /** When the page was rendered. The API still refuses what expires afterwards. */
  now: string;
  /** Whether the user may select a quote. */
  canSelect: boolean;
}) {
  const [state, action, pending] = useActionState(selectQuoteAction, IDLE_FORM);
  const selectable = canSelect && quotation.status === 'quoted';

  if (quotation.quotes.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No carrier was asked: there was no active carrier.
      </p>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="quotationId" value={quotation.id} />
      {NOTICE[quotation.status] && (
        <p className="text-sm text-muted-foreground">{NOTICE[quotation.status]}</p>
      )}
      <FormMessage state={state} />
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <caption className="sr-only">Quotes, in ranking order; failed quotes last</caption>
          <thead className="text-left text-muted-foreground">
            <tr className="border-b">
              {COLUMNS.map((column) => (
                <th key={column} scope="col" className="py-2 pr-4 font-medium">
                  {column}
                </th>
              ))}
              <th scope="col" className="py-2 font-medium">
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {quotation.quotes.map((quote) => {
              const quoteState = stateOf(quote, quotation, now);
              const carrier = carrierNames[quote.carrierId] ?? quote.carrierId;
              return (
                <tr key={quote.id} className="border-b align-top last:border-0">
                  <td className="py-2 pr-4 tabular-nums">{quote.rank ?? '—'}</td>
                  <td className="py-2 pr-4">
                    <Link href={`/carriers/${quote.carrierId}`} className="underline">
                      {carrier}
                    </Link>
                  </td>
                  <td className="py-2 pr-4">{quote.serviceName}</td>
                  <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                    {quote.priceCents === null ? '—' : formatBrl(quote.priceCents)}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">
                    {formatLeadTime(quote.leadTimeBusinessDays)}
                  </td>
                  <td className="py-2 pr-4 whitespace-nowrap">
                    {quote.validUntil ? <LocalDateTime value={quote.validUntil} /> : '—'}
                  </td>
                  <td className="py-2 pr-4">
                    <QuoteStateBadge state={quoteState} />
                    {quote.failure && (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {quote.failure.message} ({quote.failure.code})
                      </span>
                    )}
                  </td>
                  <td className="py-2">
                    {selectable && quoteState === 'valid' && (
                      <Button
                        type="submit"
                        name="quoteId"
                        value={quote.id}
                        variant="outline"
                        size="sm"
                        disabled={pending}
                        aria-label={`Select ${quote.serviceName} from ${carrier}`}
                      >
                        Select
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </form>
  );
}

function formatLeadTime(days: number | null): string {
  if (days === null) return '—';
  return `${days} business ${days === 1 ? 'day' : 'days'}`;
}

function QuoteStateBadge({ state }: { state: QuoteState }) {
  const labels: Record<QuoteState, string> = {
    selected: 'Selected',
    failed: 'Failed',
    expired: 'Expired',
    valid: 'Valid',
  };
  return (
    <Badge
      variant={
        state === 'selected'
          ? 'default'
          : state === 'valid'
            ? 'secondary'
            : state === 'failed'
              ? 'destructive'
              : 'outline'
      }
    >
      {labels[state]}
    </Badge>
  );
}
