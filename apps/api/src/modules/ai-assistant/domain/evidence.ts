/** A pointer to a record a tool read, so an answer can be checked. By ID, never by content. */
export interface EvidenceRef {
  module: 'orders' | 'carriers' | 'freight' | 'shipments' | 'tracking' | 'occurrences';
  /** `shipment`, `tracking_event`, `quotation`… */
  type: string;
  id: string;
  /** When the tool read it (ISO 8601, UTC). */
  observedAt: string;
  /** Short human text, for example `Shipment BR123…`. */
  label?: string;
}
