import { B } from './balance';
import { createGame } from './newGame';
import { overheadAdd } from './overhead';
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
  it('the base margin of a request with 10 transit days and no jitter is $1,000', () => {
    expect(B.margin.base + B.margin.perTransitDay * 10).toBe(1000);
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

  it("an Ops candidate's capacity is always from 4 to 10, and the owner's is 6", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    const capacities = new Set(Array.from({ length: 500 }, () => rollCandidate(s, 'o1', 'ops').capacity));
    expect([...capacities].sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8, 9, 10]);
    expect(s.employees.find((e) => e.isOwner)?.capacity).toBe(6);
  });
});
