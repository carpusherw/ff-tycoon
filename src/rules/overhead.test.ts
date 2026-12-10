import { t } from '../i18n';
import { B } from './balance';
import type { ProductId } from './catalog';
import { effectsOn, foldEffects, nextDayEffects, workloadOf } from './effects';
import { createGame } from './newGame';
import {
  activeShipments,
  lostChance,
  lostPaperwork,
  noticeOverhead,
  overheadAdd,
  overheadTag,
} from './overhead';
import { stepDay } from './step';
import type { GameState, Shipment, ShipmentStatus, Task } from './types';
import { progressTasks } from './work';

function newGame(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.customers.push({ id: 'c1', name: 'Acme Toys', officeId: 'o1', status: 'active' });
  return s;
}

/** A second office in Singapore, added by hand so the main random stream isn't touched. */
function secondOffice(s: GameState): void {
  s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 2000 });
}

let shipmentNo = 0;

/** `n` of Acme Toys' shipments sold by `officeId` (TPE → SIN), all at `status`. None ever lands on its own. */
function ship(s: GameState, n: number, status: ShipmentStatus = 'atSea', over: Partial<Shipment> = {}): Shipment[] {
  const out: Shipment[] = [];
  for (let i = 0; i < n; i++) {
    const sh: Shipment = { id: `w${(shipmentNo += 1)}`, kind: 'sale', customerId: 'c1', sellingOfficeId: 'o1',
      direction: 'export', fromPortId: 'TPE', toPortId: 'SIN', origin: { kind: 'office', officeId: 'o1' },
      destination: { kind: 'agent', agentId: 'a1' }, status, margin: 1000, agentShare: 0, localCharges: 0,
      chargesPaid: false, departDay: null, arriveDay: null, agentReadyDay: null, arrived: false, paid: false,
      arrivalDone: false, ...over };
    s.shipments.push(sh);
    out.push(sh);
  }
  return out;
}

function addTask(s: GameState, id: string, over: Partial<Task> = {}): Task {
  const task: Task = { id, kind: 'booking', officeId: 'o1', dept: 'ops', shipmentId: s.shipments[0].id, workload: 2,
    progress: 0, minDuration: 4, createdDay: 0, deadline: 10, assigneeId: null, late: false, ...over };
  s.tasks.push(task);
  return task;
}

function subscribe(s: GameState, productId: ProductId, startDay: number): void {
  s.subscriptions.push({ productId, startDay, endDay: null, replaces: null });
}

const FMS: ProductId[] = ['legacyFms', 'monolithFms', 'gofreightFms'];

const lostLines = (s: GameState) => s.log.filter((e) => e.msg.key === 'log.paperworkLost');

describe('growing without an FMS', () => {
  it('overhead is 0 up to 30 active shipments, +30% at 120 and at most +50%', () => {
    expect(B.overhead).toMatchObject({ free: 30, full: 120, fullAdd: 0.3, maxAdd: 0.5, noticeable: 0.05 });
    const s = newGame();
    s.day = 5;
    ship(s, 30);
    expect(activeShipments(s, 'o1')).toBe(30);
    expect(overheadAdd(s, 'o1', 6)).toBe(0);
    ship(s, 1);
    expect(overheadAdd(s, 'o1', 6)).toBeCloseTo(0.3 / 90, 12);
    ship(s, 89);
    expect(activeShipments(s, 'o1')).toBe(120);
    expect(overheadAdd(s, 'o1', 6)).toBeCloseTo(0.3, 12);
    ship(s, 280);
    expect(overheadAdd(s, 'o1', 6)).toBe(0.5);
  });

  it('only won shipments not yet done count: quote-stage requests, done and lost ones never do', () => {
    const s = newGame();
    secondOffice(s);
    ship(s, 30, 'quoting');
    ship(s, 30, 'done');
    ship(s, 30, 'lost');
    expect(activeShipments(s, 'o1')).toBe(0);
    expect(overheadAdd(s, 'o1', 1)).toBe(0);
    ship(s, 1, 'origin');
    ship(s, 1, 'atSea');
    ship(s, 1, 'destination');
    expect(activeShipments(s, 'o1')).toBe(3);
    // An office counts the shipments it sold and the ones it works an end of, never someone else's.
    expect(activeShipments(s, 'o2')).toBe(0);
    ship(s, 1, 'atSea', { destination: { kind: 'office', officeId: 'o2' } });
    ship(s, 1, 'atSea', { sellingOfficeId: 'o2', origin: { kind: 'agent', agentId: 'a1' } });
    ship(s, 1, 'atSea', { kind: 'handling', customerId: null, sellingOfficeId: null,
      origin: { kind: 'agent', agentId: 'a1' }, destination: { kind: 'office', officeId: 'o2' } });
    expect(activeShipments(s, 'o2')).toBe(3);
    expect(activeShipments(s, 'o1')).toBe(4);
  });

  it('every task in the office needs more work, and an FMS removes it the next day, open tasks included', () => {
    for (const productId of FMS) {
      const s = newGame();
      secondOffice(s);
      s.day = 20;
      ship(s, 120);
      const booking = addTask(s, 't1', { workload: 2, assigneeId: s.employees[0].id, progress: 0.5 });
      const quote = addTask(s, 't2', { kind: 'quote', dept: 'sales', workload: 1 });
      const invoice = addTask(s, 't3', { kind: 'invoice', dept: 'accounting', workload: 1.5 });
      const elsewhere = addTask(s, 't4', { officeId: 'o2', workload: 2 });
      const sh = () => s.shipments[0];

      const today = foldEffects(s, s.day);
      expect(workloadOf(today, booking, sh())).toBeCloseTo(2.6, 12);
      expect(workloadOf(today, quote, sh())).toBeCloseTo(1.3, 12);
      expect(workloadOf(today, invoice, sh())).toBeCloseTo(1.95, 12);
      expect(workloadOf(today, elsewhere, sh())).toBe(2);
      expect(effectsOn(today, 'workload', { officeId: 'o1', dept: 'ops', kind: 'booking' })
        .map((e) => e.source.kind)).toEqual(['overhead']);
      expect(overheadTag(today, 'o1')).toBeCloseTo(0.3, 12);
      expect(overheadTag(today, 'o2')).toBeNull();

      // An RMS changes nothing.
      subscribe(s, 'rateBinderRms', s.day - 1);
      expect(workloadOf(foldEffects(s, s.day), booking, sh())).toBeCloseTo(2.6, 12);

      // Bought today, it acts from the next played day, on the tasks already open too.
      subscribe(s, productId, s.day);
      expect(workloadOf(foldEffects(s, s.day), booking, sh())).toBeCloseTo(2.6, 12);
      const next = nextDayEffects(s);
      expect(overheadAdd(s, 'o1', s.day + 1)).toBe(0);
      expect(overheadTag(next, 'o1')).toBeNull();
      for (const task of [booking, quote, invoice, elsewhere]) expect(workloadOf(next, task, sh())).toBe(task.workload);
      expect(booking.progress).toBe(0.5);
    }
  });

  it('progress is never lost when overhead rises', () => {
    const s = newGame();
    const owner = s.employees[0];
    owner.dept = 'ops';
    owner.speed = 1;
    s.day = 10;
    ship(s, 30);
    const task = addTask(s, 't1', { workload: 2, minDuration: 1, progress: 1.9, assigneeId: owner.id });
    // Overhead jumps from 0 to +50%: the 1.9 done stays done, and the task now needs 3 in all.
    ship(s, 270);
    const fx = foldEffects(s, s.day);
    expect(workloadOf(fx, task, s.shipments[0])).toBe(3);
    expect(progressTasks(s, fx)).toEqual([]);
    expect(task.progress).toBeCloseTo(2.9, 12);
    expect(task.assigneeId).toBe(owner.id);
    expect(progressTasks(s, fx).map((t) => t.id)).toEqual(['t1']);
  });

  it("lost paperwork resets one task's progress and keeps its deadline; it never happens below noticeable or with an FMS", () => {
    expect(B.overhead.lost).toEqual({ base: 0.02, perShipment: 0.001, max: 0.15 });
    const s = newGame();
    secondOffice(s);
    s.day = 30;
    ship(s, 44);
    const lost = addTask(s, 't1', { kind: 'invoice', dept: 'accounting', progress: 0.5, deadline: 33,
      assigneeId: s.employees[0].id });
    const fresh = addTask(s, 't2', { progress: 0, deadline: 35 });
    const elsewhere = addTask(s, 't3', { officeId: 'o2', progress: 1, deadline: 36 });

    // 44 active shipments is +4.7%, below noticeable: no roll at all, so no random number is drawn.
    const before = s.rngState;
    for (let i = 0; i < 200; i++) lostPaperwork(s, foldEffects(s, s.day));
    expect(s.rngState).toBe(before);
    expect(lost.progress).toBe(0.5);
    expect(lostLines(s)).toEqual([]);

    // With an FMS acting, a busy office loses nothing either.
    ship(s, 76);
    subscribe(s, 'legacyFms', s.day - 1);
    for (let i = 0; i < 200; i++) lostPaperwork(s, foldEffects(s, s.day));
    expect(s.rngState).toBe(before);
    expect(lostLines(s)).toEqual([]);

    // Without one, 120 active shipments lose a task now and then: only one with progress, in that office.
    s.subscriptions = [];
    expect(lostChance(s, 'o1', s.day)).toBeCloseTo(0.02 + 0.001 * (120 - 45), 12);
    let calls = 0;
    while (lostLines(s).length === 0 && calls < 1000) {
      lostPaperwork(s, foldEffects(s, s.day));
      calls += 1;
    }
    expect(s.rngState).not.toBe(before);
    expect(lostLines(s)).toEqual([
      { day: 30, tone: 'bad', msg: { key: 'log.paperworkLost', params: { task: 'invoice', customer: 'Acme Toys' } } },
    ]);
    expect(lost).toMatchObject({ progress: 0, assigneeId: null, deadline: 33, late: false });
    expect(s.tasks).toEqual([lost, fresh, elsewhere]);
    expect(fresh).toMatchObject({ progress: 0, deadline: 35 });
    expect(elsewhere).toMatchObject({ progress: 1, deadline: 36 });
  });

  it('a played day can lose paperwork', () => {
    const s = newGame();
    const owner = s.employees[0];
    owner.dept = 'ops';
    s.day = 50;
    ship(s, 120);
    // Too big to finish, so it always has progress to lose.
    const task = addTask(s, 't1', { workload: 1e6, minDuration: 1, deadline: 1e6 });
    let days = 0;
    while (lostLines(s).length === 0 && days < 1000) {
      stepDay(s);
      s.pauseReasons = [];
      days += 1;
    }
    expect(days).toBeGreaterThan(1);
    expect(lostLines(s)).toEqual([{ day: s.day, tone: 'bad',
      msg: { key: 'log.paperworkLost', params: { task: 'booking', customer: 'Acme Toys' } } }]);
    // Lost after today's work, then back in the queue and handed out again.
    expect(task).toMatchObject({ progress: 0, deadline: 1e6, assigneeId: owner.id });
  });

  it('the lost chance rises with volume and is capped', () => {
    const s = newGame();
    s.day = 1;
    ship(s, 46);
    expect(lostChance(s, 'o1', 1)).toBeCloseTo(0.021, 12);
    ship(s, 54);
    expect(lostChance(s, 'o1', 1)).toBeCloseTo(0.075, 12);
    ship(s, 200);
    expect(lostChance(s, 'o1', 1)).toBe(0.15);
  });

  it('the first noticeable day logs once and names an FMS, never GoFreight', () => {
    const s = newGame();
    s.day = 50;
    ship(s, 44);
    stepDay(s);
    expect(s.overheadNoticed).toBe(false);
    expect(s.log.filter((e) => e.msg.key === 'log.overheadNoticed')).toEqual([]);

    ship(s, 2);
    stepDay(s);
    stepDay(s);
    ship(s, 60);
    stepDay(s);
    expect(s.overheadNoticed).toBe(true);
    // 46 active shipments: +5.3%, shown as 5%.
    expect(s.log.filter((e) => e.msg.key === 'log.overheadNoticed')).toEqual([
      { day: 52, tone: 'bad', msg: { key: 'log.overheadNoticed', params: { city: 'TPE', pct: 5 } } },
    ]);

    const en = t('en', 'log.overheadNoticed', { city: 'Taipei', pct: 5 });
    expect(en).toBe('Taipei is outgrowing its spreadsheets: spreadsheet overhead makes every task there 5% more work. An FMS would fix it.');
    for (const lang of ['en', 'zh-Hant', 'zh-Hans'] as const) {
      const text = t(lang, 'log.overheadNoticed', { city: 'Taipei', pct: 5 });
      expect(text).toContain('FMS');
      expect(text).not.toMatch(/GoFreight|Kludgeport|Gravalith|Mothbinder/);
    }
  });

  it('noticing needs the overhead itself: with an FMS a busy office logs nothing', () => {
    const s = newGame();
    s.day = 50;
    ship(s, 120);
    subscribe(s, 'gofreightFms', 49);
    noticeOverhead(s, foldEffects(s, 51));
    expect(s.overheadNoticed).toBe(false);
    expect(s.log.filter((e) => e.msg.key === 'log.overheadNoticed')).toEqual([]);
  });

  it('a carried-over save ramps overhead and lost chance in over 90 days', () => {
    expect(B.overhead.rampDays).toBe(90);
    const s = newGame();
    s.overheadRampFrom = 40;
    ship(s, 120);
    const fullChance = 0.02 + 0.001 * (120 - 45);
    expect(overheadAdd(s, 'o1', 40)).toBe(0);
    expect(lostChance(s, 'o1', 40)).toBe(0);
    expect(overheadAdd(s, 'o1', 85)).toBeCloseTo(0.15, 12);
    expect(lostChance(s, 'o1', 85)).toBeCloseTo(fullChance / 2, 12);
    expect(overheadAdd(s, 'o1', 130)).toBeCloseTo(0.3, 12);
    expect(lostChance(s, 'o1', 130)).toBeCloseTo(fullChance, 12);
    expect(overheadAdd(s, 'o1', 400)).toBeCloseTo(0.3, 12);
    // The tag follows the ramp: 120 shipments are only +1.7% on day 45, not yet noticeable.
    expect(overheadTag(foldEffects(s, 45), 'o1')).toBeNull();
    expect(overheadTag(foldEffects(s, 85), 'o1')).toBeCloseTo(0.15, 12);
  });

  it('a new game has no ramp', () => {
    const s = newGame();
    expect(s.overheadRampFrom).toBeNull();
    ship(s, 120);
    expect(overheadAdd(s, 'o1', 1)).toBeCloseTo(0.3, 12);
    expect(lostChance(s, 'o1', 1)).toBeCloseTo(0.02 + 0.001 * (120 - 45), 12);
  });
});
