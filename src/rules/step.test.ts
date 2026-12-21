import staffHiredV2 from '../app/__fixtures__/saves/v2/day-0040-staff-hired.json?raw';
import { carefulRun } from '../../scripts/save-fixtures';
import { migrateSave } from '../app/migrations';
import { B } from './balance';
import { nextDayEffects } from './effects';
import { createGame } from './newGame';
import { activeShipments } from './overhead';
import { cancelHiring, hireCandidate, moveOwner, startHiring } from './staff';
import { stepDay } from './step';
import { DEPTS, type Employee, type GameState } from './types';

function newGame(seed = 1): GameState {
  return createGame({ seed, homePortId: 'TPE', mode: 'normal' });
}

function run(s: GameState, days: number): void {
  for (let i = 0; i < days; i++) stepDay(s);
}

describe('stepDay', () => {
  it('a run ends after 3600 days', () => {
    const s = newGame();
    let steps = 0;
    while (!s.ended && steps < B.runDays + 10) {
      stepDay(s);
      steps += 1;
    }
    expect(s.ended).not.toBeNull();
    expect(s.day).toBeLessThanOrEqual(B.runDays);
    expect(s.ended?.day).toBe(s.day);
    if (s.ended?.reason === 'completed') {
      expect(s.day).toBe(B.runDays);
      expect(s.pauseReasons).toContain('runEnded');
    } else {
      expect(s.ended?.reason).toBe('bankrupt');
      expect(s.day).toBeLessThan(B.runDays);
      expect(s.pauseReasons).toContain('bankrupt');
    }
  });

  it('stepping after the end does nothing', () => {
    const s = newGame();
    while (!s.ended) stepDay(s);
    const before = structuredClone(s);
    stepDay(s);
    stepDay(s);
    expect(s).toEqual(before);
  });

  it('an owner-only company completes shipments', () => {
    // Seed 1 loses all three quotes it gets in days 1-10, so seed 2 is used to exercise the full chain.
    const s = newGame(2);
    for (let day = 1; day <= 60; day++) {
      if (day === 11) moveOwner(s, 'ops');
      if (day === 31) moveOwner(s, 'accounting');
      stepDay(s);
    }
    expect(s.day).toBe(60);
    expect(s.stats.quotesWon).toBeGreaterThan(0);
    // Day 60 is a month end, which prunes finished shipments, so count the deliveries instead.
    expect(s.stats.delivered.length).toBeGreaterThan(0);
  });

  it("counts a worked day for a task assigned and finished on the same day, never for the owner", () => {
    const s = newGame();
    const clerk: Employee = { id: 'clerk', name: 'Clerk', officeId: s.offices[0].id, dept: 'accounting',
      isOwner: false, salary: 3000, hiredDay: 0, speed: 1, capacity: 3, winRate: 0.4, potential: 1, stars: 0,
      workedDays: 0, starDay: null, hiredSalary: 3000, raiseStars: 0 };
    s.employees.push(clerk);
    s.tasks.push({ id: 'quick', kind: 'invoice', officeId: clerk.officeId, dept: 'accounting', shipmentId: 'none',
      workload: 0.5, progress: 0, minDuration: 1, createdDay: 0, deadline: 10, assigneeId: null, late: false,
      what: null });
    stepDay(s);
    expect(s.tasks.some((t) => t.id === 'quick')).toBe(false);
    expect(clerk.workedDays).toBe(1);
    expect(s.employees.find((e) => e.isOwner)!.workedDays).toBe(0);
  });

  it('same seed, same run', () => {
    const a = newGame(7);
    const b = newGame(7);
    run(a, 720);
    run(b, 720);
    expect(a).toEqual(b);
  });

  it('pauses and logs at each year end', () => {
    const s = newGame();
    s.cash = 1_000_000;
    run(s, B.daysPerYear);
    expect(s.ended).toBeNull();
    expect(s.pauseReasons).toEqual(['yearEnd']);
    expect(s.log).toContainEqual({ day: B.daysPerYear, tone: 'info', msg: { key: 'log.yearEnd', params: { year: 1 } } });
  });

  it('year ends left unanswered (auto-pause off) are kept once, not piled up', () => {
    const s = newGame();
    s.cash = 1_000_000;
    for (let year = 1; year <= 3; year++) {
      run(s, B.daysPerYear);
      // Seed 1's GoFreight FMS launches on day 735, in year 3: its card waits too.
      expect(s.pauseReasons).toEqual(year < 3 ? ['yearEnd'] : ['yearEnd', 'news']);
      expect(s.log).toContainEqual({ day: year * B.daysPerYear, tone: 'info', msg: { key: 'log.yearEnd', params: { year } } });
    }
  });

  it('a solvent run completes on day 3600', () => {
    const s = newGame();
    s.cash = 1_000_000;
    run(s, B.runDays + 5);
    expect(s.day).toBe(B.runDays);
    expect(s.ended).toEqual({ reason: 'completed', day: B.runDays });
    // Unanswered, the year ends and the three launch cards each hold their pause once.
    expect(s.pauseReasons).toEqual(['yearEnd', 'news', 'runEnded']);
  });

  it('records a report at each year end, including year 10 on day 3600', () => {
    const s = newGame(2);
    s.cash = 1_000_000;
    s.yearStart.cash = s.cash;
    run(s, B.daysPerYear - 1);
    expect(s.yearReports).toEqual([]);
    run(s, 1);
    expect(s.yearReports.map((r) => r.year)).toEqual([1]);

    run(s, B.runDays);
    expect(s.ended).toEqual({ reason: 'completed', day: B.runDays });
    expect(s.yearReports.map((r) => r.year)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("year reports add up to the run's totals and chain their cash", () => {
    const s = newGame(2);
    s.cash = 1_000_000;
    s.yearStart.cash = s.cash;
    // Month ends drop history older than a year, so the run's totals are tallied from each day's new entries.
    let revenue = 0;
    let delivered = 0;
    for (let day = 1; day <= B.runDays; day++) {
      // Rotate the owner so every department's work happens and money flows both ways.
      if (day % 40 === 1) moveOwner(s, DEPTS[Math.floor(day / 40) % DEPTS.length]);
      stepDay(s);
      revenue += s.stats.revenue.reduce((a, r) => (r.day === day ? a + r.invoices + r.charges : a), 0);
      delivered += s.stats.delivered.reduce((a, d) => (d.day === day ? a + d.count : a), 0);
    }
    const reports = s.yearReports;
    const sum = (f: (r: (typeof reports)[number]) => number) => reports.reduce((a, r) => a + f(r), 0);

    expect(reports).toHaveLength(10);
    expect(sum((r) => r.revenue)).toBe(revenue);
    expect(sum((r) => r.revenue)).toBeGreaterThan(0);
    expect(sum((r) => r.fees)).toBeGreaterThan(0);
    expect(sum((r) => r.quotesWon)).toBe(s.stats.quotesWon);
    expect(sum((r) => r.quotesLost)).toBe(s.stats.quotesLost);
    expect(sum((r) => r.shipmentsDelivered)).toBe(delivered);
    expect(reports[0].cashStart).toBe(1_000_000);
    expect(reports[9].cashEnd).toBe(s.cash);
    reports.forEach((r, i) => {
      expect(r.cashEnd - r.cashStart).toBe(r.profit);
      expect(r.profit).toBe(r.revenue - r.salaries - r.rent - r.fees - r.hiring);
      expect(r.hiring).toBe(0);
      expect(r.salaries).toBe(0);
      expect(r.rent).toBe(12 * B.homeRent);
      expect(r.staffEnd).toBe(1);
      if (i > 0) expect(r.cashStart).toBe(reports[i - 1].cashEnd);
    });
  });

  it.each([1, 10])('a payroll bankruptcy at the end of year %i still records that year', (year) => {
    const s = newGame(2);
    s.cash = 1_000_000;
    s.yearStart.cash = s.cash;
    run(s, year * B.daysPerYear - 1);
    expect(s.ended).toBeNull();
    const before = structuredClone(s);
    // A rent no company can pay makes the year's last month end bankrupt it.
    const spike = 100_000_000;
    s.offices[0].rent = spike;

    stepDay(s);

    expect(s.ended).toEqual({ reason: 'bankrupt', day: year * B.daysPerYear });
    expect(s.pauseReasons).toEqual([...before.pauseReasons, 'bankrupt']);
    expect(s.log.some((e) => e.msg.key === 'log.yearEnd' && e.day === s.day)).toBe(false);
    expect(s.yearReports).toHaveLength(year);
    const r = s.yearReports[year - 1];
    const first = (year - 1) * B.daysPerYear;
    const feesToday = s.log
      .filter((e) => e.day === s.day && (e.msg.key === 'log.opsLate' || e.msg.key === 'log.invoiceLate'))
      .reduce((a, e) => a + Number(e.msg.params!.fee), 0);
    expect(r).toEqual({
      year,
      revenue: s.stats.revenue.filter((x) => x.day > first).reduce((a, x) => a + x.invoices + x.charges, 0),
      salaries: 0,
      rent: before.yearTotals.rent + spike,
      software: 0,
      fees: before.yearTotals.fees + feesToday,
      hiring: 0,
      expansion: 0,
      upgrades: 0,
      profit: s.cash - before.yearStart.cash,
      cashStart: before.yearStart.cash,
      cashEnd: s.cash,
      quotesWon: s.stats.quotesWon - before.yearStart.quotesWon,
      quotesLost: s.stats.quotesLost - before.yearStart.quotesLost,
      shipmentsDelivered: s.stats.delivered.reduce((a, d) => (d.day > first ? a + d.count : a), 0),
      staffEnd: 1,
      raises: null,
    });
    expect(r.cashEnd).toBeLessThan(0);
    expect(s.yearTotals).toEqual({ salaries: 0, rent: 0, software: 0, fees: 0, hiring: 0, expansion: 0, upgrades: 0 });
    expect(s.yearStart).toEqual({ cash: s.cash, quotesWon: s.stats.quotesWon, quotesLost: s.stats.quotesLost });
  });

  it('with nothing active, a run plays exactly as Milestone 2 did', () => {
    const loaded = migrateSave(JSON.parse(staffHiredV2));
    if (!loaded.ok) throw new Error(loaded.reason);
    const s = loaded.state as GameState;
    expect(s.day).toBe(40);
    // Nothing may act: no office passes the free active-shipment count, so spreadsheet overhead stays 0 throughout.
    let mostActive = 0;
    while (s.day < 150) {
      // The table the coming day folds.
      expect(nextDayEffects(s).effects).toEqual([]);
      stepDay(s);
      s.pauseReasons = [];
      for (const office of s.offices) mostActive = Math.max(mostActive, activeShipments(s, office.id));
    }
    expect(mostActive).toBeLessThanOrEqual(B.overhead.free);
    expect(s.overheadNoticed).toBe(false);
    // Literals from a run of the same save on the rules before the effects fold (commit 7250fa2), retaken when
    // balance round 1 doubled the shipments and halved their size, again when its tuning raised the handling fee, and
    // again when the margin was lowered 10% (only the cash moved).
    expect(s.ended).toBeNull();
    expect(s.cash).toBe(66755);
    expect(s.stats.quotesWon).toBe(50);
    expect(s.stats.quotesLost).toBe(138);
    expect(s.rngState).toBe(481811057);
    expect(s.tasks.map((t) => t.id)).toEqual([
      't742', 't744', 't747', 't749', 't755', 't760', 't762', 't764', 't765', 't766', 't770', 't772', 't774', 't775',
    ]);
  });

  it('with events off a run plays exactly as before', { timeout: 20_000 }, () => {
    // A careful player's whole run: it hires, signs agents, opens an office and buys software and upgrades.
    const s = carefulRun(2, 'RTM', B.runDays);
    expect(s.events).toBeNull();
    // FNV-1a of the saved state.
    let hash = 0x811c9dc5;
    const json = JSON.stringify(s);
    for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 0x01000193);
    // Literals from the same run on the rules before market events acted (commit 304f53e), retaken when balance
    // round 1 doubled the shipments and halved their size. The hash was retaken again for save version 6, whose
    // delivery entries count the shipments sold: the run itself is the same. Retaken once more when software was
    // priced per shipment, which changes the bills and so when the player can afford to buy. Retaken again when
    // GoFreight FMS came to cut the work of Operations tasks. Retaken again for balance round 1's tuned numbers, and
    // again for its 10% lower margin and GoFreight's trimmed prices. The hash alone was retaken when staff names came
    // from each country's own list, and again when a reviewer swapped some of them: the saved names changed, the run
    // did not. Retaken for save format 7, whose candidates ask more for their potential and for each year of the game,
    // so the player hires differently. Retaken when staff came to earn stars as they work, and again for the yearly
    // raise.
    expect(s.ended).toEqual({ reason: 'completed', day: B.runDays });
    expect(s.cash).toBe(55818954);
    expect(s.stats.quotesWon).toBe(93036);
    expect(s.rngState).toBe(1387499463);
    expect((hash >>> 0).toString(16)).toBe('678678ce');
  });

  it('step is fast', () => {
    const s = newGame(3);
    // Enough cash that the run can't end early, so every timed call simulates a real day.
    s.cash = 1e9;
    const officeId = s.offices[0].id;
    for (const dept of DEPTS) {
      for (let i = 0; i < 2; i++) {
        expect(startHiring(s, nextDayEffects(s), officeId, dept)).toEqual({ ok: true });
        expect(hireCandidate(s, s.hiring!.candidates[0].candidateId)).toEqual({ ok: true });
        cancelHiring(s);
      }
    }
    expect(s.employees).toHaveLength(7);

    const start = performance.now();
    for (let i = 0; i < B.runDays; i++) stepDay(s);
    const elapsed = performance.now() - start;
    expect(s.day).toBe(B.runDays);
    expect(s.ended?.reason).toBe('completed');
    expect(elapsed).toBeLessThan(2000);
  });
});
