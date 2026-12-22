import { B } from './balance';
import { advanceShipments, onTaskCompleted, shipmentsById } from './chain';
import { handleMissedDeadlines } from './deadlines';
import { generateRequests, prospectRate, prospectsToday } from './demand';
import { foldEffects, requestRate, type EffectTable } from './effects';
import { newId } from './ids';
import { addAgent, farEndFor, lanesFor, openOffice } from './network';
import { createGame } from './newGame';
import type { GameState } from './types';
import type { Closure } from './voyage';
import { PORTS, transitDays, type PortId } from './world';
import { noGrowth } from './testStaff';

/** Today's effects, as the daily loop folds them. */
const fx = (s: GameState): EffectTable => foldEffects(s, s.day);

/** A Taipei game with no agents, so tests choose every region's coverage themselves. */
function bareGame(seed = 1): GameState {
  const s = createGame({ seed, homePortId: 'TPE', mode: 'normal' });
  s.agents = [];
  s.cash = 1_000_000;
  return s;
}

/** Hires one Ops employee at an office, so it works shipments for the rest of the network. */
function staff(s: GameState, officeId: string): void {
  s.employees.push({ id: newId(s, 'e'), name: 'Test Hire', officeId, dept: 'ops', isOwner: false, salary: 3000,
    hiredDay: s.day, speed: 1, capacity: 3, winRate: 0.4, ...noGrowth(3000) });
}

/** Every port outside Taiwan, one per region, so each agent there adds one lane. */
const FOREIGN_PORTS = (Object.keys(PORTS) as PortId[]).filter((p) => PORTS[p].regionId !== 'TW');

/** The shipment's far end: the destination of an export, the origin of an import. */
const farEnd = (sh: GameState['shipments'][number]) => (sh.direction === 'export' ? sh.destination : sh.origin);

describe('generateRequests', () => {
  it('an office with no lanes gets no requests', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.agents = [];
    expect(lanesFor(s, 'o1')).toEqual([]);
    s.customers.push({ id: 'c99', name: 'Test Co', officeId: 'o1', status: 'active' });
    for (let day = 1; day <= 100; day++) {
      s.day = day;
      generateRequests(s, fx(s), []);
    }
    expect(s.shipments).toEqual([]);
    expect(s.tasks).toEqual([]);
    expect(s.customers.map((c) => c.id)).toEqual(['c99']);
  });

  it('requests only use covered ports', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    const home = s.offices[0];
    const agentPorts = new Set(s.agents.map((a) => a.portId));
    for (let day = 1; day <= 200; day++) {
      s.day = day;
      generateRequests(s, fx(s), []);
      // Turn prospects into regulars so repeat requests are exercised too.
      if (day === 100) for (const c of s.customers) c.status = 'active';
    }

    expect(s.shipments.length).toBeGreaterThan(0);
    expect(new Set(s.shipments.map((sh) => sh.direction))).toEqual(new Set(['export', 'import']));
    for (const sh of s.shipments) {
      const exporting = sh.direction === 'export';
      const homeEnd = exporting ? sh.fromPortId : sh.toPortId;
      const partnerEnd = exporting ? sh.toPortId : sh.fromPortId;
      const officeEnd = exporting ? sh.origin : sh.destination;
      const agentEnd = exporting ? sh.destination : sh.origin;
      expect(homeEnd).toBe(home.portId);
      expect(agentPorts).toContain(partnerEnd);
      expect(officeEnd).toEqual({ kind: 'office', officeId: home.id });
      expect(agentEnd.kind).toBe('agent');
      const agent = s.agents.find((a) => agentEnd.kind === 'agent' && a.id === agentEnd.agentId);
      expect(agent?.portId).toBe(partnerEnd);
      expect(sh.status).toBe('quoting');
      expect(sh.agentShare).toBe(Math.round(sh.margin * B.agents.profitShare));
      expect(sh.localCharges).toBe(0);
      expect(s.tasks.filter((t) => t.shipmentId === sh.id && t.kind === 'quote').length).toBe(1);
    }
  });

  it('each office sells for itself', () => {
    const s = bareGame();
    addAgent(s, 'LAX');
    addAgent(s, 'RTM');
    expect(openOffice(s, 'SIN')).toEqual({ ok: true });
    const sin = s.offices[1];
    for (let day = 1; day <= 200; day++) {
      s.day = day;
      generateRequests(s, fx(s), []);
      if (day === 100) for (const c of s.customers) c.status = 'active';
    }

    const officeOf = new Map(s.customers.map((c) => [c.id, c.officeId]));
    expect(new Set(s.customers.map((c) => c.officeId))).toEqual(new Set(['o1', sin.id]));
    for (const sh of s.shipments) {
      const office = s.offices.find((o) => o.id === sh.sellingOfficeId)!;
      expect(sh.kind).toBe('sale');
      expect(officeOf.get(sh.customerId!)).toBe(office.id);
      expect(sh.direction === 'export' ? sh.fromPortId : sh.toPortId).toBe(office.portId);
      const quote = s.tasks.find((t) => t.shipmentId === sh.id && t.kind === 'quote')!;
      expect(quote.officeId).toBe(office.id);
    }
  });

  it('prospect rate grows with lanes, not linearly', () => {
    // 22 is the most lanes this world has (23 regions, one of them home).
    expect(FOREIGN_PORTS).toHaveLength(22);
    for (const lanes of [1, 2, 8, 22]) {
      const s = bareGame(1000 + lanes);
      for (const portId of FOREIGN_PORTS.slice(0, lanes)) addAgent(s, portId);
      expect(lanesFor(s, 'o1')).toHaveLength(lanes);
      const days = 20000;
      let prospects = 0;
      for (let day = 1; day <= days; day++) {
        s.day = day;
        generateRequests(s, fx(s), []);
        prospects += s.customers.length;
        s.customers = [];
        s.shipments = [];
        s.tasks = [];
      }
      const expected = B.demand.newProspectPerDay * Math.sqrt(lanes / 2);
      expect(prospectRate(lanes)).toBeCloseTo(expected, 10);
      expect(Math.abs(prospects / days - expected) / expected).toBeLessThan(0.1);
    }
  });

  it('a rate above one a day still averages out: 22 lanes', () => {
    const rate = prospectRate(22);
    const expected = B.demand.newProspectPerDay * Math.sqrt(22 / 2);
    expect(rate).toBeCloseTo(expected, 10);
    expect(rate).toBeGreaterThan(1);
    const rng = { rngState: 2022 };
    const days = 20000;
    const counts = Array.from({ length: days }, () => prospectsToday(rng, rate));
    expect(new Set(counts)).toEqual(new Set([Math.floor(rate), Math.floor(rate) + 1]));
    const mean = counts.reduce((a, b) => a + b, 0) / days;
    expect(Math.abs(mean - expected) / expected).toBeLessThan(0.1);
  });

  it("a trade-show booth raises an office's request rate by 30%", () => {
    const s = bareGame(77);
    addAgent(s, 'LAX');
    addAgent(s, 'RTM');
    expect(openOffice(s, 'SIN')).toEqual({ ok: true });
    s.upgrades.push({ upgradeId: 'tradeShow', officeId: 'o1', level: 1, startDay: 0, endDay: null });
    const fx = foldEffects(s, 1);
    const boost = B.upgrades.tradeShow.requestMul;
    expect(boost).toBe(1.3);
    expect(requestRate(fx, 'o1', 'newRequests', 0.5)).toBeCloseTo(0.65, 10);
    expect(requestRate(fx, 'o1', 'repeatRequests', 0.04)).toBeCloseTo(0.052, 10);
    expect(requestRate(fx, s.offices[1].id, 'newRequests', 0.5)).toBe(0.5);

    // Each office keeps one regular, to count repeat requests too.
    const regulars = s.offices.map((o) => ({ id: `r-${o.id}`, name: 'Regular Co', officeId: o.id,
      status: 'active' as const }));
    const prospects = new Map<string, number>();
    const repeats = new Map<string, number>();
    const days = 20000;
    for (let day = 1; day <= days; day++) {
      s.day = day;
      s.customers = [...regulars];
      generateRequests(s, fx, []);
      for (const c of s.customers) {
        if (c.status === 'prospect') prospects.set(c.officeId, (prospects.get(c.officeId) ?? 0) + 1);
      }
      for (const sh of s.shipments) {
        if (sh.customerId?.startsWith('r-')) repeats.set(sh.sellingOfficeId!, (repeats.get(sh.sellingOfficeId!) ?? 0) + 1);
      }
      s.shipments = [];
      s.tasks = [];
    }
    for (const office of s.offices) {
      const mul = office.id === 'o1' ? boost : 1;
      const newRate = prospectRate(lanesFor(s, office.id).length) * mul;
      const repeatRate = B.demand.repeatPerCustomerPerDay * mul;
      expect(Math.abs(prospects.get(office.id)! / days - newRate) / newRate).toBeLessThan(0.1);
      expect(Math.abs(repeats.get(office.id)! / days - repeatRate) / repeatRate).toBeLessThan(0.1);
    }
  });

  it('a request keeps its base margin under discount pricing and the GoFreight combo, and draws the same numbers', () => {
    const full = bareGame(5);
    addAgent(full, 'LAX');
    addAgent(full, 'RTM');
    const discounted = structuredClone(full);
    discounted.upgrades.push({ upgradeId: 'discountPricing', officeId: null, level: 1, startDay: 0, endDay: null });
    discounted.subscriptions.push(
      { productId: 'gofreightFms', startDay: 0, endDay: null, replaces: null },
      { productId: 'gofreightRms', startDay: 0, endDay: null, replaces: null },
    );
    // Margin effects act on the day's table, but a request doesn't read them: the quote does (chain.test.ts).
    expect(foldEffects(discounted, 1).mod('margin', { officeId: 'o1', dept: 'sales' }).mul)
      .toBeCloseTo(B.upgrades.discountPricing.marginMul * B.software.combo.marginMul, 10);
    for (let day = 1; day <= 200; day++) {
      for (const s of [full, discounted]) {
        s.day = day;
        generateRequests(s, foldEffects(s, day), []);
      }
    }
    expect(discounted.rngState).toBe(full.rngState);
    expect(full.shipments.length).toBeGreaterThan(20);
    expect(discounted.shipments).toEqual(full.shipments);
  });

  it('a far end with an own office uses it', () => {
    const s = bareGame();
    const agent = addAgent(s, 'LAX');
    expect(openOffice(s, 'LAX')).toEqual({ ok: true });
    const lax = s.offices[1];
    staff(s, lax.id);
    expect(s.agents).toEqual([agent]);
    for (let day = 1; day <= 200; day++) {
      s.day = day;
      generateRequests(s, fx(s), []);
    }

    expect(new Set(s.shipments.map((sh) => sh.sellingOfficeId))).toEqual(new Set(['o1', lax.id]));
    for (const sh of s.shipments) {
      const far = sh.sellingOfficeId === 'o1' ? lax : s.offices[0];
      expect(farEnd(sh)).toEqual({ kind: 'office', officeId: far.id });
      expect(sh.direction === 'export' ? sh.toPortId : sh.fromPortId).toBe(far.portId);
      expect(sh.agentShare).toBe(0);
      expect(sh.localCharges).toBeGreaterThanOrEqual(B.localCharges[0]);
      expect(sh.localCharges).toBeLessThanOrEqual(B.localCharges[1]);
      expect(Number.isInteger(sh.localCharges)).toBe(true);
    }
  });

  it('an office with no staff is no far end: its agent is, and nobody pays late fees there', () => {
    const s = bareGame();
    const owner = s.employees.find((e) => e.isOwner)!;
    owner.winRate = 2;
    const agent = addAgent(s, 'LAX');
    expect(openOffice(s, 'LAX')).toEqual({ ok: true });
    const lax = s.offices[1];
    const cash = s.cash;
    for (let day = 1; day <= 120; day++) {
      s.day = day;
      advanceShipments(s, fx(s), []);
      generateRequests(s, fx(s), []);
      // The home office finishes its own work the same day; the empty office works nothing.
      for (const task of s.tasks.filter((t) => t.officeId === 'o1')) {
        task.assigneeId = owner.id;
        s.tasks = s.tasks.filter((t) => t !== task);
        onTaskCompleted(s, fx(s), task, [], shipmentsById(s));
      }
      handleMissedDeadlines(s, fx(s));
    }

    const home = s.shipments.filter((sh) => sh.sellingOfficeId === 'o1');
    expect(home.some((sh) => sh.status === 'done')).toBe(true);
    for (const sh of home) {
      expect(farEnd(sh)).toEqual({ kind: 'agent', agentId: agent.id });
      expect(sh.localCharges).toBe(0);
    }
    expect(s.yearTotals.fees).toBe(0);
    const keys = new Set(s.log.map((e) => e.msg.key));
    expect(keys.has('log.opsLate') || keys.has('log.chargesLate') || keys.has('log.invoiceLate')).toBe(false);
    // The empty office still gets its own prospects; their quotes expire quietly.
    expect(s.shipments.some((sh) => sh.sellingOfficeId === lax.id)).toBe(true);
    expect(keys.has('log.quoteExpired')).toBe(true);
    expect(s.cash).toBe(cash + s.stats.revenue.reduce((sum, r) => sum + r.invoices + r.charges, 0));

    staff(s, lax.id);
    expect(farEndFor(s, 'US-W')).toEqual({ end: { kind: 'office', officeId: lax.id }, portId: 'LAX' });
    const before = s.shipments.length;
    for (let day = 121; day <= 160; day++) {
      s.day = day;
      generateRequests(s, fx(s), []);
    }
    const later = s.shipments.slice(before).filter((sh) => sh.sellingOfficeId === 'o1');
    expect(later.length).toBeGreaterThan(0);
    for (const sh of later) {
      expect(farEnd(sh)).toEqual({ kind: 'office', officeId: lax.id });
      expect(sh.localCharges).toBeGreaterThan(0);
    }
  });
  it('quotes on a lane that must detour are priced on the longer voyage; other lanes are not', () => {
    const conflict: Closure = { eventId: 'ev1', event: 'conflict', from: 1, until: 200, at: { gate: 'redSea' }, queue: null };
    const open = bareGame();
    addAgent(open, 'RTM');
    addAgent(open, 'LAX');
    const shut = structuredClone(open);
    for (let day = 1; day <= 60; day++) {
      open.day = day;
      shut.day = day;
      generateRequests(open, fx(open), []);
      generateRequests(shut, fx(shut), [conflict]);
    }
    expect(shut.shipments.length).toBe(open.shipments.length);
    const lanes = new Set<string>();
    shut.shipments.forEach((sh, i) => {
      const same = open.shipments[i];
      expect([sh.fromPortId, sh.toPortId]).toEqual([same.fromPortId, same.toPortId]);
      const europe = sh.fromPortId === 'RTM' || sh.toPortId === 'RTM';
      lanes.add(europe ? 'RTM' : 'LAX');
      if (europe) {
        // Round the Cape this lane is 37 days instead of 26, each day worth perTransitDay.
        expect(transitDays('TPE', 'RTM')).toBe(26);
        expect(sh.margin / same.margin).toBeCloseTo((B.margin.base + B.margin.perTransitDay * 37) /
          (B.margin.base + B.margin.perTransitDay * 26), 2);
      } else {
        expect(sh.margin).toBe(same.margin);
      }
    });
    expect([...lanes].sort()).toEqual(['LAX', 'RTM']);
  });
  it('a quote decided before a closure keeps its amount when the closure starts', () => {
    const s = bareGame();
    addAgent(s, 'RTM');
    const owner = s.employees.find((e) => e.isOwner)!;
    owner.winRate = 2;
    const toEurope = () => s.shipments.find((sh) => sh.direction === 'export' && sh.toPortId === 'RTM');
    while (!toEurope()) {
      s.day += 1;
      generateRequests(s, fx(s), []);
    }
    const sh = toEurope()!;
    const work = (kind: string, closures: Closure[]) => {
      const task = s.tasks.find((t) => t.shipmentId === sh.id && t.kind === kind)!;
      task.assigneeId = owner.id;
      s.tasks = s.tasks.filter((t) => t !== task);
      onTaskCompleted(s, fx(s), task, closures, shipmentsById(s));
    };
    // Decided today, with the Red Sea open: rngState 1 draws 0.627, under the 95% win chance.
    s.rngState = 1;
    work('quote', []);
    expect(sh.status).toBe('origin');
    const amount = sh.margin;
    const owed = amount - sh.agentShare;

    // The next day the Red Sea shuts: the booking sails round the Cape, and the invoice bills what was decided.
    const conflict: Closure = { eventId: 'ev1', event: 'conflict', from: s.day + 1, until: s.day + 200,
      at: { gate: 'redSea' }, queue: null };
    s.day += 1;
    generateRequests(s, fx(s), [conflict]);
    work('booking', [conflict]);
    expect(sh.voyage!.path).toContain('capeAgulhas');
    expect(sh.arriveDay! - sh.departDay!).toBe(37);
    const cash = s.cash;
    work('invoice', [conflict]);
    expect(sh.margin).toBe(amount);
    expect(s.cash - cash).toBe(owed);
  });
});
