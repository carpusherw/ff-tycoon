import { B } from '../rules/balance';
import { nextDayEffects } from '../rules/effects';
import { potentialOf } from '../rules/growth';
import { drawSchedule } from '../rules/marketEvents';
import { AGENT_NAMES } from '../rules/names';
import { createGame } from '../rules/newGame';
import { pruneState } from '../rules/prune';
import { softwareMonthlyCost } from '../rules/software';
import { hireCandidate, startHiring } from '../rules/staff';
import { stepDay } from '../rules/step';
import type { GameState } from '../rules/types';
import lateGameV5 from './__fixtures__/saves/v5/day-2000-late-game.json?raw';
import lateGameV6 from './__fixtures__/saves/v6/day-2000-late-game.json?raw';
import { CURRENT_SAVE_VERSION } from './migrations';
import { COMPRESSED_MARKER, compressText, MAX_TEXT_BYTES } from './compress';
import { packSave } from './pack';
import {
  BACKUP_KEY,
  backupSave,
  clearGame,
  getStorage,
  loadGame,
  loadSettings,
  plainSaveText,
  readSave,
  SAVE_KEY,
  saveGame,
  saveSettings,
  serializeSave,
  SETTINGS_KEY,
  storedSaveText,
} from './persistence';

function fakeStorage(opts: { setItemThrows?: boolean } = {}): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (opts.setItemThrows) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
    clear: () => data.clear(),
  };
}

const newGame = () => createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });

/** `s` as version 1 saved it: no agent names, local charges or expansion figures, and none of version 3's parts. */
function asVersion1(s: GameState): Record<string, any> {
  const old = structuredClone(s) as unknown as Record<string, any>;
  old.version = 1;
  for (const a of old.agents) {
    delete a.name;
    delete a.signedDay;
  }
  for (const sh of old.shipments) {
    delete sh.kind;
    delete sh.localCharges;
    delete sh.chargesPaid;
    delete sh.voyage;
    delete sh.readyDay;
  }
  for (const t of old.tasks) delete t.what;
  delete old.yearTotals.expansion;
  for (const r of old.yearReports) delete r.expansion;
  // Version 1 kept a list of delivery days and one revenue entry per invoice, and M1 had no local charges.
  old.stats.deliveredDays = s.stats.delivered.flatMap((d) => Array<number>(d.count).fill(d.day));
  delete old.stats.delivered;
  if (s.stats.revenue.some((r) => r.charges !== 0)) throw new Error('version 1 had no local charges');
  old.stats.revenue = s.stats.revenue.map((r) => ({ day: r.day, amount: r.invoices }));
  for (const c of old.customers) c.payments = [];
  for (const key of ['subscriptions', 'upgrades', 'cards', 'overheadNoticed', 'overheadRampFrom', 'guidance', 'events']) {
    delete old[key];
  }
  if (old.hiring) delete old.hiring.rollSize;
  for (const e of old.employees) {
    for (const key of ['potential', 'stars', 'workedDays', 'starDay', 'hiredSalary', 'raiseStars']) delete e[key];
  }
  for (const c of old.hiring?.candidates ?? []) delete c.potential;
  for (const r of old.yearReports) delete r.raises;
  for (const totals of [old.yearTotals, ...old.yearReports]) {
    delete totals.software;
    delete totals.upgrades;
  }
  return old;
}

/** `s`'s agents with the names the version 1 → 2 step gives them. */
const namedAsMigrated = (s: GameState) =>
  s.agents.map((a, i) => ({ ...a, name: AGENT_NAMES[i % AGENT_NAMES.length], signedDay: 0 }));

/** A game 120 days in with a hiring session open, so every nested part of the state has data. */
function steppedGame() {
  const s = newGame();
  for (let i = 0; i < 120; i++) stepDay(s);
  expect(startHiring(s, nextDayEffects(s), s.offices[0].id, 'ops')).toEqual({ ok: true });
  expect(s.tasks.length).toBeGreaterThan(0);
  expect(s.shipments.length).toBeGreaterThan(0);
  return s;
}

function yearOneReport() {
  const s = newGame();
  s.cash = 1_000_000;
  for (let i = 0; i < 360; i++) stepDay(s);
  expect(s.yearReports).toHaveLength(1);
  return s.yearReports[0];
}

describe('persistence', () => {
  it('round-trips a game', () => {
    const storage = fakeStorage();
    const s = newGame();
    expect(saveGame(storage, s)).toBe(true);
    expect(loadGame(storage)).toEqual(s);
    clearGame(storage);
    expect(loadGame(storage)).toBeNull();
  });

  it('returns null for corrupt JSON', () => {
    const storage = fakeStorage();
    storage.setItem(SAVE_KEY, '{not json');
    expect(loadGame(storage)).toBeNull();
    storage.setItem(SAVE_KEY, 'null');
    expect(loadGame(storage)).toBeNull();
    storage.setItem(SAVE_KEY, JSON.stringify({ version: 1 }));
    expect(loadGame(storage)).toBeNull();
  });

  it('always saves at the current save version', () => {
    const storage = fakeStorage();
    expect(saveGame(storage, { ...newGame(), version: 0 } as unknown as GameState)).toBe(true);
    expect(JSON.parse(plainSaveText(storage.getItem(SAVE_KEY)!)!).version).toBe(CURRENT_SAVE_VERSION);
  });

  describe('a stored save that cannot be loaded is backed up before anything can overwrite it', () => {
    const newer = () => JSON.stringify({ ...newGame(), version: CURRENT_SAVE_VERSION + 1 });

    it.each<[string, () => string]>([
      ['corrupt JSON', () => '{not json'],
      ['JSON that is not a save', () => 'null'],
      ['a save that fails validation', () => JSON.stringify({ ...newGame(), cash: 'lots' })],
      ['a save made by a newer version', newer],
      ['an old-format hiring session with a null candidate', () =>
        JSON.stringify({ ...newGame(), hiring: { officeId: 'o1', dept: 'ops', candidates: [null] } })],
    ])('%s: the exact raw text is copied to the backup slot', (_name, raw) => {
      const storage = fakeStorage();
      const text = raw();
      storage.setItem(SAVE_KEY, text);
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
      expect(storage.getItem(SAVE_KEY)).toBe(text);
      expect(loadGame(storage)).toBeNull();
    });

    it('keeps only the latest backup', () => {
      const storage = fakeStorage();
      storage.setItem(SAVE_KEY, '{first');
      readSave(storage);
      storage.setItem(SAVE_KEY, '{second');
      readSave(storage);
      expect(storage.getItem(BACKUP_KEY)).toBe('{second');
      expect(storage.length).toBe(2);
    });

    it('a good save or no save writes no backup, and leaves an earlier backup alone', () => {
      const storage = fakeStorage();
      expect(readSave(storage)).toEqual({ kind: 'none' });
      expect(storage.getItem(BACKUP_KEY)).toBeNull();
      storage.setItem(BACKUP_KEY, '{older');
      const s = newGame();
      saveGame(storage, s);
      expect(readSave(storage)).toEqual({ kind: 'loaded', state: s });
      expect(storage.getItem(BACKUP_KEY)).toBe('{older');
    });

    it('reports when the backup could not be written, without throwing', () => {
      const storage = fakeStorage();
      storage.setItem(SAVE_KEY, '{not json');
      storage.setItem = () => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      };
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: false });
      expect(readSave(null)).toEqual({ kind: 'none' });
    });
  });

  it('round-trips a stepped game', () => {
    const storage = fakeStorage();
    const s = steppedGame();
    expect(saveGame(storage, s)).toBe(true);
    expect(loadGame(storage)).toEqual(s);
  });

  describe('the stored lists', () => {
    it('saves shipments, tasks and customers as rows, and loads the game equal', () => {
      const storage = fakeStorage();
      const s = steppedGame();
      expect(s.customers.length).toBeGreaterThan(0);
      expect(saveGame(storage, s)).toBe(true);
      const text = plainSaveText(storage.getItem(SAVE_KEY)!)!;
      expect(text).toBe(serializeSave(s));
      const stored = JSON.parse(text) as Record<string, unknown>;
      for (const key of ['shipments', 'tasks', 'customers']) {
        expect(stored[key], key).toEqual({ keys: expect.any(Array), rows: expect.any(Array) });
      }
      expect(loadGame(storage)).toEqual(s);
    });

    it('a plain save still loads', () => {
      const storage = fakeStorage();
      const s = steppedGame();
      storage.setItem(SAVE_KEY, JSON.stringify({ ...s, version: CURRENT_SAVE_VERSION }));
      expect(loadGame(storage)).toEqual(s);
    });

    it('a stored plain version-5 save still loads', () => {
      const storage = fakeStorage();
      storage.setItem(SAVE_KEY, lateGameV5);
      const s = loadGame(storage);
      expect(s).not.toBeNull();
      expect(s!.shipments.length).toBeGreaterThan(0);
    });

    it('a packed save that fails validation is copied to the backup slot as stored', () => {
      const storage = fakeStorage();
      const text = serializeSave({ ...steppedGame(), cash: 'lots' } as unknown as GameState);
      expect(JSON.parse(text).shipments).toHaveProperty('rows');
      storage.setItem(SAVE_KEY, text);
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
    });

    it('a packed list that is malformed fails validation and is backed up, without throwing', () => {
      const storage = fakeStorage();
      const stored = JSON.parse(serializeSave(steppedGame())) as Record<string, any>;
      stored.tasks.rows[0].pop();
      const text = JSON.stringify(stored);
      storage.setItem(SAVE_KEY, text);
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
    });

    it.each<[string, (stored: Record<string, any>) => void]>([
      ['a key named twice, the second taking the first one\'s place', (stored) => {
        stored.customers.keys.push('name');
        for (const row of stored.customers.rows) row.push('Replaced Trading');
      }],
      ['a property besides keys and rows', (stored) => {
        stored.customers.extra = 1;
      }],
      ['a list with keys and no rows', (stored) => {
        stored.tasks.rows = [];
      }],
    ])('a packed save with %s is unreadable and backed up exactly as stored', (_name, change) => {
      const storage = fakeStorage();
      const stored = JSON.parse(serializeSave(steppedGame())) as Record<string, any>;
      change(stored);
      const text = JSON.stringify(stored);
      storage.setItem(SAVE_KEY, text);
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
      expect(loadGame(storage)).toBeNull();
    });
  });

  describe('the stored save is compressed, and older plain saves still load', () => {
    /** Every character's code below U+0020 or a surrogate. */
    const unsafeChars = (s: string) =>
      [...Array(s.length).keys()].map((i) => s.charCodeAt(i)).filter((c) => c < 0x20 || (c >= 0xd800 && c <= 0xdfff));

    it('a save written by this build is stored compressed and loads', () => {
      const storage = fakeStorage();
      const s = steppedGame();
      expect(saveGame(storage, s)).toBe(true);
      const stored = storage.getItem(SAVE_KEY)!;
      expect(stored[0]).toBe(COMPRESSED_MARKER);
      expect(stored).toBe(storedSaveText(s));
      expect(stored).toBe(compressText(serializeSave(s)));
      expect(plainSaveText(stored)).toBe(serializeSave(s));
      expect(loadGame(storage)).toEqual(s);
    });

    it('a plain save written before this build loads: packed rows, or one object a row', () => {
      const s = steppedGame();
      const packed = fakeStorage();
      packed.setItem(SAVE_KEY, serializeSave(s));
      expect(loadGame(packed)).toEqual(s);
      const plain = fakeStorage();
      plain.setItem(SAVE_KEY, JSON.stringify({ ...s, version: CURRENT_SAVE_VERSION }));
      expect(loadGame(plain)).toEqual(s);
      expect(plainSaveText(serializeSave(s))).toBe(serializeSave(s));
    });

    it('stores no control character and no surrogate', () => {
      const s = steppedGame();
      expect(unsafeChars(storedSaveText(s))).toEqual([]);
    });

    it('stores a ten-year save in a small share of the characters', () => {
      // Measured for #50: the plain text over the stored one was 12–16 for real saves of 0.2–3.3 million characters.
      // Asserted with a margin: 8.
      const late = fakeStorage();
      late.setItem(SAVE_KEY, lateGameV6);
      const s = loadGame(late)!;
      const plain = serializeSave(s);
      expect(plain.length).toBeGreaterThan(200_000);
      expect(storedSaveText(s).length).toBeLessThan(plain.length / 8);
    });

    it.each<[string, (stored: string) => string]>([
      ['cut short', (stored) => stored.slice(0, -5)],
      ['with a character changed', (stored) => stored.slice(0, 100) + (stored[100] === 'A' ? 'B' : 'A') + stored.slice(101)],
      ['with the marker alone', () => COMPRESSED_MARKER],
    ])('a compressed save %s is unreadable, and copied to the backup slot exactly as stored', (_name, damage) => {
      const storage = fakeStorage();
      const text = damage(storedSaveText(steppedGame()));
      storage.setItem(SAVE_KEY, text);
      expect(plainSaveText(text)).toBeNull();
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
      expect(storage.getItem(SAVE_KEY)).toBe(text);
      expect(loadGame(storage)).toBeNull();
    });

    it('a compressed save that fails validation is backed up as stored', () => {
      const storage = fakeStorage();
      const text = compressText(serializeSave({ ...steppedGame(), cash: 'lots' } as unknown as GameState));
      storage.setItem(SAVE_KEY, text);
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
    });

    it('a save too large to store reports false and leaves the stored save as it was', () => {
      const storage = fakeStorage();
      const s = steppedGame();
      saveGame(storage, s);
      const before = storage.getItem(SAVE_KEY);
      const huge = { ...s, filler: 'a'.repeat(MAX_TEXT_BYTES) } as GameState;
      expect(saveGame(storage, huge)).toBe(false);
      expect(storage.getItem(SAVE_KEY)).toBe(before);
    });

    it('a new game backs up the compressed save exactly as stored', () => {
      const storage = fakeStorage();
      saveGame(storage, steppedGame());
      const stored = storage.getItem(SAVE_KEY);
      expect(backupSave(storage)).toBe(true);
      expect(storage.getItem(BACKUP_KEY)).toBe(stored);
    });
  });

  describe('every save stores a pruned copy', () => {
    /** A busy game in the middle of a month: quotes lost and shipments finished since the month end, not yet pruned. */
    function midMonthGame(): GameState {
      const s = newGame();
      s.cash = 1_000_000;
      for (const dept of ['sales', 'ops', 'accounting'] as const) {
        startHiring(s, nextDayEffects(s), s.offices[0].id, dept);
        hireCandidate(s, s.hiring!.candidates[0].candidateId);
        s.hiring = null;
      }
      for (let i = 0; i < 405; i++) stepDay(s);
      expect(s.day % B.daysPerMonth).not.toBe(0);
      const pruned = structuredClone(s);
      pruneState(pruned);
      expect(s.shipments.filter((sh) => sh.status === 'lost').length).toBeGreaterThan(0);
      expect(s.shipments.filter((sh) => sh.status === 'done').length).toBeGreaterThan(0);
      expect(pruned.shipments.length).toBeLessThan(s.shipments.length);
      return s;
    }

    /** The text a save of `s` stored before saves were pruned. */
    const unprunedText = (s: GameState) => JSON.stringify(packSave({ ...s, version: CURRENT_SAVE_VERSION }));

    it('a mid-month save leaves out what pruning drops, and loads to what an unpruned save loads to', () => {
      const s = midMonthGame();
      const text = serializeSave(s);
      expect(text.length).toBeLessThan(unprunedText(s).length);
      const pruned = structuredClone(s);
      pruneState(pruned);
      expect(text).toBe(unprunedText(pruned));

      const before = fakeStorage();
      before.setItem(SAVE_KEY, unprunedText(s));
      const now = fakeStorage();
      expect(saveGame(now, s)).toBe(true);
      const loaded = loadGame(now);
      expect(loaded).not.toBeNull();
      expect(loaded).toEqual(loadGame(before));
    });

    it('saving twice stores the same text', () => {
      const s = midMonthGame();
      const storage = fakeStorage();
      saveGame(storage, s);
      const first = storage.getItem(SAVE_KEY);
      saveGame(storage, s);
      expect(storage.getItem(SAVE_KEY)).toBe(first);
      expect(serializeSave(s)).toBe(serializeSave(s));
    });

    it('saving leaves the live state as it was: equal, and the same lists', () => {
      const s = midMonthGame();
      const copy = structuredClone(s);
      const lists = [s.shipments, s.customers, s.tasks, s.stats, s.stats.revenue, s.stats.delivered, s.subscriptions,
        s.upgrades];
      saveGame(fakeStorage(), s);
      expect(s).toEqual(copy);
      expect([s.shipments, s.customers, s.tasks, s.stats, s.stats.revenue, s.stats.delivered, s.subscriptions,
        s.upgrades]).toEqual(lists);
      lists.forEach((list, i) =>
        expect([s.shipments, s.customers, s.tasks, s.stats, s.stats.revenue, s.stats.delivered, s.subscriptions,
          s.upgrades][i]).toBe(list));
    });

    it('a game with nothing to prune saves the same text as before', () => {
      // A month end has just pruned, so there is nothing left to drop.
      const s = steppedGame();
      expect(s.day % B.daysPerMonth).toBe(0);
      expect(serializeSave(s)).toBe(unprunedText(s));
    });
  });

  it('round-trips a partly hired session with its slots', () => {
    const storage = fakeStorage();
    const s = steppedGame();
    hireCandidate(s, s.hiring!.candidates[1].candidateId);
    expect(s.hiring!.hired).toHaveLength(1);
    expect(saveGame(storage, s)).toBe(true);
    expect(loadGame(storage)?.hiring).toEqual(s.hiring);
  });

  it.each<[string, (s: Record<string, any>) => void]>([
    ['a null task', (s) => (s.tasks = [null])],
    ['empty stats', (s) => (s.stats = {})],
    ['a task in an unknown department', (s) => (s.tasks[0].dept = 'marketing')],
    ['a shipment with an unknown origin kind', (s) => (s.shipments[0].origin = { kind: 'x' })],
    ['NaN cash', (s) => (s.cash = NaN)],
    ['no year reports (a save from before they existed)', (s) => delete s.yearReports],
    ['a year report missing its profit', (s) => (s.yearReports = [{ ...yearOneReport(), profit: undefined }])],
    ['a year report missing its expansion', (s) => (s.yearReports = [{ ...yearOneReport(), expansion: undefined }])],
    ['no year-start snapshot', (s) => delete s.yearStart],
    ['no year totals', (s) => delete s.yearTotals],
    ['year totals without hiring costs', (s) => delete s.yearTotals.hiring],
    ['a hired slot without its position', (s) => (s.hiring.hired = [{ name: 'Mei', employeeId: 'e9' }])],
  ])('rejects a save with corrupted nested state: %s', (_name, corrupt) => {
    const storage = fakeStorage();
    const s = structuredClone(steppedGame()) as unknown as Record<string, any>;
    corrupt(s);
    storage.setItem(SAVE_KEY, JSON.stringify(s));
    expect(loadGame(storage)).toBeNull();
  });

  describe('a delivery count that would break the software bill', () => {
    /** `raw`, a stored late game subscribed to the GoFreight suite, with its latest day's delivery count replaced. */
    function withLatestCount(raw: string, count: number): Record<string, any> {
      const s = JSON.parse(raw) as Record<string, any>;
      s.stats.delivered.at(-1).count = count;
      return s;
    }

    it('a loaded game with a huge count would bill more than any cash', () => {
      const s = withLatestCount(lateGameV6, Number.MAX_VALUE) as GameState;
      expect(s.subscriptions.some((sub) => sub.productId === 'gofreightFms' && sub.endDay === null)).toBe(true);
      expect(softwareMonthlyCost(s)).toBe(Infinity);
    });

    it.each([
      ['huge', Number.MAX_VALUE],
      ['past the safe integers', 2 ** 53],
      ['negative', -1],
      ['fractional', 2.5],
    ])('a packed version-6 save with a %s count is unreadable and backed up, never loaded', (_name, count) => {
      const storage = fakeStorage();
      const text = serializeSave(withLatestCount(lateGameV6, count) as GameState);
      storage.setItem(SAVE_KEY, text);
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
      expect(loadGame(storage)).toBeNull();
    });

    it.each([
      ['huge', Number.MAX_VALUE],
      ['past the safe integers', 2 ** 53],
    ])('a version-5 save with a %s count is unreadable after its step to version 6, never loaded', (_name, count) => {
      const storage = fakeStorage();
      const text = JSON.stringify(withLatestCount(lateGameV5, count));
      storage.setItem(SAVE_KEY, text);
      expect(readSave(storage)).toEqual({ kind: 'unreadable', backedUp: true });
      expect(storage.getItem(BACKUP_KEY)).toBe(text);
    });
  });

  describe('a save from before hired slots existed (pre fix round 1)', () => {
    /** The pre-fix format, a version-1 save whose session has only `candidates`, no `hired`. */
    function preFixSave(hiresBeforeSave: number) {
      const s = steppedGame();
      for (let i = 0; i < hiresBeforeSave; i++) hireCandidate(s, s.hiring!.candidates[0].candidateId);
      const old = asVersion1(s);
      delete old.hiring.hired;
      expect(Object.keys(old.hiring).sort()).toEqual(['candidates', 'dept', 'officeId']);
      return { s, old };
    }

    it.each([0, 1])('loads with the open session cancelled and everything else intact (%i hired)', (hires) => {
      const storage = fakeStorage();
      const { s, old } = preFixSave(hires);
      storage.setItem(SAVE_KEY, JSON.stringify(old));
      const loaded = loadGame(storage);
      expect(loaded).not.toBeNull();
      expect(loaded!.hiring).toBeNull();
      // The v2 → v3 step starts the M3 fields afresh: the overhead ramps in from the save's day, not yet noticed. The
      // v4 → v5 step draws the run's market events from 30 days on. The v5 → v6 step doubles everyone's capacity and
      // counts every delivery as sold. The v6 → v7 step gives each employee the potential of their id, as earned
      // nothing, at the salary they have.
      const from = Math.max(s.day + B.events.oldSaveDelay, B.events.firstDay);
      const events = { ...drawSchedule(s.seed, from), live: [], news: [], tipShown: false };
      const employees = s.employees.map((e) => ({
        ...e, capacity: e.capacity * 2, potential: e.isOwner ? 0 : potentialOf(s.seed, e.id), hiredSalary: e.salary,
      }));
      const stats = { ...s.stats, delivered: s.stats.delivered.map((d) => ({ ...d, sold: d.count })) };
      expect(loaded).toEqual({ ...s, hiring: null, agents: namedAsMigrated(s), overheadNoticed: false,
        overheadRampFrom: s.day, events, employees, stats });
    });

    it('still rejects a pre-fix session that is itself corrupt', () => {
      const storage = fakeStorage();
      const { old } = preFixSave(0);
      old.hiring.dept = 'marketing';
      storage.setItem(SAVE_KEY, JSON.stringify(old));
      expect(loadGame(storage)).toBeNull();
    });
  });

  describe('hiring session invariants', () => {
    /** A game with a session where the candidate in roll slot 1 is hired: candidates [0, 2], hired at 1. */
    function partlyHired() {
      const s = steppedGame();
      hireCandidate(s, s.hiring!.candidates[1].candidateId);
      expect(s.hiring!.hired.map((h) => h.slot)).toEqual([1]);
      return structuredClone(s) as unknown as Record<string, any>;
    }

    it('accepts a partly hired session and a session with two hires', () => {
      const storage = fakeStorage();
      const s = partlyHired();
      storage.setItem(SAVE_KEY, JSON.stringify(s));
      expect(loadGame(storage)?.hiring).toEqual(s.hiring);
      const two = steppedGame();
      hireCandidate(two, two.hiring!.candidates[2].candidateId);
      hireCandidate(two, two.hiring!.candidates[0].candidateId);
      expect(two.hiring!.hired.map((h) => h.slot)).toEqual([2, 0]);
      storage.setItem(SAVE_KEY, JSON.stringify(two));
      expect(loadGame(storage)?.hiring).toEqual(two.hiring);
    });

    it('accepts a session with every slot hired (it stays open for a re-roll)', () => {
      const storage = fakeStorage();
      const s = steppedGame();
      for (const c of [...s.hiring!.candidates]) hireCandidate(s, c.candidateId);
      expect(s.hiring!.candidates).toEqual([]);
      storage.setItem(SAVE_KEY, JSON.stringify(s));
      expect(loadGame(storage)?.hiring).toEqual(s.hiring);
    });

    it.each<[string, (s: Record<string, any>) => void]>([
      ['a negative slot', (s) => (s.hiring.hired[0].slot = -1)],
      ['a fractional slot', (s) => (s.hiring.hired[0].slot = 0.5)],
      ['a slot past the roll', (s) => (s.hiring.hired[0].slot = 3)],
      ['two hires in the same slot', (s) => {
        s.hiring.hired.push({ ...s.hiring.hired[0], employeeId: s.employees[0].id });
        s.hiring.candidates.pop();
      }],
      ['too few slots in total', (s) => s.hiring.candidates.pop()],
      ['too many slots in total', (s) => s.hiring.candidates.push({ ...s.hiring.candidates[0], candidateId: 'c999' })],
      ['a fresh roll one candidate short', (s) => {
        s.hiring.hired = [];
        s.hiring.candidates = s.hiring.candidates.slice(0, 2);
      }],
      ['a hire pointing at no employee', (s) => (s.hiring.hired[0].employeeId = 'e999')],
    ])('rejects %s', (_name, corrupt) => {
      const storage = fakeStorage();
      const s = partlyHired();
      corrupt(s);
      storage.setItem(SAVE_KEY, JSON.stringify(s));
      expect(loadGame(storage)).toBeNull();
    });
  });

  describe('links between records', () => {
    /** A stepped game where every kind of link is in use, as a plain save object. */
    function linked() {
      const s = steppedGame();
      const ops = s.employees.length;
      hireCandidate(s, s.hiring!.candidates[0].candidateId);
      expect(s.employees).toHaveLength(ops + 1);
      expect(s.tasks.some((t) => t.assigneeId !== null)).toBe(true);
      return structuredClone(s) as unknown as Record<string, any>;
    }

    it('accepts a game where every link points at a record', () => {
      const storage = fakeStorage();
      storage.setItem(SAVE_KEY, JSON.stringify(linked()));
      expect(loadGame(storage)).not.toBeNull();
    });

    it("accepts a lost quote whose prospect is already gone (it's pruned at the month end)", () => {
      const storage = fakeStorage();
      const s = linked();
      s.shipments[0].status = 'lost';
      s.shipments[0].customerId = 'c999';
      s.tasks = s.tasks.filter((t: { shipmentId: string }) => t.shipmentId !== s.shipments[0].id);
      storage.setItem(SAVE_KEY, JSON.stringify(s));
      expect(loadGame(storage)).not.toBeNull();
    });

    /** Turns the first shipment into an agent's handling shipment, with a charges task on it. */
    function withHandling() {
      const s = linked();
      const sh = s.shipments[0];
      Object.assign(sh, { kind: 'handling', customerId: null, sellingOfficeId: null, margin: 0, agentShare: 0, localCharges: 400 });
      s.tasks.push({ ...s.tasks[0], id: 't-charges', kind: 'charges', dept: 'accounting', shipmentId: sh.id, assigneeId: null });
      return s;
    }

    const sale = (s: Record<string, any>) => s.shipments.find((x: { kind: string }) => x.kind === 'sale');

    it('accepts a handling shipment with no customer or selling office, and a charges task', () => {
      const storage = fakeStorage();
      storage.setItem(SAVE_KEY, JSON.stringify(withHandling()));
      const loaded = loadGame(storage);
      expect(loaded).not.toBeNull();
      expect(loaded!.shipments[0]).toMatchObject({ kind: 'handling', customerId: null, sellingOfficeId: null });
      expect(loaded!.tasks.some((t) => t.kind === 'charges')).toBe(true);
    });

    it.each<[string, (s: Record<string, any>) => void]>([
      ['a sale with no customer', (s) => (sale(s).customerId = null)],
      ['a finished sale with no customer', (s) => {
        sale(s).status = 'done';
        sale(s).customerId = null;
      }],
      ['a sale with no selling office', (s) => (sale(s).sellingOfficeId = null)],
      ['a sale sold by no office', (s) => (sale(s).sellingOfficeId = 'o999')],
      ['a handling shipment with a customer', (s) => {
        const sh = s.shipments.find((x: { kind: string }) => x.kind === 'handling');
        sh.customerId = s.customers[0].id;
      }],
      ['a handling shipment with a selling office', (s) => {
        const sh = s.shipments.find((x: { kind: string }) => x.kind === 'handling');
        sh.sellingOfficeId = 'o1';
      }],
      ['a shipment of an unknown kind', (s) => (s.shipments[0].kind = 'gift')],
      ['a shipment without local charges', (s) => delete s.shipments[0].localCharges],
      ['a shipment without chargesPaid', (s) => delete s.shipments[0].chargesPaid],
      ['a charges task pointing at no shipment', (s) => (s.tasks.find((t: { kind: string }) => t.kind === 'charges').shipmentId = 'sh999')],
      ['a charges task in no office', (s) => (s.tasks.find((t: { kind: string }) => t.kind === 'charges').officeId = 'o999')],
      ['an agent without a name', (s) => delete s.agents[0].name],
      ['an agent without a signing day', (s) => delete s.agents[0].signedDay],
      ['year totals without expansion', (s) => delete s.yearTotals.expansion],
    ])('rejects %s', (_name, corrupt) => {
      const storage = fakeStorage();
      const s = withHandling();
      corrupt(s);
      storage.setItem(SAVE_KEY, JSON.stringify(s));
      expect(loadGame(storage)).toBeNull();
    });

    it.each<[string, (s: Record<string, any>) => void]>([
      ['a task pointing at no shipment', (s) => (s.tasks[0].shipmentId = 'sh999')],
      ['a task in no office', (s) => (s.tasks[0].officeId = 'o999')],
      ['a task assigned to no employee', (s) => (s.tasks[0].assigneeId = 'e999')],
      ['a shipment under way for no customer', (s) => {
        const sh = s.shipments.find((x: { status: string }) => x.status !== 'done' && x.status !== 'lost');
        sh.customerId = 'c999';
      }],
      ['a shipment sold by no office', (s) => (s.shipments[0].sellingOfficeId = 'o999')],
      ['a shipment end at no office', (s) => (s.shipments[0].origin = { kind: 'office', officeId: 'o999' })],
      ['a shipment end at no agent', (s) => (s.shipments[0].destination = { kind: 'agent', agentId: 'a999' })],
      ['an employee in no office', (s) => (s.employees[0].officeId = 'o999')],
      ['a customer of no office', (s) => (s.customers[0].officeId = 'o999')],
      ['a hiring session for no office', (s) => (s.hiring.officeId = 'o999')],
      ['two shipments with one id', (s) => (s.shipments[1].id = s.shipments[0].id)],
      ['two employees with one id', (s) => (s.employees[1].id = s.employees[0].id)],
    ])('rejects %s', (_name, corrupt) => {
      const storage = fakeStorage();
      const s = linked();
      corrupt(s);
      storage.setItem(SAVE_KEY, JSON.stringify(s));
      expect(loadGame(storage)).toBeNull();
    });

    it('a ten-year run stays loadable at every month end', () => {
      const s = newGame();
      s.cash = 1_000_000;
      for (const dept of ['sales', 'ops', 'accounting'] as const) {
        startHiring(s, nextDayEffects(s), s.offices[0].id, dept);
        hireCandidate(s, s.hiring!.candidates[0].candidateId);
        s.hiring = null;
      }
      const storage = fakeStorage();
      for (let day = 1; day <= 3600; day++) {
        stepDay(s);
        if (day % 30 !== 0) continue;
        storage.setItem(SAVE_KEY, JSON.stringify(s));
        expect(loadGame(storage), `day ${day}`).not.toBeNull();
      }
    });
  });

  it('round-trips a game with year reports', () => {
    const storage = fakeStorage();
    const s = newGame();
    s.cash = 1_000_000;
    s.yearStart.cash = s.cash;
    // A month end, which has just pruned, so loading has nothing left to drop.
    for (let i = 0; i < 390; i++) stepDay(s);
    expect(s.yearReports).toHaveLength(1);
    expect(saveGame(storage, s)).toBe(true);
    expect(loadGame(storage)).toEqual(s);
  });

  it('loading prunes finished shipments and history older than a year from a save written before pruning', () => {
    const storage = fakeStorage();
    const s = newGame();
    s.cash = 1_000_000;
    for (let i = 0; i < 400; i++) stepDay(s);
    // What a save from before pruning still carries: finished shipments and payments from long ago.
    const template = s.shipments[0];
    s.shipments.unshift({ ...template, id: 'sh-old-done', status: 'done' }, { ...template, id: 'sh-old-lost', status: 'lost' });
    s.stats.revenue.unshift({ day: 3, invoices: 900, charges: 0 });
    s.stats.delivered.unshift({ day: 3, count: 1, sold: 1 });
    storage.setItem(SAVE_KEY, JSON.stringify({ ...s, version: CURRENT_SAVE_VERSION }));

    const loaded = loadGame(storage)!;
    const expected = structuredClone(s);
    pruneState(expected);
    expect(loaded).toEqual(expected);
    expect(loaded.shipments.some((sh) => sh.status === 'done' || sh.status === 'lost')).toBe(false);
    expect(loaded.stats.revenue.some((r) => r.day === 3)).toBe(false);
    expect(loaded.shipments.length).toBeLessThan(s.shipments.length);
  });

  it('returns null for another version', () => {
    const storage = fakeStorage();
    storage.setItem(SAVE_KEY, JSON.stringify({ ...newGame(), version: CURRENT_SAVE_VERSION + 1 }));
    expect(loadGame(storage)).toBeNull();
  });

  it('returns null with no storage', () => {
    expect(loadGame(null)).toBeNull();
    expect(loadGame(fakeStorage())).toBeNull();
    expect(saveGame(null, newGame())).toBe(false);
    expect(() => clearGame(null)).not.toThrow();
  });

  it('save reports false when setItem throws (quota)', () => {
    const storage = fakeStorage({ setItemThrows: true });
    expect(saveGame(storage, newGame())).toBe(false);
    expect(saveSettings(storage, { lang: 'en', theme: 'dark', autoPause: false, tutorial: false })).toBe(false);
  });

  it('settings default from browser language', () => {
    const expected = { lang: 'zh-Hant', theme: 'system', autoPause: true };
    expect(loadSettings(null, ['zh-TW'])).toEqual({ ...expected, tutorial: false });
    expect(loadSettings(fakeStorage(), ['zh-TW'])).toEqual({ ...expected, tutorial: true });
  });

  describe('the tutorial setting', () => {
    it('a browser with nothing stored starts with the tutorial on', () => {
      expect(loadSettings(fakeStorage(), ['en']).tutorial).toBe(true);
    });

    it("storage that can't be read may hold a run, so it starts with the tutorial off", () => {
      expect(loadSettings(null, ['en']).tutorial).toBe(false);
      const storage = fakeStorage();
      vi.spyOn(storage, 'getItem').mockImplementation(() => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      });
      expect(loadSettings(storage, ['en']).tutorial).toBe(false);
    });

    it.each<[string, string, string]>([
      ['a save', SAVE_KEY, JSON.stringify(newGame())],
      ['a backup', BACKUP_KEY, '{"version":1,"day":'],
      ['settings without the field', SETTINGS_KEY, JSON.stringify({ lang: 'en', theme: 'dark', autoPause: false })],
    ])('a browser holding %s starts with it off', (_name, key, raw) => {
      const storage = fakeStorage();
      storage.setItem(key, raw);
      expect(loadSettings(storage, ['en']).tutorial).toBe(false);
    });

    it('a stored choice is kept', () => {
      for (const tutorial of [true, false]) {
        const storage = fakeStorage();
        storage.setItem(SAVE_KEY, JSON.stringify(newGame()));
        storage.setItem(SETTINGS_KEY, JSON.stringify({ lang: 'en', theme: 'dark', autoPause: false, tutorial }));
        expect(loadSettings(storage, ['en'])).toEqual({ lang: 'en', theme: 'dark', autoPause: false, tutorial });
      }
    });

    it("the first load stores its choice, so a save made later doesn't turn it off", () => {
      const storage = fakeStorage();
      expect(loadSettings(storage, ['en']).tutorial).toBe(true);
      expect(saveGame(storage, newGame())).toBe(true);
      expect(loadSettings(storage, ['en']).tutorial).toBe(true);
      // Only the choice is stored: the language still follows the browser until the player picks one.
      expect(JSON.parse(storage.getItem(SETTINGS_KEY)!)).toEqual({ tutorial: true });
      expect(loadSettings(storage, ['zh-TW']).lang).toBe('zh-Hant');
    });

    it('settings stored without the field gain the resolved choice and keep the rest', () => {
      const storage = fakeStorage();
      storage.setItem(SETTINGS_KEY, JSON.stringify({ lang: 'en', theme: 'dark' }));
      expect(loadSettings(storage, ['zh-TW'])).toEqual({ lang: 'en', theme: 'dark', autoPause: true, tutorial: false });
      expect(JSON.parse(storage.getItem(SETTINGS_KEY)!)).toEqual({ lang: 'en', theme: 'dark', tutorial: false });
    });
  });

  it('invalid stored settings fall back to defaults', () => {
    const storage = fakeStorage();
    // Anything stored, even unreadable settings, means the browser has played before.
    const defaults = { lang: 'zh-Hant', theme: 'system', autoPause: true, tutorial: false };

    storage.setItem(SETTINGS_KEY, '{not json');
    expect(loadSettings(storage, ['zh-TW'])).toEqual(defaults);

    storage.setItem(SETTINGS_KEY, JSON.stringify({ lang: 'fr', theme: 'purple', autoPause: 'yes' }));
    expect(loadSettings(storage, ['zh-TW'])).toEqual(defaults);

    storage.setItem(SETTINGS_KEY, JSON.stringify({ lang: 'zh-Hans', theme: 42 }));
    expect(loadSettings(storage, ['zh-TW'])).toEqual({ ...defaults, lang: 'zh-Hans' });

    expect(saveSettings(storage, { lang: 'en', theme: 'dark', autoPause: false, tutorial: true })).toBe(true);
    expect(loadSettings(storage, ['zh-TW'])).toEqual({ lang: 'en', theme: 'dark', autoPause: false, tutorial: true });
  });

  describe('getStorage', () => {
    const quotaError = () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    };
    afterEach(() => {
      vi.restoreAllMocks();
      localStorage.clear();
    });

    it('returns localStorage when it can be written to', () => {
      expect(getStorage()).toBe(localStorage);
      expect(localStorage.length).toBe(0);
    });

    it('still returns a full storage for reading, so the save can be continued, and saving reports false', () => {
      const s = newGame();
      localStorage.setItem(SAVE_KEY, JSON.stringify(s));
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quotaError);
      const storage = getStorage();
      expect(storage).toBe(localStorage);
      expect(loadGame(storage)).toEqual(s);
      expect(saveGame(storage, s)).toBe(false);
    });

    it('returns null when storage can be neither written nor read', () => {
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(quotaError);
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(quotaError);
      expect(getStorage()).toBeNull();
    });
  });
});
