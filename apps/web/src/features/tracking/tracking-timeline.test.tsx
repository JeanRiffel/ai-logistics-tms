import type { TrackingTimeline } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NORMALIZED_STATUS_LABELS } from './status';
import { inTransitEvent, timeline, unmappedEvent } from './testing';
import { TrackingTimelineView } from './tracking-timeline';

const render = (value: Partial<TrackingTimeline> = {}) =>
  renderToStaticMarkup(<TrackingTimelineView timeline={{ ...timeline, ...value }} />);

describe('TrackingTimelineView', () => {
  it('shows each event as the carrier reported it, with both times, location and source', () => {
    const html = render();

    expect(html).toContain('Objeto em trânsito');
    expect(html).toContain('In transit');
    expect(html).toContain('Occurred (carrier time)');
    expect(html).toContain('Recorded here');
    expect(html).toContain(`dateTime="${inTransitEvent.occurredAt}"`);
    expect(html).toContain(`dateTime="${inTransitEvent.recordedAt}"`);
    expect(html).toContain('São Paulo/SP');
    expect(html).toContain('mock');
  });

  it('keeps the order of the API, which is oldest first', () => {
    const html = render({ events: [inTransitEvent, unmappedEvent] });
    expect(html.indexOf('Objeto em trânsito')).toBeLessThan(html.indexOf('Aguardando retirada'));

    const reversed = render({ events: [unmappedEvent, inTransitEvent] });
    expect(reversed.indexOf('Aguardando retirada')).toBeLessThan(
      reversed.indexOf('Objeto em trânsito'),
    );
  });

  it('shows the shipment status apart from the events, without claiming an event changed it', () => {
    const html = render({ shipmentStatus: 'dispatched' });

    expect(html).toContain('a report does not always change that status');
    expect(html).not.toMatch(/status changed|changed the status to|updated the status/i);
  });

  it('marks an unmapped carrier status as not recognised and shows a missing location', () => {
    const html = render();

    expect(html).toContain('Aguardando retirada');
    expect(html).toContain('Not recognised');
    expect(html).toContain('Not informed');
  });

  it('explains an empty timeline of a shipment that was not dispatched', () => {
    const html = render({ events: [], trackingCode: null, shipmentStatus: 'created' });

    expect(html).toContain('No events reported yet');
    expect(html).toContain('was not dispatched');
    expect(html).toContain('none yet');
    expect(html).not.toContain('<ol');
  });

  it('explains an empty timeline of a dispatched shipment', () => {
    const html = render({ events: [] });

    expect(html).toContain('No carrier has reported on this tracking code');
    expect(html).toContain('BR123456789');
  });

  it('labels every normalized status the contract knows', () => {
    expect(Object.keys(NORMALIZED_STATUS_LABELS)).toHaveLength(9);
  });
});
