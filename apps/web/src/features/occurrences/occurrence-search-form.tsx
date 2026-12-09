import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import type { SearchParams } from '@/lib/url-state';

/** Parameters the text filters set themselves, so they are not repeated as hidden fields. */
const OWN = ['shipmentId', 'assignee', 'offset'];

/**
 * Shipment and owner filters, as a plain GET form: it works without JavaScript and keeps the other
 * filters. Submitting returns to the first page.
 */
export function OccurrenceSearchForm({
  searchParams,
  invalidShipmentId,
}: {
  searchParams: SearchParams;
  /** The URL had a shipment filter that is not a valid id; the API was asked without it. */
  invalidShipmentId: boolean;
}) {
  const value = (name: string) => {
    const raw = searchParams[name];
    return (Array.isArray(raw) ? raw[0] : raw) ?? '';
  };
  const kept = Object.keys(searchParams).filter((key) => !OWN.includes(key) && value(key));

  return (
    <form
      method="get"
      action="/occurrences"
      role="search"
      aria-label="Filter by shipment and owner"
      className="flex flex-col gap-2"
    >
      {kept.map((key) => (
        <input key={key} type="hidden" name={key} value={value(key)} />
      ))}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filter-shipment" className="text-sm font-medium">
            Shipment ID
          </label>
          <Input
            id="filter-shipment"
            name="shipmentId"
            defaultValue={value('shipmentId')}
            placeholder="e.g. 3f0c8a54-6a53-4a9b-9a1e-0d8f3f9a2b10"
            autoComplete="off"
            aria-invalid={invalidShipmentId || undefined}
            aria-describedby={invalidShipmentId ? 'filter-shipment-error' : undefined}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="filter-assignee" className="text-sm font-medium">
            Owner
          </label>
          <Input
            id="filter-assignee"
            name="assignee"
            defaultValue={value('assignee')}
            maxLength={100}
            autoComplete="off"
          />
        </div>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </div>
      {invalidShipmentId && (
        <p id="filter-shipment-error" className="text-xs text-destructive">
          This is not a shipment ID, so the list is not filtered by shipment.
        </p>
      )}
    </form>
  );
}
