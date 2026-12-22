import { B } from '../rules/balance';
import { deliveredSince } from '../rules/chain';
import { nextDayEffects } from '../rules/effects';
import { cashFlowPerMonth, revenueSince } from '../rules/money';
import { AGENT_NAMES } from '../rules/names';
import { drawSchedule } from '../rules/marketEvents';
import { potentialOf } from '../rules/growth';
import { createGame } from '../rules/newGame';
import { companyValue } from '../rules/score';
import { dismissCard, isLaunched, launchDays } from '../rules/software';
import { stepDay } from '../rules/step';
import type { GameState } from '../rules/types';
import { CURRENT_SAVE_VERSION, migrateSave, migrations } from './migrations';
import { isValidSave } from './validateSave';

type SaveRecord = Record<string, any>;

const newGame = () => createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as SaveRecord;

/** The frozen version-1 saves, by file name. */
const v1Saves = Object.entries(
  import.meta.glob<string>('./__fixtures__/saves/v1/*.json', { eager: true, query: '?raw', import: 'default' }),
).map(([path, raw]) => [path.replace('./__fixtures__/saves/v1/', ''), JSON.parse(raw) as SaveRecord] as const);
const v1NewGame = () => structuredClone(v1Saves.find(([name]) => name === 'day-0000-new-game.json')![1]);

/** The frozen version-2 saves, by file name. */
const v2Saves = Object.entries(
  import.meta.glob<string>('./__fixtures__/saves/v2/*.json', { eager: true, query: '?raw', import: 'default' }),
).map(([path, raw]) => [path.replace('./__fixtures__/saves/v2/', ''), JSON.parse(raw) as SaveRecord] as const);

/** The frozen version-3 saves, by file name. */
const v3Saves = Object.entries(
  import.meta.glob<string>('./__fixtures__/saves/v3/*.json', { eager: true, query: '?raw', import: 'default' }),
).map(([path, raw]) => [path.replace('./__fixtures__/saves/v3/', ''), JSON.parse(raw) as SaveRecord] as const);

/** The frozen version-4 saves, by file name. */
const v4Saves = Object.entries(
  import.meta.glob<string>('./__fixtures__/saves/v4/*.json', { eager: true, query: '?raw', import: 'default' }),
).map(([path, raw]) => [path.replace('./__fixtures__/saves/v4/', ''), JSON.parse(raw) as SaveRecord] as const);

/** The frozen version-5 saves, by file name. */
const v5Saves = Object.entries(
  import.meta.glob<string>('./__fixtures__/saves/v5/*.json', { eager: true, query: '?raw', import: 'default' }),
).map(([path, raw]) => [path.replace('./__fixtures__/saves/v5/', ''), JSON.parse(raw) as SaveRecord] as const);

/** The frozen version-6 saves, by file name. */
const v6Saves = Object.entries(
  import.meta.glob<string>('./__fixtures__/saves/v6/*.json', { eager: true, query: '?raw', import: 'default' }),
).map(([path, raw]) => [path.replace('./__fixtures__/saves/v6/', ''), JSON.parse(raw) as SaveRecord] as const);

/** A version-4 list of shipments or tasks as version 5 has it. */
const v5Shipments = (list: SaveRecord[]) => list.map((sh) => ({ ...sh, voyage: null, readyDay: null }));
const v5Tasks = (list: SaveRecord[]) => list.map((t) => ({ ...t, what: null }));

/** A version-5 list of employees or candidates as version 6 has it: each capacity doubled. */
const v6Capacity = (list: SaveRecord[]) =>
  list.map((r) => (typeof r?.capacity === 'number' ? { ...r, capacity: r.capacity * 2 } : r));
/** A version-5 hiring session as version 6 has it. */
const v6Hiring = (h: SaveRecord | null) => (h === null ? null : { ...h, candidates: v6Capacity(h.candidates) });
/** Version-5 stats as version 6 has them: every delivery counted as sold. */
const v6Stats = (stats: SaveRecord) => ({
  ...stats,
  delivered: stats.delivered.map((d: SaveRecord) => ({ ...d, sold: d.count })),
});

/** A version-6 list of employees as version 7 has it, in a run with `seed`: a potential and nothing earned. */
const v7Employees = (list: SaveRecord[], seed: number) =>
  list.map((e) => ({
    ...e, potential: e.isOwner ? 0 : potentialOf(seed, e.id), stars: 0, workedDays: 0, starDay: null,
    hiredSalary: e.salary, raiseStars: 0,
  }));
/** A version-6 hiring session as version 7 has it: each well-formed candidate gets a potential. */
const v7Hiring = (h: SaveRecord | null, seed: number) =>
  h === null
    ? null
    : {
        ...h,
        candidates: h.candidates.map((c: SaveRecord | null) =>
          typeof c?.candidateId === 'string' ? { ...c, potential: potentialOf(seed, c.candidateId) } : c,
        ),
      };
/** Version-6 year reports as version 7 has them: no raises. */
const v7Reports = (list: SaveRecord[]) => list.map((r) => ({ ...r, raises: null }));

/** What `migrateSave` makes of `raw`, which must succeed. */
function migrated(raw: unknown): SaveRecord {
  const result = migrateSave(structuredClone(raw));
  if (!result.ok) throw new Error(result.reason);
  return result.state as SaveRecord;
}

describe('migrateSave', () => {
  it('the current version is 7, a new game has it, and versions 1 to 6 have an upgrade step', () => {
    expect(CURRENT_SAVE_VERSION).toBe(7);
    expect(newGame().version).toBe(CURRENT_SAVE_VERSION);
    expect(Object.keys(migrations)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('passes a current save through unchanged', () => {
    const s = asJson(newGame());
    expect(migrateSave(structuredClone(s))).toEqual({ ok: true, state: s });
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', []],
    ['a number', 1],
    ['no version', { day: 3 }],
    ['a text version', { version: '1' }],
    ['a fractional version', { version: 1.5 }],
    ['version 0', { version: 0 }],
  ])('rejects %s', (_name, raw) => {
    expect(migrateSave(raw)).toEqual({ ok: false, reason: expect.any(String) });
  });

  it('rejects a save made by a newer version', () => {
    const result = migrateSave({ ...asJson(newGame()), version: CURRENT_SAVE_VERSION + 1 });
    expect(result).toEqual({ ok: false, reason: expect.stringMatching(/newer version/) });
  });

  it('a save claiming version 8 is refused as newer', () => {
    expect(migrateSave({ ...asJson(newGame()), version: 8 })).toEqual({
      ok: false,
      reason: expect.stringMatching(/newer version \(save version 8\)/),
    });
  });

  describe('the upgrade chain', () => {
    const calls: string[] = [];
    const chain = {
      current: 3,
      steps: {
        1: (s: Record<string, unknown>) => {
          calls.push('1→2');
          return { ...s, a: 'added in 2' };
        },
        2: (s: Record<string, unknown>) => {
          calls.push('2→3');
          return { ...s, b: `${String(s.a)}, then 3` };
        },
      },
      normalize: {
        1: (s: Record<string, unknown>) => {
          calls.push('fix 1');
          return s;
        },
      },
    };
    beforeEach(() => (calls.length = 0));

    it('runs each step in order from the save version to the current one, stamping each new version', () => {
      expect(migrateSave({ version: 1, day: 7 }, chain)).toEqual({
        ok: true,
        state: { version: 3, day: 7, a: 'added in 2', b: 'added in 2, then 3' },
      });
      expect(calls).toEqual(['fix 1', '1→2', '2→3']);
    });

    it('starts from the save version, so a version-2 save skips the first step and its fixes', () => {
      expect(migrateSave({ version: 2, a: 'x' }, chain)).toEqual({ ok: true, state: { version: 3, a: 'x', b: 'x, then 3' } });
      expect(calls).toEqual(['2→3']);
    });

    it('fails when a step is missing', () => {
      expect(migrateSave({ version: 1 }, { ...chain, steps: { 2: chain.steps[2] } })).toEqual({
        ok: false,
        reason: expect.stringMatching(/version 1/),
      });
    });

    it('fails, instead of throwing, when a step throws or returns something that is not a save', () => {
      const throws = { ...chain, steps: { ...chain.steps, 1: () => { throw new Error('boom'); } } };
      expect(migrateSave({ version: 1 }, throws)).toEqual({ ok: false, reason: expect.any(String) });
      const returnsNull = { ...chain, steps: { ...chain.steps, 1: () => null } };
      expect(migrateSave({ version: 1 }, returnsNull)).toEqual({ ok: false, reason: expect.any(String) });
    });
  });

  describe('version 1 fixes', () => {
    it('cancels a hiring session saved before hired slots existed, keeping the rest of the game', () => {
      const v1 = v1NewGame();
      const old = { ...v1, hiring: { officeId: 'o1', dept: 'ops', candidates: [] } };
      expect(migrateSave(old)).toEqual({ ok: true, state: migrated(v1) });
    });

    it.each<[string, SaveRecord]>([
      ['an unknown department', { officeId: 'o1', dept: 'marketing', candidates: [] }],
      ['a null candidate', { officeId: 'o1', dept: 'ops', candidates: [null] }],
      ['a candidate without a salary', { officeId: 'o1', dept: 'ops', candidates: [{ candidateId: 'c1', name: 'Mei', speed: 1, capacity: 2, winRate: 0 }] }],
      ['a candidate with a NaN speed', { officeId: 'o1', dept: 'ops', candidates: [{ candidateId: 'c1', name: 'Mei', salary: 3000, speed: NaN, capacity: 2, winRate: 0 }] }],
    ])('leaves a pre-slots session with %s for validation to reject', (_name, hiring) => {
      const old = { ...v1NewGame(), hiring };
      // The version 2 → 3 step gives any session its roll size, 5 → 6 doubles its candidates' capacity and 6 → 7
      // gives each a potential; validation still rejects the rest of it.
      expect(migrateSave(old)).toEqual({
        ok: true,
        state: { ...migrated(v1NewGame()), hiring: v7Hiring(v6Hiring({ ...hiring, rollSize: 3 }), v1NewGame().seed) },
      });
      expect(isValidSave(migrated(old))).toBe(false);
    });

    it('cancels a pre-slots session whose candidates are all well formed', () => {
      const v1 = v1NewGame();
      const candidate = { candidateId: 'c1', name: 'Mei', salary: 3000, speed: 1.1, capacity: 3, winRate: 0 };
      const old = { ...v1, hiring: { officeId: 'o1', dept: 'ops', candidates: [candidate] } };
      expect(migrateSave(old)).toEqual({ ok: true, state: migrated(v1) });
    });

    it('a v1 hiring session from before slots still gets cancelled before the step', () => {
      const [, v1] = v1Saves.find(([name]) => name === 'day-0150-hiring-open.json')!;
      const old = structuredClone(v1);
      delete old.hiring.hired;
      const step = vi.spyOn(migrations, 1);
      try {
        const loaded = migrated(old);
        expect(step).toHaveBeenCalledTimes(1);
        expect(step.mock.calls[0][0].hiring).toBeNull();
        expect(loaded).toEqual({ ...migrated(v1), hiring: null });
        expect(isValidSave(loaded)).toBe(true);
      } finally {
        step.mockRestore();
      }
    });
  });

  describe('version 1 to 2', () => {
    it.each(v1Saves)('v1 → v2 names every agent and keeps the rest (%s)', (_name, v1) => {
      // The step alone: loading goes on to version 6 (checked in 'v1 to v3 saves still reach v6').
      const v2 = migrations[1](structuredClone(v1)) as SaveRecord;

      expect(v2.agents).toEqual(
        v1.agents.map((a: SaveRecord, i: number) => ({ ...a, name: AGENT_NAMES[i % AGENT_NAMES.length], signedDay: 0 })),
      );
      const names = v2.agents.map((a: SaveRecord) => a.name);
      expect(names.every((n: unknown) => typeof n === 'string' && n !== '')).toBe(true);
      expect(new Set(names).size).toBe(names.length);

      expect(v2.shipments).toEqual(
        v1.shipments.map((sh: SaveRecord) => ({ ...sh, kind: 'sale', localCharges: 0, chargesPaid: false })),
      );
      expect(v2.yearTotals).toEqual({ ...v1.yearTotals, expansion: 0 });
      expect(v2.yearReports).toEqual(v1.yearReports.map((r: SaveRecord) => ({ ...r, expansion: 0 })));
      expect(v2.customers).toEqual(v1.customers.map(({ payments: _payments, ...c }: SaveRecord) => c));
      expect({ ...v2.stats, revenue: undefined, delivered: undefined }).toEqual({
        ...v1.stats,
        revenue: undefined,
        deliveredDays: undefined,
      });
      expect(v2.stats).not.toHaveProperty('deliveredDays');
      for (const key of ['tasks', 'cash', 'day', 'rngState', 'nextId', 'seed', 'offices', 'employees', 'hiring', 'log', 'yearStart', 'pauseReasons', 'ended']) {
        expect(v2[key], key).toEqual(v1[key]);
      }
    });

    it.each(v1Saves)('v1 → v2 stores each payment once and shows the same money figures (%s)', (_name, v1) => {
      const v2 = migrated(v1) as GameState;
      const sum = (entries: { day: number; amount: number }[], since: number) =>
        entries.reduce((a, p) => (p.day > since ? a + p.amount : a), 0);
      // What version 1 showed: the customer book from active customers' payments, the rest from the revenue list.
      const v1Book = v1.customers
        .filter((c: SaveRecord) => c.status === 'active')
        .reduce((a: number, c: SaveRecord) => a + sum(c.payments, v1.day - B.daysPerYear), 0);
      const yearStartDay = Math.floor(Math.max(v1.day - 1, 0) / B.daysPerYear) * B.daysPerYear;

      expect(v2.stats.revenue.map((r) => r.day)).toEqual([...new Set(v1.stats.revenue.map((r: SaveRecord) => r.day))]);
      expect(v2.stats.revenue.every((r) => r.charges === 0)).toBe(true);
      expect(companyValue(v2).customerBook).toBe(v1Book);
      expect(cashFlowPerMonth(v2, nextDayEffects(v2)).revenue).toBe(sum(v1.stats.revenue, v1.day - B.daysPerMonth));
      expect(revenueSince(v2, yearStartDay).total).toBe(sum(v1.stats.revenue, yearStartDay));
      expect(revenueSince(v2, -1).total).toBe(sum(v1.stats.revenue, -1));
    });

    it.each(v1Saves)('v1 → v2 counts deliveries per day and shows the same delivery figures (%s)', (_name, v1) => {
      const v2 = migrated(v1) as GameState;
      const count = (since: number) => v1.stats.deliveredDays.filter((d: number) => d > since).length;
      const yearStartDay = Math.floor(Math.max(v1.day - 1, 0) / B.daysPerYear) * B.daysPerYear;

      expect(v2.stats.delivered.map((d) => d.day)).toEqual([...new Set(v1.stats.deliveredDays as number[])]);
      // Shipments per operator (30 days), the year report's count (its year) and every delivery kept.
      expect(deliveredSince(v2, v1.day - B.daysPerMonth)).toBe(count(v1.day - B.daysPerMonth));
      expect(deliveredSince(v2, yearStartDay)).toBe(count(yearStartDay));
      expect(deliveredSince(v2, -1)).toBe(v1.stats.deliveredDays.length);
    });

    it('v1 → v2 counts several deliveries on one day in one entry', () => {
      const v1 = v1NewGame();
      v1.stats.deliveredDays = [4, 4, 4, 9];
      // Version 6 counts them all as sold.
      expect(migrated(v1).stats.delivered).toEqual([
        { day: 4, count: 3, sold: 3 },
        { day: 9, count: 1, sold: 1 },
      ]);
    });

    it('v1 → v2 adds up several payments on one day into one entry', () => {
      const v1 = v1NewGame();
      v1.stats.revenue = [{ day: 4, amount: 100 }, { day: 4, amount: 250 }, { day: 9, amount: 40 }];
      expect(migrated(v1).stats.revenue).toEqual([
        { day: 4, invoices: 350, charges: 0 },
        { day: 9, invoices: 40, charges: 0 },
      ]);
    });

    it('does not change the save it is given', () => {
      const v1 = structuredClone(v1Saves.find(([name]) => name === 'day-2000-late-game.json')![1]);
      const before = structuredClone(v1);
      migrations[1](v1);
      expect(v1).toEqual(before);
    });

    it('names agents past the end of the list by wrapping around it', () => {
      const v1 = v1NewGame();
      v1.agents = Array.from({ length: AGENT_NAMES.length + 1 }, (_, i) => ({ id: `a${i}`, portId: 'LAX', regionId: 'US-W' }));
      const v2 = migrations[1](v1) as SaveRecord;
      expect(v2.agents[AGENT_NAMES.length].name).toBe(AGENT_NAMES[0]);
    });
  });
  describe('version 2 to 3', () => {
    it.each(v2Saves)('v2 → v3 starts with no software and keeps the rest (%s)', (_name, v2) => {
      // Loading goes on to version 7; the later steps add `guidance`, `events` and the ships' voyages, double
      // capacity, count every delivery as sold and give staff their potential.
      const v3 = migrated(v2);
      expect(v3.version).toBe(7);
      expect(isValidSave(v3)).toBe(true);

      expect(v3.subscriptions).toEqual([]);
      expect(v3.upgrades).toEqual([]);
      // What launched while the save was away is on one card (exact cards: the tests below).
      const days = launchDays(v2.seed, v2.mode);
      const launched = (['gofreightFms', 'gofreightRms', 'gofreightAi'] as const).filter((id) => days[id] <= v2.day);
      expect(v3.cards).toEqual(launched.length ? [{ kind: 'away', productIds: launched }] : []);
      expect(v3.pauseReasons).toEqual(launched.length ? [...v2.pauseReasons, 'news'] : v2.pauseReasons);
      expect(v3.overheadNoticed).toBe(false);
      expect(v3.overheadRampFrom).toBe(v2.day);
      expect(v3.yearTotals).toEqual({ ...v2.yearTotals, software: 0, upgrades: 0 });
      expect(v3.yearReports).toEqual(
        v7Reports(v2.yearReports.map((r: SaveRecord) => ({ ...r, software: 0, upgrades: 0 }))),
      );
      expect(v3.hiring).toEqual(v2.hiring === null ? null : v7Hiring(v6Hiring({ ...v2.hiring, rollSize: 3 }), v2.seed));
      expect(v3.shipments).toEqual(v5Shipments(v2.shipments));
      expect(v3.tasks).toEqual(v5Tasks(v2.tasks));
      expect(v3.employees).toEqual(v7Employees(v6Capacity(v2.employees), v2.seed));
      expect(v3.stats).toEqual(v6Stats(v2.stats));
      for (const key of ['cash', 'day', 'rngState', 'nextId', 'seed', 'mode', 'offices', 'agents', 'customers', 'log', 'yearStart', 'ended']) {
        expect(v3[key], key).toEqual(v2[key]);
      }
    });

    it("an M2 save past GoFreight FMS's launch gets one While-you-were-away card listing what has launched, and no launch card later for those", () => {
      const [, v2] = v2Saves.find(([name]) => name === 'day-1500-second-office.json')!;
      // Seed 1: FMS launched on day 735 and RMS on 1062; AI comes on day 1745.
      expect(launchDays(v2.seed, v2.mode)).toEqual({ gofreightFms: 735, gofreightRms: 1062, gofreightAi: 1745 });
      expect(v2.pauseReasons).toEqual([]);

      const v3 = migrated(v2) as GameState;
      expect(v3.cards).toEqual([{ kind: 'away', productIds: ['gofreightFms', 'gofreightRms'] }]);
      expect(v3.pauseReasons).toEqual(['news']);
      expect(v3.rngState).toBe(v2.rngState);
      expect(isValidSave(v3)).toBe(true);
      // Both are on the list at once.
      expect(isLaunched(v3, 'gofreightFms')).toBe(true);
      expect(isLaunched(v3, 'gofreightRms')).toBe(true);
      expect(isLaunched(v3, 'gofreightAi')).toBe(false);

      // The player reads it; FMS and RMS never get a launch card of their own. AI gets one on its launch day. The
      // events the migration drew would bring cards of their own, so this run follows the launch cards alone.
      dismissCard(v3);
      v3.events = null;
      expect(v3.pauseReasons).toEqual([]);
      while (v3.day < 1744) {
        stepDay(v3);
        v3.pauseReasons = v3.pauseReasons.filter((r) => r !== 'yearEnd');
      }
      expect(v3.cards).toEqual([]);
      stepDay(v3);
      expect(v3.cards).toEqual([expect.objectContaining({ kind: 'launch', productId: 'gofreightAi' })]);
      expect(v3.pauseReasons).toEqual(['news']);
    });

    it('an M2 save from before any launch gets no card and keeps its year-end pause', () => {
      const [, v2] = v2Saves.find(([name]) => name === 'day-0360-year-end.json')!;
      // The earliest any GoFreight product can launch is day 661.
      expect(B.software.launch.gofreightFms - B.software.launch.jitterDays).toBe(661);
      expect(v2.day).toBe(360);
      expect(v2.pauseReasons).toEqual(['yearEnd']);

      const v3 = migrated(v2);
      expect(v3.cards).toEqual([]);
      expect(v3.pauseReasons).toEqual(['yearEnd']);
      expect(isValidSave(v3)).toBe(true);
    });

    it('an open hiring session gets a roll size of 3', () => {
      const [, v2] = v2Saves.find(([name]) => name === 'day-0150-hiring-open.json')!;
      expect(v2.hiring).not.toBeNull();
      const v3 = migrated(v2);
      expect(v3.hiring).toEqual(v7Hiring(v6Hiring({ ...v2.hiring, rollSize: 3 }), v2.seed));
      expect(isValidSave(v3)).toBe(true);
      // The places of the roll are counted against its roll size.
      expect(isValidSave({ ...v3, hiring: { ...v3.hiring, rollSize: 4 } })).toBe(false);
    });

  });

  describe('version 3 to 4', () => {
    it('v3 → v4 opens with every part visible and no tour', () => {
      expect(v3Saves.length).toBeGreaterThan(0);
      for (const [, raw] of v3Saves) {
        const s = migrated(raw);
        expect(s.version).toBe(7);
        expect(s.guidance).toBeNull();
        expect(isValidSave(s)).toBe(true);
        expect(s.rngState).toBe((raw as SaveRecord).rngState);
      }
    });

    it.each(v3Saves)('v3 → v4 adds guidance and nothing else (%s)', (_name, v3) => {
      const v4 = migrations[3](structuredClone(v3));
      expect(v4).toEqual({ ...v3, guidance: null });
    });

  });

  describe('version 4 to 5', () => {
    it.each(v4Saves)('v4 → v5 draws events at least 30 days ahead, leaves the random stream alone and shows the news at once (%s)', (_name, v4) => {
      // Loading goes on to version 7: version 6 doubles capacity and counts every delivery as sold, and version 7
      // gives staff their potential.
      const v5 = migrated(v4);
      expect(v5.version).toBe(7);
      expect(isValidSave(v5)).toBe(true);
      expect(v5.rngState).toBe(v4.rngState);

      // The schedule a new game with its seed would have, from 30 days on (and never before the first event day).
      const from = Math.max(v4.day + 30, B.events.firstDay);
      const drawn = drawSchedule(v4.seed, from);
      expect(v5.events).toEqual({ ...drawn, live: [], news: [], tipShown: false });
      expect(v5.events.schedule.length).toBeGreaterThan(0);
      expect(v5.events.schedule.every((e: SaveRecord) => e.day >= v4.day + 30)).toBe(true);
      expect(v5.events.schedule).toEqual(drawSchedule(v4.seed).schedule.filter((e) => e.day >= from));

      // Guided runs show the news ticker at once, without a note or a dot; a run still on its tour on day 0 gets it
      // on day 150 like a new game.
      const g = v4.guidance;
      if (g === null) expect(v5.guidance).toBeNull();
      else if (g.tourPending) expect(v5.guidance).toEqual(g);
      else expect(v5.guidance).toEqual({ ...g, revealed: [...g.revealed, 'news'] });

      expect(v5.shipments).toEqual(v5Shipments(v4.shipments));
      expect(v5.tasks).toEqual(v5Tasks(v4.tasks));
      expect(v5.employees).toEqual(v7Employees(v6Capacity(v4.employees), v4.seed));
      expect(v5.hiring).toEqual(v7Hiring(v6Hiring(v4.hiring), v4.seed));
      expect(v5.stats).toEqual(v6Stats(v4.stats));
      expect(v5.yearReports).toEqual(v7Reports(v4.yearReports));
      const { events: _e, guidance: _g, shipments: _s, tasks: _t, employees: _em, hiring: _h, stats: _st, version: _v,
        yearReports: _r, ...rest } = v5;
      const { guidance: _g4, shipments: _s4, tasks: _t4, employees: _em4, hiring: _h4, stats: _st4, version: _v4,
        yearReports: _r4, ...rest4 } = v4;
      expect(rest).toEqual(rest4);
    });

    it('covers the guided v4 saves: one on its tour, one with parts revealed', () => {
      const guided = v4Saves.map(([, v4]) => v4.guidance).filter((g) => g !== null);
      expect(guided.some((g) => g.tourPending)).toBe(true);
      expect(guided.some((g) => !g.tourPending && g.revealed.length > 0)).toBe(true);
    });

    it('a v4 save from before day 150 gets its first event no earlier than day 180', () => {
      const [, v4] = v4Saves.find(([name]) => name === 'day-0040-staff-hired.json')!;
      expect(migrated(v4).events).toEqual({ ...drawSchedule(v4.seed, 180), live: [], news: [], tipShown: false });
    });

    it.each([
      ...v1Saves.map(([name, raw]) => [`v1/${name}`, raw] as const),
      ...v2Saves.map(([name, raw]) => [`v2/${name}`, raw] as const),
      ...v3Saves.map(([name, raw]) => [`v3/${name}`, raw] as const),
    ])('v1 to v3 saves still reach v7 (%s)', (_name, old) => {
      const steps = [1, 2, 3, 4, 5, 6].map((n) => vi.spyOn(migrations, n));
      try {
        const v7 = migrated(old);
        steps.forEach((step, i) => expect(step).toHaveBeenCalledTimes(i + 1 >= old.version ? 1 : 0));
        expect(steps[3].mock.calls[0][0].version).toBe(4);
        expect(steps[4].mock.calls[0][0].version).toBe(5);
        expect(steps[5].mock.calls[0][0].version).toBe(6);
        expect(v7.version).toBe(7);
        expect(v7.guidance).toBeNull();
        expect(v7.events.schedule[0].day).toBeGreaterThanOrEqual(Math.max(old.day + 30, B.events.firstDay));
        expect(isValidSave(v7)).toBe(true);
        expect(v7.rngState).toBe(old.rngState);
      } finally {
        steps.forEach((step) => step.mockRestore());
      }
    });
  });

  describe('version 5 to 6', () => {
    const [, hiringOpen] = v5Saves.find(([name]) => name === 'day-0150-hiring-open.json')!;

    it('the version-5 save with a job ad open and tasks in hand has what this step changes', () => {
      expect(hiringOpen.version).toBe(5);
      expect(hiringOpen.employees.some((e: SaveRecord) => e.isOwner)).toBe(true);
      expect(hiringOpen.employees.length).toBeGreaterThan(1);
      expect(hiringOpen.hiring.candidates.length).toBeGreaterThan(0);
      expect(hiringOpen.tasks.length).toBeGreaterThan(0);
      expect(hiringOpen.stats.delivered.length).toBeGreaterThan(0);
    });

    it("doubles everyone's capacity once, the owner's and the open job ad's candidates' too, and counts every old delivery as sold", () => {
      // The step alone: loading goes on to version 7 (checked in 'version 6 to 7').
      const v6 = migrations[5](structuredClone(hiringOpen)) as SaveRecord;

      expect(v6.employees).toEqual(
        hiringOpen.employees.map((e: SaveRecord) => ({ ...e, capacity: e.capacity * 2 })),
      );
      const owner = v6.employees.find((e: SaveRecord) => e.isOwner);
      expect(owner.capacity).toBe(hiringOpen.employees.find((e: SaveRecord) => e.isOwner).capacity * 2);
      expect(v6.hiring).toEqual({
        ...hiringOpen.hiring,
        candidates: hiringOpen.hiring.candidates.map((c: SaveRecord) => ({ ...c, capacity: c.capacity * 2 })),
      });
      expect(v6.stats).toEqual({
        ...hiringOpen.stats,
        delivered: hiringOpen.stats.delivered.map((d: SaveRecord) => ({ ...d, sold: d.count })),
      });

      // Tasks and shipments keep their old size; nothing else changes.
      expect(v6.tasks).toEqual(hiringOpen.tasks);
      expect(v6.shipments).toEqual(hiringOpen.shipments);
      const { employees: _e, hiring: _h, stats: _s, ...rest } = v6;
      const { employees: _e5, hiring: _h5, stats: _s5, ...rest5 } = hiringOpen;
      expect(rest).toEqual(rest5);

      const loaded = migrated(hiringOpen);
      expect(loaded.version).toBe(7);
      expect(isValidSave(loaded)).toBe(true);
    });

    it('a version-6 save is never doubled again: migrating the result changes nothing', () => {
      const v6 = migrated(hiringOpen);
      expect(migrated(v6)).toEqual(v6);
    });

    it('leaves the save it is given alone', () => {
      const before = structuredClone(hiringOpen);
      migrations[5](hiringOpen);
      expect(hiringOpen).toEqual(before);
    });

    it.each(v5Saves)('v5 → v6 loads and stays valid (%s)', (_name, v5) => {
      const v6 = migrated(v5);
      expect(v6.version).toBe(7);
      expect(isValidSave(v6)).toBe(true);
      expect(v6.rngState).toBe(v5.rngState);
    });

    it.each([
      ...v1Saves.map(([name, raw]) => [`v1/${name}`, raw] as const),
      ...v4Saves.map(([name, raw]) => [`v4/${name}`, raw] as const),
    ])('an older save doubles capacity exactly once, at step 5 (%s)', (_name, old) => {
      const step = vi.spyOn(migrations, 5);
      try {
        const v6 = migrated(old);
        expect(step).toHaveBeenCalledTimes(1);
        expect(v6.employees.map((e: SaveRecord) => e.capacity)).toEqual(
          old.employees.map((e: SaveRecord) => e.capacity * 2),
        );
        expect(isValidSave(v6)).toBe(true);
      } finally {
        step.mockRestore();
      }
    });

    it('validation refuses a version-6 save whose delivery entry has no sold count, or one that does not fit it', () => {
      const v6 = migrated(hiringOpen);
      const withEntry = (entry: SaveRecord) => ({ ...v6, stats: { ...v6.stats, delivered: [entry] } });
      expect(isValidSave(withEntry({ day: 140, count: 3, sold: 0 }))).toBe(true);
      expect(isValidSave(withEntry({ day: 140, count: 3, sold: 3 }))).toBe(true);
      expect(isValidSave(withEntry({ day: 140, count: 3 }))).toBe(false);
      expect(isValidSave(withEntry({ day: 140, count: 3, sold: 4 }))).toBe(false);
      expect(isValidSave(withEntry({ day: 140, count: 3, sold: -1 }))).toBe(false);
      expect(isValidSave(withEntry({ day: 140, count: 3, sold: 1.5 }))).toBe(false);
      expect(isValidSave(withEntry({ day: 140, count: 3, sold: '1' }))).toBe(false);
    });

    it('validation refuses a version-6 save whose delivery count is not a whole number from 0 up', () => {
      const v6 = migrated(hiringOpen);
      const withEntry = (entry: SaveRecord) => ({ ...v6, stats: { ...v6.stats, delivered: [entry] } });
      expect(isValidSave(withEntry({ day: 140, count: 3, sold: 2 }))).toBe(true);
      expect(isValidSave(withEntry({ day: 140, count: 0, sold: 0 }))).toBe(true);
      expect(isValidSave(withEntry({ day: 140, count: Number.MAX_VALUE, sold: 0 }))).toBe(false);
      expect(isValidSave(withEntry({ day: 140, count: 2 ** 53, sold: 0 }))).toBe(false);
      expect(isValidSave(withEntry({ day: 140, count: -1, sold: 0 }))).toBe(false);
      expect(isValidSave(withEntry({ day: 140, count: 2.5, sold: 2 }))).toBe(false);
    });

    it.each([
      ['huge', Number.MAX_VALUE],
      ['past the safe integers', 2 ** 53],
      ['negative', -1],
      ['fractional', 2.5],
    ])('a version-5 save with a %s delivery count is refused once it reaches version 6', (_name, count) => {
      const v5 = structuredClone(hiringOpen);
      v5.stats.delivered[0].count = count;
      const v6 = migrated(v5);
      expect(v6.stats.delivered[0]).toMatchObject({ count, sold: count });
      expect(isValidSave(v6)).toBe(false);
    });
  });

  describe('version 6 to 7', () => {
    const v6Named = (name: string) => v6Saves.find(([n]) => n === name)![1];
    const hiringOpen = v6Named('day-0150-hiring-open.json');
    const yearEnd = v6Named('day-0360-year-end.json');

    it('the version-6 saves have what this step changes: staff, an open job ad and a year report', () => {
      expect(hiringOpen.version).toBe(6);
      expect(hiringOpen.employees.filter((e: SaveRecord) => !e.isOwner).length).toBeGreaterThan(0);
      expect(hiringOpen.hiring.candidates.length).toBeGreaterThan(0);
      expect(yearEnd.yearReports.length).toBeGreaterThan(0);
    });

    it.each(v6Saves)(
      'gives each employee a potential from their id, nothing earned and the salary they have, and nothing else (%s)',
      (_name, v6) => {
        const v7 = migrated(v6);
        expect(v7.version).toBe(7);
        expect(isValidSave(v7)).toBe(true);
        expect(v7.rngState).toBe(v6.rngState);

        expect(v7.employees).toEqual(
          v6.employees.map((e: SaveRecord) => ({
            ...e,
            potential: e.isOwner ? 0 : potentialOf(v6.seed, e.id),
            stars: 0,
            workedDays: 0,
            starDay: null,
            hiredSalary: e.salary,
            raiseStars: 0,
          })),
        );
        expect(v7.hiring).toEqual(
          v6.hiring === null
            ? null
            : {
                ...v6.hiring,
                candidates: v6.hiring.candidates.map((c: SaveRecord) => ({
                  ...c,
                  potential: potentialOf(v6.seed, c.candidateId),
                })),
              },
        );
        expect(v7.yearReports).toEqual(v6.yearReports.map((r: SaveRecord) => ({ ...r, raises: null })));

        const { employees: _e, hiring: _h, yearReports: _r, version: _v, ...rest } = v7;
        const { employees: _e6, hiring: _h6, yearReports: _r6, version: _v6, ...rest6 } = v6;
        expect(rest).toEqual(rest6);
      },
    );

    it('every employee but the owner gets 1 to 5 stars to earn', () => {
      const v7 = migrated(v6Named('day-2000-late-game.json'));
      const staff = v7.employees.filter((e: SaveRecord) => !e.isOwner);
      expect(staff.length).toBeGreaterThan(5);
      for (const e of staff) expect([1, 2, 3, 4, 5]).toContain(e.potential);
      expect(v7.employees.find((e: SaveRecord) => e.isOwner).potential).toBe(0);
    });

    it('loading the same save twice gives the same potentials', () => {
      const once = migrated(hiringOpen);
      const twice = migrated(hiringOpen);
      const potentials = (s: SaveRecord) => s.employees.map((e: SaveRecord) => e.potential);
      expect(potentials(twice)).toEqual(potentials(once));
      expect(twice.hiring.candidates.map((c: SaveRecord) => c.potential)).toEqual(
        once.hiring.candidates.map((c: SaveRecord) => c.potential),
      );
    });

    it('a version-7 save is never given new potentials: migrating the result changes nothing', () => {
      const v7 = migrated(hiringOpen);
      expect(migrated(v7)).toEqual(v7);
    });

    it('leaves the save it is given alone', () => {
      const before = structuredClone(yearEnd);
      migrations[6](yearEnd);
      expect(yearEnd).toEqual(before);
    });

    it.each([
      ...v1Saves.map(([name, raw]) => [`v1/${name}`, raw] as const),
      ...v5Saves.map(([name, raw]) => [`v5/${name}`, raw] as const),
    ])('an older save gets its potentials once, at step 6 (%s)', (_name, old) => {
      const step = vi.spyOn(migrations, 6);
      try {
        const v7 = migrated(old);
        expect(step).toHaveBeenCalledTimes(1);
        expect(v7.version).toBe(7);
        expect(v7.employees.map((e: SaveRecord) => e.potential)).toEqual(
          old.employees.map((e: SaveRecord) => (e.isOwner ? 0 : potentialOf(old.seed, e.id))),
        );
        expect(isValidSave(v7)).toBe(true);
      } finally {
        step.mockRestore();
      }
    });

    it('a save with a malformed seed is left for validation to reject', () => {
      const v6 = { ...structuredClone(hiringOpen), seed: 'one' };
      const v7 = migrated(v6);
      expect(v7.employees[1]).not.toHaveProperty('potential');
      expect(v7.hiring.candidates[0]).not.toHaveProperty('potential');
      expect(isValidSave(v7)).toBe(false);
    });

    describe('validation', () => {
      const v7 = () => migrated(hiringOpen);
      const withStaff = (patch: SaveRecord) => {
        const s = v7();
        s.employees[1] = { ...s.employees[1], ...patch };
        return s;
      };
      const withCandidate = (patch: SaveRecord) => {
        const s = v7();
        s.hiring.candidates[0] = { ...s.hiring.candidates[0], ...patch };
        return s;
      };

      it('accepts a person with some stars earned, up to their potential, and a star day', () => {
        const grown = { potential: 3, stars: 2, raiseStars: 1, workedDays: 400, starDay: 140 };
        expect(isValidSave(withStaff(grown))).toBe(true);
        const full = { potential: 5, stars: 5, raiseStars: 5, workedDays: 1300, starDay: 1300 };
        expect(isValidSave(withStaff(full))).toBe(true);
      });

      it('refuses more stars than the potential allows', () => {
        expect(isValidSave(withStaff({ potential: 2, stars: 3 }))).toBe(false);
      });

      // The year-end raise pays for the stars earned since the last one: more counted than held would be a pay cut.
      it('refuses more stars counted at the last year end than the person holds', () => {
        expect(isValidSave(withStaff({ potential: 3, stars: 0, raiseStars: 1 }))).toBe(false);
        expect(isValidSave(withStaff({ potential: 3, stars: 2, raiseStars: 2 }))).toBe(true);
      });

      it.each<[string, SaveRecord]>([
        ['a potential over 5', { potential: 6 }],
        ['a negative potential', { potential: -1 }],
        ['a fractional potential', { potential: 2.5 }],
        ['no potential', { potential: undefined }],
        ['fractional stars', { potential: 3, stars: 1.5 }],
        ['negative stars', { stars: -1 }],
        ['text worked days', { workedDays: '3' }],
        ['negative worked days', { workedDays: -1 }],
        ['an undefined star day', { starDay: undefined }],
        ['no hired salary', { hiredSalary: undefined }],
        ['fractional raise stars', { raiseStars: 0.5 }],
      ])('refuses an employee with %s', (_name, patch) => {
        expect(isValidSave(withStaff(patch))).toBe(false);
      });

      it.each<[string, SaveRecord]>([
        ['no potential', { potential: undefined }],
        ['a potential over 5', { potential: 6 }],
        ['a fractional potential', { potential: 1.5 }],
      ])('refuses a candidate with %s', (_name, patch) => {
        expect(isValidSave(withCandidate(patch))).toBe(false);
      });

      it("accepts a year report's raises, or none, and refuses them half made", () => {
        const s = migrated(yearEnd);
        const withRaises = (raises: unknown) => ({ ...s, yearReports: [{ ...s.yearReports[0], raises }] });
        expect(isValidSave(withRaises(null))).toBe(true);
        expect(isValidSave(withRaises({ total: 4200, topName: 'Nora', topOfficeId: 'o1', topAmount: 600 }))).toBe(true);
        expect(isValidSave(withRaises({ total: 4200, topName: 'Nora', topAmount: 600 }))).toBe(false);
        expect(isValidSave(withRaises(undefined))).toBe(false);
      });
    });
  });

  describe('version 3 links', () => {
    const sub = (productId: string, endDay: number | null = null, replaces: string | null = null) => ({
      productId, startDay: 0, endDay, replaces,
    });
    const at = (day: number, patch: SaveRecord) => ({ ...asJson(newGame()), day, ...patch });

    it('validation refuses two open FMS, an open AI with no GoFreight parent, an upgrade at an unknown office, and a news pause with no card', () => {
      expect(isValidSave(at(10, {}))).toBe(true);

      // Two open FMS, also while one has renewal off and runs to its anniversary; one ended today is not open.
      expect(isValidSave(at(10, { subscriptions: [sub('legacyFms'), sub('gofreightFms')] }))).toBe(false);
      expect(isValidSave(at(10, { subscriptions: [sub('legacyFms', 360), sub('gofreightFms')] }))).toBe(false);
      expect(isValidSave(at(10, { subscriptions: [sub('legacyFms', 10), sub('gofreightFms', null, 'legacyFms')] }))).toBe(true);
      expect(isValidSave(at(10, { subscriptions: [sub('monolithFms'), sub('rateBinderRms')] }))).toBe(true);

      // An open AI needs an open GoFreight FMS or RMS; a rival FMS or an ended GoFreight one doesn't count.
      expect(isValidSave(at(10, { subscriptions: [sub('gofreightAi')] }))).toBe(false);
      expect(isValidSave(at(10, { subscriptions: [sub('legacyFms'), sub('gofreightAi')] }))).toBe(false);
      expect(isValidSave(at(10, { subscriptions: [sub('gofreightFms', 10), sub('gofreightAi')] }))).toBe(false);
      expect(isValidSave(at(10, { subscriptions: [sub('gofreightRms'), sub('gofreightAi')] }))).toBe(true);
      expect(isValidSave(at(10, { subscriptions: [sub('gofreightFms', 10), sub('gofreightAi', 10)] }))).toBe(true);

      // An office upgrade is at one of the player's offices; a company one is company-wide (null).
      const upgrade = (upgradeId: string, officeId: string | null) =>
        ({ upgradeId, officeId, level: 1, startDay: 3, endDay: null });
      expect(isValidSave(at(10, { upgrades: [upgrade('espresso', 'o99')] }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [upgrade('espresso', 'o1'), upgrade('standingDesk', null)] }))).toBe(true);

      // The news pause is held only while a card is waiting.
      const card = { kind: 'launch', productId: 'gofreightFms', form: 'news', params: {} };
      expect(isValidSave(at(10, { pauseReasons: ['news'] }))).toBe(false);
      expect(isValidSave(at(10, { pauseReasons: ['news'], cards: [card] }))).toBe(true);
      expect(isValidSave(at(10, { cards: [{ kind: 'away', productIds: ['gofreightFms', 'gofreightRms'] }] }))).toBe(true);
    });

    const owned = (upgradeId: string, officeId: string | null, level = 1, endDay: number | null = null) =>
      ({ upgradeId, officeId, level, startDay: 3, endDay });

    it('a save with an upgrade level beyond its levels is refused', () => {
      expect(isValidSave(at(10, { upgrades: [owned('espresso', 'o1', 1)] }))).toBe(true);
      for (const level of [2, 0, -1, 1.5]) {
        expect(isValidSave(at(10, { upgrades: [owned('espresso', 'o1', level)] }))).toBe(false);
      }
      const track = [1, 2, 3].map((level) => owned('officeEquipment', 'o1', level));
      expect(isValidSave(at(10, { upgrades: track }))).toBe(true);
      expect(isValidSave(at(10, { upgrades: [...track, owned('officeEquipment', 'o1', 4)] }))).toBe(false);
    });

    it('a save with an upgrade in the wrong place is refused', () => {
      // Office and header items need an office; company and hiring items take none.
      expect(isValidSave(at(10, { upgrades: [owned('espresso', null)] }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [owned('printer', null)] }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [owned('standingDesk', 'o1')] }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [owned('recruiter', 'o1')] }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [owned('overtime', 'o1')] }))).toBe(false);
      expect(isValidSave(at(10, {
        upgrades: [owned('printer', 'o1'), owned('recruiter', null), owned('overtime', null)],
      }))).toBe(true);
    });

    it('a save with a duplicate single item is refused', () => {
      expect(isValidSave(at(10, { upgrades: [owned('espresso', 'o1'), owned('espresso', 'o1')] }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [owned('standingDesk', null), owned('standingDesk', null)] }))).toBe(false);
      // A track holds each level once; a policy is on at most once, but may have been on before.
      expect(isValidSave(at(10, {
        upgrades: [owned('officeEquipment', 'o1', 1), owned('officeEquipment', 'o1', 1)],
      }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [owned('overtime', null), owned('overtime', null)] }))).toBe(false);
      expect(isValidSave(at(10, { upgrades: [owned('overtime', null, 1, 5), owned('overtime', null)] }))).toBe(true);
      // A timed item can be bought again once it ran out.
      expect(isValidSave(at(10, { upgrades: [owned('tradeShow', 'o1'), owned('tradeShow', 'o1')] }))).toBe(true);
    });
  });

  describe('version 4 guidance', () => {
    const at = (day: number, patch: SaveRecord) => ({ ...asJson(newGame()), day, ...patch });
    const guidance = (tourPending: boolean, revealed: string[], fresh: string[] = []) => ({ tourPending, revealed, fresh });
    const note = (part: string) => ({ kind: 'note', part });

    it('validation accepts guidance off, a pending tour on day 0, and revealed parts with their dots and notes', () => {
      expect(isValidSave(at(0, { guidance: null }))).toBe(true);
      expect(isValidSave(at(0, { guidance: guidance(true, []) }))).toBe(true);
      expect(isValidSave(at(60, { guidance: guidance(false, []) }))).toBe(true);
      expect(isValidSave(at(60, {
        guidance: guidance(false, ['deptUpgrades'], ['deptUpgrades']),
        cards: [note('deptUpgrades')],
        pauseReasons: ['news'],
      }))).toBe(true);
      expect(isValidSave(at(400, {
        guidance: guidance(false, ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'software'], ['software']),
      }))).toBe(true);
    });

    it('validation refuses a pending tour after day 0, a part listed twice, a new dot on a hidden part, and a note card for a hidden part or with guidance off', () => {
      // A pending tour: only on day 0, with nothing revealed yet.
      expect(isValidSave(at(1, { guidance: guidance(true, []) }))).toBe(false);
      expect(isValidSave(at(0, { guidance: guidance(true, ['software']) }))).toBe(false);
      // Each part at most once in either list.
      expect(isValidSave(at(60, { guidance: guidance(false, ['deptUpgrades', 'deptUpgrades']) }))).toBe(false);
      expect(isValidSave(at(60, { guidance: guidance(false, ['deptUpgrades'], ['deptUpgrades', 'deptUpgrades']) }))).toBe(false);
      // A new dot only on a revealed part.
      expect(isValidSave(at(60, { guidance: guidance(false, ['deptUpgrades'], ['software']) }))).toBe(false);
      // A note card only with guidance on, for a revealed part.
      expect(isValidSave(at(60, { guidance: guidance(false, ['deptUpgrades']), cards: [note('software')] }))).toBe(false);
      expect(isValidSave(at(60, { guidance: null, cards: [note('deptUpgrades')] }))).toBe(false);
    });

    it.each<[string, unknown]>([
      ['a missing guidance', undefined],
      ['an unknown part', { tourPending: false, revealed: ['map'], fresh: [] }],
      ['a text tourPending', { tourPending: 'yes', revealed: [], fresh: [] }],
      ['no fresh list', { tourPending: false, revealed: [] }],
    ])('validation refuses %s', (_name, value) => {
      const s: SaveRecord = at(60, {});
      if (value === undefined) delete s.guidance;
      else s.guidance = value;
      expect(isValidSave(s)).toBe(false);
    });

    it('validation refuses a note card for an unknown part', () => {
      expect(isValidSave(at(60, { guidance: guidance(false, ['deptUpgrades']), cards: [note('map')] }))).toBe(false);
    });

    it('validation accepts the reading-a-candidate note (part `potential`) as shown and queued, never with a new dot', () => {
      expect(isValidSave(at(60, {
        guidance: guidance(false, ['potential']),
        cards: [note('potential')],
        pauseReasons: ['news'],
      }))).toBe(true);
      expect(isValidSave(at(60, { guidance: guidance(false, ['potential'], ['potential']) }))).toBe(false);
      expect(isValidSave(at(60, { guidance: guidance(false, []), cards: [note('potential')] }))).toBe(false);
    });
  });

  describe('version 5 events', () => {
    const base = asJson(createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true }));
    const agentId = base.agents[0].id;
    const shipment = (over: SaveRecord = {}) => ({
      id: 'sh1', kind: 'handling', customerId: null, sellingOfficeId: null, direction: 'export',
      fromPortId: 'TPE', toPortId: 'RTM', origin: { kind: 'office', officeId: 'o1' },
      destination: { kind: 'agent', agentId }, status: 'atSea', margin: 0, agentShare: 0, localCharges: 300,
      chargesPaid: false, departDay: 200, arriveDay: 230, agentReadyDay: null, arrived: false, paid: false,
      arrivalDone: false, voyage: null, readyDay: null, ...over,
    });
    const task = (over: SaveRecord = {}) => ({
      id: 't1', kind: 'incident', officeId: 'o1', dept: 'ops', shipmentId: 'sh1', workload: 2, progress: 0,
      minDuration: 3, createdDay: 210, deadline: 218, assigneeId: null, late: false,
      what: { key: 'ev.pirates.name' }, ...over,
    });
    const hold = { since: 210, fromKm: 8000, atKm: 8200, until: 220, place: 'aden', eventId: 'v1' };
    const voyage = (over: SaveRecord = {}) => ({
      path: ['TPE', [12.5, 45], 'RTM'], speed: 600, dueDay: 230, hold: null, waited: [], causes: [], ...over,
    });
    const live = (over: SaveRecord = {}) => ({
      id: 'v1', event: 'pirates', announcedDay: 210, startDay: 210, endDay: 220, turnDay: null, twist: null,
      gate: null, waters: 'aden', portIds: [], shipmentIds: ['sh1'], ship: 'Plucky Tern', carrier: null, form: 1, late: 10,
      card: { head: { key: 'ev.pirates.name' }, body: { key: 'ev.pirates.name' }, you: { key: 'ev.pirates.name' } },
      ...over,
    });
    const events = (over: SaveRecord = {}) => ({ ...base.events, schedule: [], ...over });
    /** A save on `day` with one handling shipment and `patch` on top. */
    const at = (day: number, patch: SaveRecord = {}) =>
      ({ ...base, day, shipments: [shipment()], events: events(), ...patch });

    it('validation accepts events off, a live event on a ship held at sea with its incident task, a ship ready in a closed port and an event card', () => {
      expect(isValidSave(at(215, { events: null }))).toBe(true);
      expect(isValidSave(at(215, {
        shipments: [shipment({ voyage: voyage({ hold, waited: ['aden'], causes: ['pirates'] }) })],
        tasks: [task()],
        events: events({
          live: [live()],
          // A live event's line, the last line of one that has ended, and a launch.
          news: [
            { day: 210, untilDay: 220, msg: { key: 'ev.pirates.name' }, eventId: 'v1' },
            { day: 209, untilDay: 213, msg: { key: 'news.over', params: { event: 'strike' } }, eventId: 'v0' },
            { day: 205, untilDay: 214, msg: { key: 'card.news.gofreightFms' }, eventId: null },
          ],
          schedule: [{ event: 'strike', day: 240 }],
          tipShown: true,
        }),
        cards: [{
          kind: 'event', event: 'pirates', head: { key: 'ev.pirates.name' }, body: { key: 'ev.pirates.name' },
          you: { key: 'ev.pirates.name' }, tip: false,
        }],
        pauseReasons: ['news'],
      }))).toBe(true);
      expect(isValidSave(at(215, { shipments: [shipment({ status: 'origin', departDay: null, readyDay: 214 })] }))).toBe(true);
      // A tariff with its twist, a turning point and its ports and gate fields left empty.
      expect(isValidSave(at(215, {
        events: events({ live: [live({ event: 'tariff', turnDay: 240, twist: { kind: 'paused', day: 300 },
          waters: null, shipmentIds: [], ship: null, form: 2, late: null })] }),
      }))).toBe(true);
    });

    it('validation refuses a live event naming a shipment that is not there, and two live events with one id', () => {
      expect(isValidSave(at(215, { events: events({ live: [live({ shipmentIds: ['sh9'] })] }) }))).toBe(false);
      expect(isValidSave(at(215, { events: events({ live: [live(), live()] }) }))).toBe(false);
      expect(isValidSave(at(215, { events: events({ live: [live(), live({ id: 'v2' })] }) }))).toBe(true);
    });

    it("validation refuses a live event without its card's three messages", () => {
      const words = { head: { key: 'ev.pirates.name' }, body: { key: 'ev.pirates.name' }, you: { key: 'ev.pirates.name' } };
      expect(isValidSave(at(215, { events: events({ live: [live({ card: undefined })] }) }))).toBe(false);
      expect(isValidSave(at(215, { events: events({ live: [live({ card: null })] }) }))).toBe(false);
      for (const part of ['head', 'body', 'you'] as const) {
        const card: SaveRecord = { ...words };
        delete card[part];
        expect(isValidSave(at(215, { events: events({ live: [live({ card })] }) })), part).toBe(false);
        expect(isValidSave(at(215, { events: events({ live: [live({ card: { ...words, [part]: 'ev.pirates.name' } })] }) })), part)
          .toBe(false);
      }
    });

    it('validation refuses a news line without its event id, or with one that is not a string', () => {
      const line = { day: 210, untilDay: 220, msg: { key: 'ev.pirates.name' } };
      for (const eventId of [undefined, 7, false]) {
        expect(isValidSave(at(215, { events: events({ news: [{ ...line, eventId }] }) })), String(eventId)).toBe(false);
      }
      expect(isValidSave(at(215, { events: events({ news: [line] }) }))).toBe(false);
    });

    it('validation refuses a hold on a ship that is not at sea', () => {
      expect(isValidSave(at(215, { shipments: [shipment({ voyage: voyage({ hold }) })] }))).toBe(true);
      for (const status of ['origin', 'destination', 'done']) {
        expect(isValidSave(at(215, { shipments: [shipment({ status, voyage: voyage({ hold }) })] })), status).toBe(false);
      }
      expect(isValidSave(at(215, { shipments: [shipment({ status: 'destination', voyage: voyage() })] }))).toBe(true);
    });

    it('validation refuses a ready day on a shipment that is not at its origin', () => {
      for (const status of ['quoting', 'atSea', 'destination', 'done']) {
        expect(isValidSave(at(215, { shipments: [shipment({ status, readyDay: 214 })] })), status).toBe(false);
      }
    });

    it('validation refuses an incident task with no headline, and a headline on any other task', () => {
      expect(isValidSave(at(215, { tasks: [task({ what: null })] }))).toBe(false);
      expect(isValidSave(at(215, { tasks: [task({ kind: 'arrival' })] }))).toBe(false);
      expect(isValidSave(at(215, { tasks: [task({ kind: 'arrival', what: null })] }))).toBe(true);
    });

    it('validation refuses schedule days out of order or already past; pirates may wait up to 10 days for a ship', () => {
      const sched = (...entries: [string, number][]) => events({ schedule: entries.map(([event, day]) => ({ event, day })) });
      expect(isValidSave(at(215, { events: sched(['strike', 216], ['fuel', 240]) }))).toBe(true);
      expect(isValidSave(at(215, { events: sched(['fuel', 240], ['strike', 216]) }))).toBe(false);
      expect(isValidSave(at(215, { events: sched(['strike', 240], ['fuel', 240]) }))).toBe(false);
      expect(isValidSave(at(215, { events: sched(['strike', 215]) }))).toBe(false);
      // Pirates waiting for one of the player's ships in their waters: day 206 is the ninth day of the wait.
      expect(isValidSave(at(215, { events: sched(['pirates', 206], ['fuel', 240]) }))).toBe(true);
      expect(isValidSave(at(215, { events: sched(['pirates', 205], ['fuel', 240]) }))).toBe(false);
    });

    it.each<[string, (s: SaveRecord) => void]>([
      ['a missing events field', (s) => delete s.events],
      ['an unknown event in the schedule', (s) => (s.events.schedule = [{ event: 'meteor', day: 300 }])],
      ['events with no news list', (s) => delete s.events.news],
      ['a live event in a third form', (s) => (s.events.live = [live({ form: 3 })])],
      ['a live event at an unknown gate', (s) => (s.events.live = [live({ gate: 'kiel' })])],
      ['a live event with an unknown twist', (s) => (s.events.live = [live({ twist: { kind: 'doubled', day: 300 } })])],
      ['a ship event with no delay', (s) => (s.events.live = [live({ late: null })])],
      ['a ship event with no delay field', (s) => (s.events.live = [(({ late: _l, ...e }) => e)(live())])],
      ['a bankruptcy with one delay for its ships', (s) => (s.events.live = [live({ event: 'bankrupt', waters: null,
        carrier: 'Blue Gull Lines' })])],
      ['a shipment with no voyage field', (s) => delete s.shipments[0].voyage],
      ['a shipment with no ready day field', (s) => delete s.shipments[0].readyDay],
      ['a voyage with a malformed point', (s) => (s.shipments[0].voyage = voyage({ path: ['TPE', [12.5]] }))],
      ['a voyage late for an unknown cause', (s) => (s.shipments[0].voyage = voyage({ causes: ['meteor'] }))],
      ['a hold with no last day', (s) => (s.shipments[0].voyage = voyage({ hold: { ...hold, until: undefined } }))],
      ['a task with no headline field', (s) => (s.tasks = [(({ what: _w, ...t }) => t)(task({ kind: 'arrival' }))])],
      ['an event card for an unknown event', (s) => (s.cards = [{ kind: 'event', event: 'meteor', head: { key: 'a' },
        body: { key: 'a' }, you: { key: 'a' }, tip: false }])],
    ])('validation refuses %s', (_name, spoil) => {
      const s = structuredClone(at(215, { tasks: [task({ kind: 'arrival', what: null })] }));
      expect(isValidSave(s)).toBe(true);
      spoil(s);
      expect(isValidSave(s)).toBe(false);
    });
  });
});
