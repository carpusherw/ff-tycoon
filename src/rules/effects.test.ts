import { B } from './balance';
import { PRODUCTS, UPGRADE_IDS, UPGRADES, type ProductId, type UpgradeId } from './catalog';
import {
  capacityOf,
  deadlineDaysOf,
  effectTable,
  effectsOn,
  foldEffects,
  handlingRate,
  marginOf,
  minDurationOf,
  nextDayEffects,
  progressOf,
  requestRate,
  speedOf,
  winChanceAt,
  workloadOf,
  type ActiveEffect,
  type Effect,
  type Lever,
} from './effects';
import { newId } from './ids';
import { createGame } from './newGame';
import { winChance } from './sales';
import { DEPTS, type DeptKey, type Employee, type GameState, type Shipment, type Task } from './types';

function newGame(): GameState {
  return createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
}

function subscribe(s: GameState, productId: ProductId, startDay: number,
  over: { endDay?: number | null; replaces?: ProductId | null } = {}): void {
  s.subscriptions.push({ productId, startDay, endDay: over.endDay ?? null, replaces: over.replaces ?? null });
}

function own(s: GameState, upgradeId: UpgradeId, officeId: string | null, startDay: number,
  over: { level?: number; endDay?: number | null } = {}): void {
  s.upgrades.push({ upgradeId, officeId, level: over.level ?? 1, startDay, endDay: over.endDay ?? null });
}

function hire(s: GameState, dept: DeptKey, officeId = 'o1'): Employee {
  const e: Employee = { id: newId(s, 'e'), name: 'Test Staff', officeId, dept, isOwner: false, salary: 3000,
    hiredDay: 0, speed: 1, capacity: 3, winRate: 0.4 };
  s.employees.push(e);
  return e;
}

/** A second office in Singapore, added by hand so the main random stream isn't touched. */
function secondOffice(s: GameState): string {
  s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 2000 });
  return 'o2';
}

function task(over: Partial<Task> = {}): Task {
  return { id: 't1', kind: 'booking', officeId: 'o1', dept: 'ops', shipmentId: 'sh1', workload: 2, progress: 0,
    minDuration: 4, createdDay: 0, deadline: 10, assigneeId: null, late: false, what: null, ...over };
}

function shipment(origin: Shipment['origin'], destination: Shipment['destination']): Shipment {
  return { id: 'sh1', kind: 'sale', customerId: 'c1', sellingOfficeId: 'o1', direction: 'export', fromPortId: 'TPE',
    toPortId: 'SIN', origin, destination, status: 'origin', margin: 1000, agentShare: 0, localCharges: 300,
    chargesPaid: false, departDay: null, arriveDay: null, agentReadyDay: null, arrived: false, paid: false,
    arrivalDone: false, voyage: null, readyDay: null };
}

/** The speed multiplier staff of `dept` at `officeId` get on `day`. */
function speedMul(s: GameState, day: number, dept: DeptKey, officeId = 'o1'): number {
  return foldEffects(s, day).mod('speed', { officeId, dept }).mul;
}

const sources = (effects: readonly ActiveEffect[]) => effects.map((e) => e.source.kind);

describe('the effects fold', () => {
  it('owning nothing folds to no effects', () => {
    const s = newGame();
    expect(foldEffects(s, 1).effects).toEqual([]);
    expect(nextDayEffects(s).effects).toEqual([]);
    const owner = s.employees[0];
    const fx = foldEffects(s, 1);
    expect(speedOf(fx, owner)).toBe(owner.speed);
    expect(capacityOf(fx, owner)).toBe(owner.capacity);
    expect(fx.mod('workload', { officeId: 'o1', dept: 'ops', kind: 'booking' })).toEqual({ add: 0, mul: 1 });
    expect(progressOf(fx, task())).toBe(1);
  });

  it('effects on one lever add, then multiply, whatever their order', () => {
    const effects: Effect[] = [
      { lever: 'capacity', op: 'add', amount: 2 },
      { lever: 'capacity', op: 'mul', amount: 1.5 },
      { lever: 'capacity', op: 'add', amount: 1 },
      { lever: 'capacity', op: 'mul', amount: 2 },
    ];
    const active = (list: Effect[]): ActiveEffect[] =>
      list.map((e) => ({ ...e, source: { kind: 'outage' }, officeId: null, depts: DEPTS, untilDay: null }));
    const s = newGame();
    const e = hire(s, 'ops');
    const forward = effectTable(1, active(effects));
    const backward = effectTable(1, active([...effects].reverse()));
    expect(forward.mod('capacity', { officeId: 'o1', dept: 'ops' })).toEqual({ add: 3, mul: 3 });
    expect(backward.mod('capacity', { officeId: 'o1', dept: 'ops' })).toEqual({ add: 3, mul: 3 });
    // (3 + 3) × 3.
    expect(capacityOf(forward, e)).toBe(18);
    expect(capacityOf(backward, e)).toBe(18);
  });

  it("a workload add is work, not a share: (base + add) × mul on the task's own workload", () => {
    const effects: ActiveEffect[] = [
      { lever: 'workload', op: 'mul', amount: 2, source: { kind: 'outage' }, officeId: null, depts: DEPTS, untilDay: null },
      { lever: 'workload', op: 'add', amount: 0.5, source: { kind: 'outage' }, officeId: null, depts: DEPTS,
        untilDay: null },
    ];
    const fx = effectTable(1, effects);
    const sh = shipment({ kind: 'office', officeId: 'o1' }, { kind: 'agent', agentId: 'a1' });
    // (1.5 + 0.5) × 2, where a share reading would give 1.5 × 1.5 × 2 = 4.5.
    expect(workloadOf(fx, task({ workload: 1.5 }), sh)).toBe(4);
    expect(workloadOf(fx, task({ workload: 2.5 }), sh)).toBe(6);
  });

  it('Kludgeport 2003: Ops gets its capacity add and is 5% slower', () => {
    const s = newGame();
    expect(PRODUCTS.legacyFms.name).toBe('Kludgeport 2003');
    subscribe(s, 'legacyFms', 0);
    const ops = hire(s, 'ops');
    const accounting = hire(s, 'accounting');
    // Day 30 is after the cut-over.
    const fx = foldEffects(s, 30);
    expect(capacityOf(fx, ops)).toBe(ops.capacity + B.software.products.legacyFms.capacityAdd);
    expect(speedOf(fx, ops)).toBeCloseTo(0.95, 10);
    expect(capacityOf(fx, accounting)).toBe(accounting.capacity);
    expect(speedOf(fx, accounting)).toBe(1);
    // The breakdown the screen shows lists the product behind the change.
    expect(effectsOn(fx, 'speed', { officeId: 'o1', dept: 'ops' })).toEqual([
      { lever: 'speed', op: 'mul', amount: 0.95, depts: ['ops'], source: { kind: 'software', productId: 'legacyFms' },
        officeId: null, untilDay: null },
    ]);
    expect(effectsOn(fx, 'speed', { officeId: 'o1', dept: 'accounting' })).toEqual([]);
  });

  it('GoFreight FMS: Ops and Accounting get its capacity add', () => {
    const s = newGame();
    subscribe(s, 'gofreightFms', 0);
    const fx = foldEffects(s, 30);
    const add = B.software.products.gofreightFms.capacityAdd;
    const [ops, accounting, sales] = [hire(s, 'ops'), hire(s, 'accounting'), hire(s, 'sales')];
    expect(capacityOf(fx, ops)).toBe(ops.capacity + add);
    expect(capacityOf(fx, accounting)).toBe(accounting.capacity + add);
    expect(capacityOf(fx, sales)).toBe(sales.capacity);
  });

  it('GoFreight FMS: Ops tasks need less work; quotes and Accounting tasks are unchanged', () => {
    const s = newGame();
    subscribe(s, 'gofreightFms', 0);
    const fx = foldEffects(s, 30);
    const mul = B.software.products.gofreightFms.opsWorkloadMul;
    const sh = shipment({ kind: 'office', officeId: 'o1' }, { kind: 'agent', agentId: 'a1' });
    for (const kind of ['booking', 'arrival', 'incident'] as const) {
      expect(workloadOf(fx, task({ kind, dept: 'ops', workload: 2 }), sh)).toBeCloseTo(2 * mul, 10);
    }
    expect(workloadOf(fx, task({ kind: 'quote', dept: 'sales', workload: 2 }), sh)).toBe(2);
    expect(workloadOf(fx, task({ kind: 'invoice', dept: 'accounting', workload: 2 }), sh)).toBe(2);
    expect(workloadOf(fx, task({ kind: 'charges', dept: 'accounting', workload: 2 }), sh)).toBe(2);
    expect(effectsOn(fx, 'workload', { officeId: 'o1', dept: 'ops', kind: 'booking' })).toEqual([
      { lever: 'workload', op: 'mul', amount: mul, depts: ['ops'],
        source: { kind: 'software', productId: 'gofreightFms' }, officeId: null, untilDay: null },
    ]);
  });

  it('Kludgeport 2003 changes no workload', () => {
    const s = newGame();
    subscribe(s, 'legacyFms', 0);
    const fx = foldEffects(s, 30);
    const sh = shipment({ kind: 'office', officeId: 'o1' }, { kind: 'agent', agentId: 'a1' });
    for (const [kind, dept] of [['quote', 'sales'], ['booking', 'ops'], ['arrival', 'ops'], ['incident', 'ops'],
      ['invoice', 'accounting'], ['charges', 'accounting']] as const) {
      expect(workloadOf(fx, task({ kind, dept, workload: 2 }), sh)).toBe(2);
    }
  });

  it("GoFreight FMS cuts Ops work from its first day, while its cut-over still slows Ops", () => {
    const s = newGame();
    subscribe(s, 'legacyFms', 10, { endDay: 100 });
    subscribe(s, 'gofreightFms', 100, { replaces: 'legacyFms' });
    const mul = B.software.products.gofreightFms.opsWorkloadMul;
    const sh = shipment({ kind: 'office', officeId: 'o1' }, { kind: 'agent', agentId: 'a1' });
    const booking = task({ kind: 'booking', dept: 'ops', workload: 2 });
    // Day 100 is Kludgeport's last; GoFreight FMS acts from day 101, in its cut-over.
    expect(workloadOf(foldEffects(s, 100), booking, sh)).toBe(2);
    expect(speedMul(s, 101, 'ops')).toBeCloseTo(B.software.cutover.speedMul, 10);
    expect(workloadOf(foldEffects(s, 101), booking, sh)).toBeCloseTo(2 * mul, 10);
  });

  it('GoFreight AI acts on what its parents cover', () => {
    const ai = B.software.products.gofreightAi;
    const rms = B.software.products.gofreightRms.speedMul;
    // Each is an effect, so a department it misses reads differently from one it covers.
    expect([ai.speedMul > 1, ai.minDurationMul < 1, rms > 1]).toEqual([true, true, true]);
    const cases: { parents: ProductId[]; covered: DeptKey[] }[] = [
      { parents: ['gofreightFms'], covered: ['ops', 'accounting'] },
      { parents: ['gofreightRms'], covered: ['sales'] },
      { parents: ['gofreightFms', 'gofreightRms'], covered: ['sales', 'ops', 'accounting'] },
    ];
    for (const { parents, covered } of cases) {
      const s = newGame();
      for (const p of parents) subscribe(s, p, 0);
      subscribe(s, 'gofreightAi', 0);
      const fx = foldEffects(s, 30);
      for (const dept of DEPTS) {
        const parentSpeed = dept === 'sales' && parents.includes('gofreightRms') ? rms : 1;
        const aiSpeed = covered.includes(dept) ? ai.speedMul : 1;
        expect(fx.mod('speed', { officeId: 'o1', dept }).mul).toBeCloseTo(parentSpeed * aiSpeed, 10);
        const t = task({ dept, kind: dept === 'sales' ? 'quote' : dept === 'ops' ? 'booking' : 'invoice',
          minDuration: 4 });
        expect(minDurationOf(fx, t)).toBe(covered.includes(dept) ? 4 * ai.minDurationMul : 4);
      }
    }
  });

  it('the combo needs both GoFreight FMS and RMS and lowers only invoice workload', () => {
    const s = newGame();
    subscribe(s, 'gofreightFms', 0);
    const sh = shipment({ kind: 'office', officeId: 'o1' }, { kind: 'agent', agentId: 'a1' });
    const invoice = task({ kind: 'invoice', dept: 'accounting', workload: 1 });
    const booking = task({ kind: 'booking', dept: 'ops', workload: 2 });
    expect(sources(foldEffects(s, 30).effects)).not.toContain('combo');
    expect(workloadOf(foldEffects(s, 30), invoice, sh)).toBe(1);

    subscribe(s, 'gofreightRms', 0, { endDay: 60 });
    const both = foldEffects(s, 30);
    expect(sources(both.effects)).toContain('combo');
    expect(workloadOf(both, invoice, sh)).toBeCloseTo(B.software.combo.invoiceWorkloadMul, 10);
    // A booking keeps GoFreight FMS's own Ops cut only.
    expect(workloadOf(both, booking, sh)).toBe(2 * B.software.products.gofreightFms.opsWorkloadMul);
    expect(marginOf(both, 'o1', 1000)).toBeCloseTo(1000 * B.software.combo.marginMul, 10);
    expect(B.software.combo).toEqual({ marginMul: 1.05, invoiceWorkloadMul: 0.85 });

    // RMS ends on day 60, and the combo with it.
    expect(sources(foldEffects(s, 60).effects)).toContain('combo');
    expect(sources(foldEffects(s, 61).effects)).not.toContain('combo');
    expect(workloadOf(foldEffects(s, 61), invoice, sh)).toBe(1);
  });

  it('cut-over lasts 21 played days after a switch and 14 after a first purchase', () => {
    const s = newGame();
    subscribe(s, 'legacyFms', 10, { endDay: 100 });
    subscribe(s, 'gofreightFms', 100, { replaces: 'legacyFms' });
    const cutover = B.software.cutover.speedMul;
    const legacy = B.software.products.legacyFms.speedMul;
    expect(B.software.cutover).toEqual({ speedMul: 0.8, switchDays: 21, firstDays: 14 });
    expect(legacy).toBe(0.95);

    // A first FMS: days 11 to 24, on Kludgeport's department only.
    expect(speedMul(s, 11, 'ops')).toBeCloseTo(legacy * cutover, 10);
    expect(speedMul(s, 24, 'ops')).toBeCloseTo(legacy * cutover, 10);
    expect(speedMul(s, 24, 'accounting')).toBe(1);
    expect(speedMul(s, 25, 'ops')).toBeCloseTo(legacy, 10);

    // The switch: days 101 to 121, on GoFreight FMS's departments.
    expect(speedMul(s, 101, 'ops')).toBeCloseTo(cutover, 10);
    expect(speedMul(s, 121, 'accounting')).toBeCloseTo(cutover, 10);
    expect(speedMul(s, 121, 'sales')).toBe(1);
    expect(speedMul(s, 122, 'ops')).toBe(1);
    const fx = foldEffects(s, 101).effects.find((e) => e.source.kind === 'cutover');
    expect(fx).toMatchObject({ source: { kind: 'cutover', productId: 'gofreightFms' }, untilDay: 121 });
  });

  it("a subscription acts from the day after it's bought to its end day", () => {
    const s = newGame();
    subscribe(s, 'gofreightFms', 10, { endDay: 50 });
    const ops = hire(s, 'ops');
    const add = B.software.products.gofreightFms.capacityAdd;
    expect(capacityOf(foldEffects(s, 10), ops)).toBe(ops.capacity);
    expect(capacityOf(foldEffects(s, 11), ops)).toBe(ops.capacity + add);
    expect(capacityOf(foldEffects(s, 50), ops)).toBe(ops.capacity + add);
    expect(capacityOf(foldEffects(s, 51), ops)).toBe(ops.capacity);
    expect(foldEffects(s, 30).effects.find((e) => e.source.kind === 'software')).toMatchObject({
      source: { kind: 'software', productId: 'gofreightFms' }, officeId: null, untilDay: 50 });
  });

  it('a track counts its highest level only; a timed item stops after its days; a policy stops the day after it\'s switched off', () => {
    const levels = B.upgrades.officeEquipment.speedMul;
    expect(levels).toEqual([1.03, 1.06, 1.1]);
    expect([B.upgrades.tradeShow.days, B.upgrades.tradeShow.requestMul, B.upgrades.overtime.speedMul])
      .toEqual([90, 1.3, 1.1]);
    const track = newGame();
    own(track, 'officeEquipment', 'o1', 5, { level: 1 });
    own(track, 'officeEquipment', 'o1', 8, { level: 2 });
    expect(speedMul(track, 7, 'ops')).toBeCloseTo(levels[0], 10);
    expect(speedMul(track, 9, 'ops')).toBeCloseTo(levels[1], 10);
    expect(foldEffects(track, 9).effects.map((e) => e.source)).toEqual([
      { kind: 'upgrade', upgradeId: 'officeEquipment', level: 2 },
    ]);

    const timed = newGame();
    own(timed, 'tradeShow', 'o1', 10);
    const booth = (day: number) => foldEffects(timed, day).mod('newRequests', { officeId: 'o1', dept: 'sales' }).mul;
    expect(booth(10)).toBe(1);
    expect(booth(11)).toBeCloseTo(B.upgrades.tradeShow.requestMul, 10);
    expect(booth(100)).toBeCloseTo(B.upgrades.tradeShow.requestMul, 10);
    expect(booth(101)).toBe(1);
    expect(foldEffects(timed, 50).effects[0].untilDay).toBe(100);

    const policy = newGame();
    own(policy, 'overtime', null, 10, { endDay: 40 });
    expect(speedMul(policy, 40, 'sales')).toBeCloseTo(B.upgrades.overtime.speedMul, 10);
    expect(speedMul(policy, 41, 'sales')).toBe(1);
  });

  it('office upgrades act only in their office; header upgrades only in that department; the standing desk only on the owner', () => {
    const s = newGame();
    secondOffice(s);
    own(s, 'espresso', 'o1', 0);
    own(s, 'printer', 'o2', 0);
    own(s, 'standingDesk', null, 0);
    const espresso = B.upgrades.espresso.speedMul;
    expect([espresso, B.upgrades.printer.speedMul, B.upgrades.standingDesk.speedMul]).toEqual([1.03, 1.08, 1.1]);
    expect(speedMul(s, 1, 'ops', 'o1')).toBeCloseTo(espresso, 10);
    expect(speedMul(s, 1, 'ops', 'o2')).toBe(1);
    expect(speedMul(s, 1, 'accounting', 'o2')).toBeCloseTo(B.upgrades.printer.speedMul, 10);
    expect(speedMul(s, 1, 'accounting', 'o1')).toBeCloseTo(espresso, 10);

    const owner = s.employees.find((e) => e.isOwner)!;
    owner.officeId = 'o2';
    const colleague = hire(s, owner.dept, 'o2');
    const fx = foldEffects(s, 1);
    expect(speedOf(fx, owner)).toBeCloseTo(owner.speed * B.upgrades.standingDesk.speedMul, 10);
    expect(speedOf(fx, colleague)).toBe(colleague.speed);
  });

  it("video calls lighten only tasks whose shipment has both ends at the player's offices", () => {
    const s = newGame();
    secondOffice(s);
    own(s, 'videoCalls', null, 0);
    const fx = foldEffects(s, 1);
    const t = task({ workload: 2.2 });
    const between = shipment({ kind: 'office', officeId: 'o1' }, { kind: 'office', officeId: 'o2' });
    const toAgent = shipment({ kind: 'office', officeId: 'o1' }, { kind: 'agent', agentId: 'a1' });
    expect(B.upgrades.videoCalls.workloadDiv).toBe(1.1);
    expect(workloadOf(fx, t, between)).toBeCloseTo(2, 10);
    expect(workloadOf(fx, t, toAgent)).toBe(2.2);
  });

  it('requests, handling and win chance follow (base + add) × mul too', () => {
    const levers: Lever[] = ['newRequests', 'repeatRequests', 'handlingRate', 'winChance'];
    const fx = effectTable(1, levers.flatMap((lever): ActiveEffect[] => [
      { lever, op: 'mul', amount: 1.5, source: { kind: 'outage' }, officeId: null, depts: DEPTS, untilDay: null },
      { lever, op: 'add', amount: 0.1, source: { kind: 'outage' }, officeId: null, depts: DEPTS, untilDay: null },
    ]));
    // (0.5 + 0.1) × 1.5, (0.04 + 0.1) × 1.5, (0.08 + 0.1) × 1.5.
    expect(requestRate(fx, 'o1', 'newRequests', 0.5)).toBeCloseTo(0.9, 10);
    expect(requestRate(fx, 'o1', 'repeatRequests', 0.04)).toBeCloseTo(0.21, 10);
    expect(handlingRate(fx, 0.08)).toBeCloseTo(0.27, 10);
    // A win rate of 0.5 is 0.3 at the rough rate: (0.3 + 0.1) × 1.5; and the clamp still holds after both.
    const s = newGame();
    const seller = { ...s.employees[0], winRate: 0.5 };
    expect(winChance(seller, fx, 'o1')).toBeCloseTo(0.6, 10);
    expect(winChance({ ...seller, winRate: 1 }, fx, 'o1')).toBe(0.95);
  });

  it("the four Sales upgrades act only on that office's Sales, through the readers", () => {
    const s = newGame();
    secondOffice(s);
    for (const id of ['quoteTemplates', 'headsets', 'sharedInbox', 'salesTraining'] as const) own(s, id, 'o1', 0);
    const fx = foldEffects(s, 1);
    expect(fx.effects.map((e) => [e.source, e.officeId, e.depts])).toEqual([
      [{ kind: 'upgrade', upgradeId: 'quoteTemplates', level: 1 }, 'o1', ['sales']],
      [{ kind: 'upgrade', upgradeId: 'headsets', level: 1 }, 'o1', ['sales']],
      [{ kind: 'upgrade', upgradeId: 'sharedInbox', level: 1 }, 'o1', ['sales']],
      [{ kind: 'upgrade', upgradeId: 'salesTraining', level: 1 }, 'o1', ['sales']],
    ]);

    // Quote templates: each quote needs 20% less work; other tasks and the other office keep theirs.
    expect(B.upgrades.quoteTemplates.quoteWorkloadMul).toBe(0.8);
    expect(workloadOf(fx, task({ kind: 'quote', dept: 'sales', workload: 2 }), undefined)).toBeCloseTo(1.6, 10);
    expect(workloadOf(fx, task({ kind: 'booking', workload: 2 }), undefined)).toBe(2);
    expect(workloadOf(fx, task({ kind: 'quote', dept: 'sales', workload: 2, officeId: 'o2' }), undefined)).toBe(2);

    // Headsets: Sales 8% faster in o1 only.
    expect(B.upgrades.headsets.speedMul).toBe(1.08);
    expect(speedOf(fx, hire(s, 'sales', 'o1'))).toBeCloseTo(1.08, 10);
    expect(speedOf(fx, hire(s, 'ops', 'o1'))).toBe(1);
    expect(speedOf(fx, hire(s, 'sales', 'o2'))).toBe(1);

    // Shared sales inbox: a new quote gets one more day; a booking doesn't.
    expect(B.upgrades.sharedInbox.quoteDeadlineAdd).toBe(1);
    expect(deadlineDaysOf(fx, 'o1', 'quote')).toBe(B.tasks.quote.deadlineDays + 1);
    expect(deadlineDaysOf(fx, 'o1', 'booking')).toBe(B.tasks.booking.deadlineDays);
    expect(deadlineDaysOf(fx, 'o2', 'quote')).toBe(B.tasks.quote.deadlineDays);

    // Sales training: +3 points on the rough-rate win chance, inside the clamp.
    expect(B.upgrades.salesTraining.winBonus).toBe(0.03);
    expect(winChanceAt(fx, 'o1', 0.3)).toBeCloseTo(0.33, 10);
    expect(winChanceAt(fx, 'o2', 0.3)).toBe(0.3);
    const seller = { ...hire(s, 'sales', 'o1'), winRate: 0.5 };
    expect(winChance(seller, fx, 'o1')).toBeCloseTo(0.5 * B.roughRateFactor + 0.03, 10);
    expect(winChance(seller, fx, 'o2')).toBeCloseTo(0.5 * B.roughRateFactor, 10);
    // The clamp still holds with the bonus: a rough rate already at the top stays there.
    const top = B.winClamp[1];
    expect(winChance({ ...seller, winRate: top / B.roughRateFactor }, fx, 'o1')).toBe(top);
    expect(winChance({ ...seller, winRate: 0 }, fx, 'o1')).toBe(B.winClamp[0]);
    expect(winChance({ ...seller, winRate: 0 }, fx, 'o2')).toBe(B.winClamp[0]);
  });

  it('an outage stops Ops speed company-wide for that day only', () => {
    const s = newGame();
    secondOffice(s);
    expect(B.software.outage.speedMul).toBe(0);
    const down = foldEffects(s, 1, { outage: true });
    expect(down.effects.map((e) => e.source)).toEqual([{ kind: 'outage' }]);
    expect(speedOf(down, hire(s, 'ops', 'o2'))).toBe(0);
    expect(speedOf(down, hire(s, 'sales', 'o1'))).toBe(1);
    expect(foldEffects(s, 1).effects).toEqual([]);
  });

  it('no upgrade raises capacity or shortens a minimum duration', () => {
    expect(Object.keys(UPGRADES).sort()).toEqual([...UPGRADE_IDS].sort());
    for (const id of UPGRADE_IDS) {
      const u = UPGRADES[id];
      expect(u.id).toBe(id);
      expect(u.effects).toHaveLength(u.levels);
      for (const effect of u.effects.flat()) {
        if (effect.lever === 'capacity') {
          expect(effect.op === 'add' ? effect.amount <= 0 : effect.amount <= 1).toBe(true);
        }
        if (effect.lever === 'minDuration') {
          expect(effect.op === 'add' ? effect.amount >= 0 : effect.amount >= 1).toBe(true);
        }
      }
    }
  });

  it('nextDayEffects shows a purchase made today', () => {
    const s = newGame();
    s.day = 20;
    own(s, 'espresso', 'o1', 20);
    subscribe(s, 'legacyFms', 20);
    expect(foldEffects(s, 20).effects).toEqual([]);
    expect(sources(nextDayEffects(s).effects).sort()).toEqual(['cutover', 'software', 'software', 'upgrade']);
    expect(nextDayEffects(s).day).toBe(21);
  });
});
