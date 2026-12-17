import type { GameState, Shipment, ShipmentStatus } from './types';

/** A test helper: shipments added by hand, so the main random stream isn't touched. */

let shipmentNo = 0;

/** `n` of Acme Toys' shipments sold by `officeId` (TPE → SIN), all at `status`. None ever lands on its own. */
export function ship(s: GameState, n: number, status: ShipmentStatus = 'atSea', over: Partial<Shipment> = {}): Shipment[] {
  const out: Shipment[] = [];
  for (let i = 0; i < n; i++) {
    const sh: Shipment = { id: `w${(shipmentNo += 1)}`, kind: 'sale', customerId: 'c1', sellingOfficeId: 'o1',
      direction: 'export', fromPortId: 'TPE', toPortId: 'SIN', origin: { kind: 'office', officeId: 'o1' },
      destination: { kind: 'agent', agentId: 'a1' }, status, margin: 1000, agentShare: 0, localCharges: 0,
      chargesPaid: false, departDay: null, arriveDay: null, agentReadyDay: null, arrived: false, paid: false,
      arrivalDone: false, voyage: null, readyDay: null, ...over };
    s.shipments.push(sh);
    out.push(sh);
  }
  return out;
}
