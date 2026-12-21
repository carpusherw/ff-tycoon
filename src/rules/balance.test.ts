import { B } from './balance';
import { BALANCE_TODAY } from './balanceTargets';
import { PRODUCTS, type ProductId } from './catalog';
import { createGame } from './newGame';
import { overheadAdd } from './overhead';
import { pricePerShipment } from './software';
import { rollCandidate } from './staff';
import { ship } from './testShips';

describe('balance', () => {
  it('every task deadline leaves room for its minimum duration', () => {
    for (const k of Object.keys(B.tasks) as (keyof typeof B.tasks)[]) {
      expect(B.tasks[k].deadlineDays).toBeGreaterThanOrEqual(B.tasks[k].minDuration + 1);
    }
  });

  it('a day lasts one second at 1×', () => {
    expect(B.dayMs).toBe(1000);
  });

  it('runDays equals 10 years', () => {
    expect(B.runDays).toBe(10 * B.daysPerYear);
  });

  // The numbers here are the point, so they are written out (design §14, Balance).
  it('the base margin of a request with 10 transit days and no jitter is $900', () => {
    expect(B.margin.base + B.margin.perTransitDay * 10).toBe(900);
  });

  it('the spreadsheet overhead is first noticeable at 90 active shipments', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 5;
    ship(s, 89);
    expect(overheadAdd(s, 'o1', 6)).toBeLessThan(B.overhead.noticeable);
    ship(s, 1);
    expect(overheadAdd(s, 'o1', 6)).toBeGreaterThanOrEqual(B.overhead.noticeable);
  });

  it("an agent's shipment still earns money after GoFreight FMS's and AI's prices (agentShipment)", () => {
    const { gofreightFms, gofreightAi } = B.software.products;
    expect(Math.min(...B.handling.fee)).toBeGreaterThan(gofreightFms.price + gofreightAi.price);
  });

  it('the numbers balance round 1 settled on', () => {
    // A change here means running `npm run balance` again.
    const SW = B.software.products;
    expect(B.startCash).toBe(50000);
    expect(B.handling.fee).toEqual([160, 260]);
    expect(SW.gofreightFms).toEqual({ price: 61, capacityAdd: 6, opsWorkloadMul: 0.35 });
    expect(SW.gofreightRms).toEqual({ price: 58, speedMul: 1.15, winBonus: 0.1 });
    expect(SW.gofreightAi).toEqual({ price: 76, speedMul: 1.15, minDurationMul: 0.5 });
    expect(B.software.combo).toEqual({ marginMul: 1.05, invoiceWorkloadMul: 0.85 });
    expect(BALANCE_TODAY.earlyBankrupt).toBe(0.1);
  });

  // A rival costs less and does less than GoFreight's product in its category (design §14, Balance). Kludgeport and
  // Mothbinder cost less in every year of the run. Gravalith's price rises each year (§11, its weak spot): it costs
  // less through year 4, which holds GoFreight FMS's whole launch window, and more from the first day of year 5.
  const levers = (id: ProductId) => new Set(PRODUCTS[id].effects.map((e) => e.lever));
  /** The first day of each year of the run. */
  const yearStarts = Array.from({ length: B.runDays / B.daysPerYear }, (_, i) => i * B.daysPerYear + 1);

  it.each([
    ['legacyFms', 'gofreightFms'],
    ['rateBinderRms', 'gofreightRms'],
  ] as [ProductId, ProductId][])('%s costs less per shipment than %s in every year of the run', (rival, gofreight) => {
    for (const day of yearStarts) {
      expect(pricePerShipment(rival, day), `day ${day}`).toBeLessThan(pricePerShipment(gofreight, day));
    }
  });

  it('Gravalith costs less per shipment than GoFreight FMS through year 4, then more from year 5', () => {
    const lastCheaperDay = 4 * B.daysPerYear;
    const { gofreightFms: launch, jitterDays } = B.software.launch;
    expect(launch + jitterDays).toBeLessThanOrEqual(lastCheaperDay);
    for (let day = 1; day <= lastCheaperDay; day++) {
      expect(pricePerShipment('monolithFms', day), `day ${day}`).toBeLessThan(pricePerShipment('gofreightFms', day));
    }
    // Year 4: round(45 × 1.1^3) = 60, under GoFreight FMS's 61. Year 5: round(45 × 1.1^4) = 66, over it; the price
    // only rises after.
    for (const day of yearStarts.filter((d) => d > lastCheaperDay)) {
      expect(pricePerShipment('monolithFms', day), `day ${day}`).toBeGreaterThan(pricePerShipment('gofreightFms', day));
    }
  });

  it('a rival FMS adds fewer open tasks than GoFreight FMS and cuts no workload', () => {
    const SW = B.software.products;
    for (const rival of ['legacyFms', 'monolithFms'] as const) {
      expect(SW[rival].capacityAdd).toBeLessThan(SW.gofreightFms.capacityAdd);
      expect(levers(rival).has('workload')).toBe(false);
    }
    expect(SW.gofreightFms.opsWorkloadMul).toBeLessThan(1);
  });

  it("Mothbinder's speed gain is below GoFreight RMS's, and it gives no win chance", () => {
    const SW = B.software.products;
    expect(SW.rateBinderRms.speedMul).toBeLessThan(SW.gofreightRms.speedMul);
    expect(levers('rateBinderRms').has('winChance')).toBe(false);
  });

  it("an Ops candidate's capacity is always from 4 to 10, and the owner's is 6", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    const capacities = new Set(Array.from({ length: 500 }, () => rollCandidate(s, 'o1', 'ops').capacity));
    expect([...capacities].sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(s.employees.find((e) => e.isOwner)?.capacity).toBe(6);
  });
});
