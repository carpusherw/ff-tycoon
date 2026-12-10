import { B } from '../rules/balance';
import { deliveredSince } from '../rules/chain';
import { nextDayEffects } from '../rules/effects';
import { cashFlowPerMonth, revenueSince } from '../rules/money';
import { AGENT_NAMES } from '../rules/names';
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

/** What `migrateSave` makes of `raw`, which must succeed. */
function migrated(raw: unknown): SaveRecord {
  const result = migrateSave(structuredClone(raw));
  if (!result.ok) throw new Error(result.reason);
  return result.state as SaveRecord;
}

describe('migrateSave', () => {
  it('the current version is 4, a new game has it, and versions 1 to 3 have an upgrade step', () => {
    expect(CURRENT_SAVE_VERSION).toBe(4);
    expect(newGame().version).toBe(CURRENT_SAVE_VERSION);
    expect(Object.keys(migrations)).toEqual(['1', '2', '3']);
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

  it('a save claiming version 5 is refused as newer', () => {
    expect(migrateSave({ ...asJson(newGame()), version: 5 })).toEqual({
      ok: false,
      reason: expect.stringMatching(/newer version \(save version 5\)/),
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
      // The version 2 → 3 step gives any session its roll size; validation still rejects the rest of it.
      expect(migrateSave(old)).toEqual({ ok: true, state: { ...migrated(v1NewGame()), hiring: { ...hiring, rollSize: 3 } } });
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
      // The step alone: loading goes on to version 4 (checked in 'v1 and v2 saves still reach v4').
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
      expect(migrated(v1).stats.delivered).toEqual([
        { day: 4, count: 3 },
        { day: 9, count: 1 },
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
      // Loading goes on to version 4, whose step only adds `guidance`.
      const v3 = migrated(v2);
      expect(v3.version).toBe(4);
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
      expect(v3.yearReports).toEqual(v2.yearReports.map((r: SaveRecord) => ({ ...r, software: 0, upgrades: 0 })));
      expect(v3.hiring).toEqual(v2.hiring === null ? null : { ...v2.hiring, rollSize: 3 });
      for (const key of ['shipments', 'tasks', 'cash', 'day', 'rngState', 'nextId', 'seed', 'mode', 'offices', 'agents', 'employees', 'customers', 'log', 'stats', 'yearStart', 'ended']) {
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

      // The player reads it; FMS and RMS never get a launch card of their own. AI gets one on its launch day.
      dismissCard(v3);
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
      expect(v3.hiring).toEqual({ ...v2.hiring, rollSize: 3 });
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
        expect(s.version).toBe(4);
        expect(s.guidance).toBeNull();
        expect(isValidSave(s)).toBe(true);
        expect(s.rngState).toBe((raw as SaveRecord).rngState);
      }
    });

    it.each(v3Saves)('v3 → v4 adds guidance and nothing else (%s)', (_name, v3) => {
      const v4 = migrations[3](structuredClone(v3));
      expect(v4).toEqual({ ...v3, guidance: null });
    });

    it.each([
      ...v1Saves.map(([name, raw]) => [`v1/${name}`, raw] as const),
      ...v2Saves.map(([name, raw]) => [`v2/${name}`, raw] as const),
    ])('v1 and v2 saves still reach v4 (%s)', (_name, old) => {
      const steps = [1, 2, 3].map((n) => vi.spyOn(migrations, n));
      try {
        const v4 = migrated(old);
        steps.forEach((step, i) => expect(step).toHaveBeenCalledTimes(i + 1 >= old.version ? 1 : 0));
        expect(steps[2].mock.calls[0][0].version).toBe(3);
        expect(v4.version).toBe(4);
        expect(v4.guidance).toBeNull();
        expect(isValidSave(v4)).toBe(true);
        expect(v4.rngState).toBe(old.rngState);
      } finally {
        steps.forEach((step) => step.mockRestore());
      }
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
  });
});
