import type { ListOccurrencesResponse, Occurrence } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import OccurrenceLoading from '@/app/(app)/occurrences/[id]/loading';
import OccurrenceNotFound from '@/app/(app)/occurrences/[id]/not-found';
import { DemoOperatorNotice } from './demo-operator-notice';
import { OccurrenceDetails } from './occurrence-details';
import { OccurrenceList } from './occurrence-list';
import { OccurrenceSearchForm } from './occurrence-search-form';
import {
  OCCURRENCE_SEVERITY_FILTERS,
  OCCURRENCE_SEVERITY_LABELS,
  OCCURRENCE_STATUS_FILTERS,
  OCCURRENCE_STATUS_LABELS,
  OCCURRENCE_TYPE_FILTERS,
  OCCURRENCE_TYPE_LABELS,
} from './status';
import {
  closedOccurrence,
  fromTrackingOccurrence,
  inProgressOccurrence,
  openOccurrence,
  resolvedOccurrence,
  summaryOf,
} from './testing';

const text = (html: string) => html.replace(/&#x27;/g, "'").replace(/ /g, ' ');

const renderList = (page: Partial<ListOccurrencesResponse>, filtered = false, canOpen = true) =>
  text(
    renderToStaticMarkup(
      <OccurrenceList
        page={{
          items: [summaryOf(inProgressOccurrence)],
          total: 1,
          limit: 20,
          offset: 0,
          ...page,
        }}
        searchParams={{}}
        filtered={filtered}
        canOpen={canOpen}
      />,
    ),
  );

const renderDetails = (occurrence: Occurrence) =>
  text(renderToStaticMarkup(<OccurrenceDetails occurrence={occurrence} />));

describe('OccurrenceList', () => {
  it('links each occurrence and its shipment, with type, cause, severity, owner and status', () => {
    const html = renderList({});

    expect(html).toContain(`href="/occurrences/${inProgressOccurrence.id}"`);
    expect(html).toContain(`href="/shipments/${inProgressOccurrence.shipmentId}"`);
    expect(html).toContain('Delay');
    expect(html).toContain('hub congestion');
    expect(html).toContain('High');
    expect(html).toContain('Bruno Lima');
    expect(html).toContain('In progress');
  });

  it('shows a dash for an occurrence without owner', () => {
    expect(renderList({ items: [summaryOf(openOccurrence)] })).toContain('>—<');
  });

  it('paginates', () => {
    const html = renderList({ total: 45, limit: 20, offset: 20 });

    expect(html).toContain('21–40 of 45');
    expect(html).toContain('href="/occurrences"');
    expect(html).toContain('href="/occurrences?offset=40"');
  });

  it('does not invite who may not open one', () => {
    expect(renderList({ items: [], total: 0 }, false, false)).not.toContain('/occurrences/new');
  });

  it('invites to open the first occurrence when there are none', () => {
    const html = renderList({ items: [], total: 0 });

    expect(html).toContain('No occurrences yet');
    expect(html).toContain('href="/occurrences/new"');
  });

  it('explains an empty filtered result', () => {
    const html = renderList({ items: [], total: 0 }, true);

    expect(html).toContain('No occurrences match these filters');
    expect(html).toContain('matches the whole name exactly');
  });

  it('points back to the first page when the offset is past the end', () => {
    expect(renderList({ items: [], total: 5, offset: 40 })).toContain('Go to the first page');
  });

  it('offers a filter for every status, type and severity the API knows', () => {
    expect(OCCURRENCE_STATUS_FILTERS).toHaveLength(
      Object.keys(OCCURRENCE_STATUS_LABELS).length + 1,
    );
    expect(OCCURRENCE_TYPE_FILTERS).toHaveLength(Object.keys(OCCURRENCE_TYPE_LABELS).length + 1);
    expect(OCCURRENCE_SEVERITY_FILTERS).toHaveLength(
      Object.keys(OCCURRENCE_SEVERITY_LABELS).length + 1,
    );
  });
});

describe('OccurrenceSearchForm', () => {
  it('keeps the other filters and fills in the current text filters', () => {
    const html = renderToStaticMarkup(
      <OccurrenceSearchForm
        searchParams={{ status: 'open', severity: 'high', assignee: 'Bruno', offset: '20' }}
        invalidShipmentId={false}
      />,
    );

    expect(html).toContain('method="get"');
    expect(html).toContain('name="status" value="open"');
    expect(html).toContain('name="severity" value="high"');
    expect(html).toContain('name="assignee" value="Bruno"');
    // Submitting returns to the first page.
    expect(html).not.toContain('name="offset"');
  });

  it('says when the shipment filter was ignored', () => {
    const html = renderToStaticMarkup(
      <OccurrenceSearchForm searchParams={{ shipmentId: 'BR123' }} invalidShipmentId />,
    );

    expect(html).toContain('not a shipment ID');
    expect(html).toContain('aria-invalid="true"');
  });
});

describe('OccurrenceDetails', () => {
  it('shows the problem, its source and the shipment links', () => {
    const html = renderDetails(openOccurrence);

    expect(html).toContain('Delay: hub congestion');
    expect(html).toContain('The parcel has been at the Cajamar hub for two days.');
    expect(html).toContain('Opened manually');
    expect(html).toContain('Not assigned');
    expect(html).toContain('Not resolved');
    expect(html).toContain('Nobody owns it yet');
    expect(html).toContain(`href="/shipments/${openOccurrence.shipmentId}"`);
    expect(html).toContain(`href="/shipments/${openOccurrence.shipmentId}/tracking"`);
    expect(html).toContain(`href="/occurrences?shipmentId=${openOccurrence.shipmentId}"`);
    expect(html).not.toContain('Evidence');
  });

  it('links the tracking event that raised it', () => {
    const html = renderDetails(fromTrackingOccurrence);

    expect(html).toContain('Raised from a tracking event');
    expect(html).toContain(
      `href="/shipments/${fromTrackingOccurrence.shipmentId}/tracking#event-${fromTrackingOccurrence.trackingEventId}"`,
    );
  });

  it('shows the owner, resolution and close reason', () => {
    expect(renderDetails(inProgressOccurrence)).toContain('Bruno Lima');

    const resolved = renderDetails(resolvedOccurrence);
    expect(resolved).toContain('Delivered one day late.');
    expect(resolved).toContain('Confirm the resolution to close it');

    const closed = renderDetails(closedOccurrence);
    expect(closed).toContain('Resolution confirmed');
    expect(closed).toContain('Reopen it if the problem came back');
  });

  it('lists the history oldest first, with actor, transition and note', () => {
    const html = renderDetails(closedOccurrence);
    const positions = ['Opened', 'Assigned', 'Note', 'Resolved', 'Closed'].map((label) =>
      html.indexOf(`<span class="font-medium">${label}</span>`),
    );

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(html).toContain('Open → In progress');
    expect(html).toContain('by Bruno Lima');
    expect(html).toContain('Carrier promises a new attempt tomorrow.');
  });

  it('orders the history by time even if it arrives out of order', () => {
    const shuffled = {
      ...inProgressOccurrence,
      actions: [...inProgressOccurrence.actions].reverse(),
    };
    const html = renderDetails(shuffled);

    expect(html.indexOf('>Opened<')).toBeLessThan(html.indexOf('>Assigned<'));
    expect(html.indexOf('>Assigned<')).toBeLessThan(html.indexOf('>Note<'));
  });

  it('offers no way to edit the history', () => {
    const html = renderDetails(closedOccurrence);
    const history = html.slice(html.indexOf('Handling history'));

    expect(history).not.toContain('<button');
    expect(history).not.toContain('<form');
  });
});

describe('DemoOperatorNotice', () => {
  it('names the demo identity and says it is not a sign-in', () => {
    const html = text(renderToStaticMarkup(<DemoOperatorNotice operator="demo-operator" />));

    expect(html).toContain('No sign-in yet');
    expect(html).toContain('demo-operator');
    expect(html).toContain('not verified');
  });
});

describe('occurrence route states', () => {
  it('has a loading state', () => {
    expect(renderToStaticMarkup(<OccurrenceLoading />)).toContain('Loading occurrence');
  });

  it('has a not-found state', () => {
    const html = renderToStaticMarkup(<OccurrenceNotFound />);

    expect(html).toContain('Occurrence not found');
    expect(html).toContain('href="/occurrences"');
  });
});
