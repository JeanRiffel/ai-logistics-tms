import type { ListShipmentsResponse, Shipment } from '@tms/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ShipmentDetails } from './shipment-details';
import { ShipmentList } from './shipment-list';
import { SHIPMENT_STATUS_FILTERS, SHIPMENT_STATUS_LABELS } from './status';
import { createdShipment, dispatchedShipment } from './testing';

const text = (html: string) => html.replace(/ /g, ' ');

const renderList = (page: Partial<ListShipmentsResponse>) =>
  text(
    renderToStaticMarkup(
      <ShipmentList
        page={{ items: [createdShipment], total: 1, limit: 20, offset: 0, ...page }}
        searchParams={{}}
      />,
    ),
  );

const renderDetails = (shipment: Shipment, actions?: React.ReactNode, canReport = true) =>
  text(
    renderToStaticMarkup(
      <ShipmentDetails shipment={shipment} actions={actions} canReport={canReport} />,
    ),
  );

describe('ShipmentList', () => {
  it('links each shipment and shows carrier, price and status', () => {
    const html = renderList({});

    expect(html).toContain(`href="/shipments/${createdShipment.id}"`);
    expect(html).toContain('Transportadora Demo');
    expect(html).toContain('R$ 25,90');
    expect(html).toContain('Created');
  });

  it('shows the tracking code once there is one', () => {
    expect(renderList({ items: [dispatchedShipment] })).toContain('BR123456789');
  });

  it('has an empty state', () => {
    expect(renderList({ items: [], total: 0 })).toContain('No shipments found');
  });

  it('points back to the first page when the offset is past the end', () => {
    expect(renderList({ items: [], total: 5, offset: 40 })).toContain('Go to the first page');
  });

  it('offers a filter for every status the API knows', () => {
    expect(SHIPMENT_STATUS_FILTERS).toHaveLength(Object.keys(SHIPMENT_STATUS_LABELS).length + 1);
  });
});

describe('ShipmentDetails', () => {
  it('shows a created shipment as waiting for dispatch', () => {
    const html = renderDetails(createdShipment);

    expect(html).toContain('Created');
    expect(html).toContain('Not dispatched yet');
    expect(html).toContain('Not dispatched');
    expect(html).toContain(`href="/orders/${createdShipment.orderId}"`);
    expect(html).toContain(`href="/freight/${createdShipment.quotationId}"`);
    expect(html).toContain(`href="/shipments/${createdShipment.id}/tracking"`);
    expect(html).toContain('Avenida Paulista, 1000');
    expect(html).toContain('01310-100');
    expect(html).toContain('900 g');
    expect(html).toContain('230 × 160 × 40 mm');
  });

  it('shows the tracking code and dispatch time of a dispatched shipment', () => {
    const html = renderDetails(dispatchedShipment);

    expect(html).toContain('Dispatched');
    expect(html).toContain('BR123456789');
    expect(html).not.toContain('Not dispatched yet');
  });

  it('offers reporting an occurrence only to who may open one', () => {
    const link = `href="/occurrences/new?shipmentId=${createdShipment.id}"`;

    expect(renderDetails(createdShipment)).toContain(link);
    expect(renderDetails(createdShipment, undefined, false)).not.toContain(link);
  });

  it('renders the actions the page provides', () => {
    expect(renderDetails(createdShipment, <p>page action</p>)).toContain('page action');
  });

  it('says a cancelled shipment was cancelled', () => {
    expect(renderDetails({ ...createdShipment, status: 'cancelled' })).toContain(
      'This shipment was cancelled.',
    );
  });
});
