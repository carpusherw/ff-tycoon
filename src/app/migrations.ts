import { B } from '../rules/balance';
import { potentialOf } from '../rules/growth';
import { drawSchedule } from '../rules/marketEvents';
import { AGENT_NAMES } from '../rules/names';
import { launchedProducts } from '../rules/software';
import type { Mode } from '../rules/types';
import { arrayOf, candidateBefore7, dept, isRecord, str } from './saveGuards';

/**
 * The format of the saved game. Any change to `GameState`'s shape bumps it, adds a step to `migrations` and a new
 * fixture folder under `__fixtures__/saves/` (see AGENTS.md). `GameState['version']` must be bumped with it.
 */
export const CURRENT_SAVE_VERSION = 7;

type SaveRecord = Record<string, unknown>;
type Step = (s: SaveRecord) => unknown;

export interface MigrationChain {
  current: number;
  /** Step N upgrades a version-N save to version N + 1; the chain then stamps the new version on it. */
  steps: Record<number, Step>;
  /** Fixes for a save at version N that run before it moves on (or, at the current version, before validation). */
  normalize: Record<number, (s: SaveRecord) => SaveRecord>;
}

export type MigrateResult = { ok: true; state: unknown } | { ok: false; reason: string };

/** Adds `fields(record, index)` to each record of the list `v`. Anything malformed is left for validation to reject. */
function extendEach(v: unknown, fields: (record: SaveRecord, index: number) => SaveRecord): unknown {
  return Array.isArray(v) ? v.map((r: unknown, i) => (isRecord(r) ? { ...r, ...fields(r, i) } : r)) : v;
}

/**
 * Version 1 kept one revenue entry per invoice paid, `{ day, amount }`; version 2 keeps one per day, split into
 * invoices and local charges (M1 had none), in day order. Anything malformed is left for validation.
 */
function revenueByDay(v: unknown): unknown {
  if (!Array.isArray(v) || !v.every((r) => isRecord(r) && typeof r.day === 'number' && typeof r.amount === 'number')) {
    return v;
  }
  const days = new Map<number, { day: number; invoices: number; charges: number }>();
  for (const r of v as { day: number; amount: number }[]) {
    const entry = days.get(r.day) ?? { day: r.day, invoices: 0, charges: 0 };
    entry.invoices += r.amount;
    days.set(r.day, entry);
  }
  return [...days.values()].sort((a, b) => a.day - b.day);
}

/**
 * Version 1 kept one delivery day per shipment delivered, `deliveredDays`; version 2 keeps a count per day,
 * `delivered`, in day order. Anything malformed is left for validation.
 */
function deliveriesByDay(v: unknown): unknown {
  if (!Array.isArray(v) || !v.every((d) => typeof d === 'number')) return v;
  const days = new Map<number, number>();
  for (const d of v as number[]) days.set(d, (days.get(d) ?? 0) + 1);
  return [...days].map(([day, count]) => ({ day, count })).sort((a, b) => a.day - b.day);
}

/** The history lists in version 2's shape: revenue and deliveries counted per day. */
function statsByDay(stats: unknown): unknown {
  if (!isRecord(stats)) return stats;
  const { deliveredDays, ...rest } = stats;
  return { ...rest, delivered: deliveriesByDay(deliveredDays), revenue: revenueByDay(stats.revenue) };
}

/** Drops each customer's `payments`: version 2 reads what customers paid from the revenue entries. */
function withoutPayments(v: unknown): unknown {
  if (!Array.isArray(v)) return v;
  return v.map((c: unknown) => {
    if (!isRecord(c)) return c;
    const { payments: _payments, ...rest } = c;
    return rest;
  });
}

/**
 * Version 1 → 2: agents get a name and a signing day (day 0, as M1 only had starter agents), every shipment is a
 * sale with no local charges, and the year figures gain `expansion`. Each payment is stored once: the revenue
 * entries become one per day and customers lose their payment lists, and deliveries become a count per day,
 * with the same sums for cash flow, company value, shipments per operator and the year report. It draws no random numbers, so `rngState` and the run that follows stay as they were.
 */
function namedAgentsAndLocalCharges(s: SaveRecord): SaveRecord {
  return {
    ...s,
    agents: extendEach(s.agents, (_a, i) => ({ name: AGENT_NAMES[i % AGENT_NAMES.length], signedDay: 0 })),
    shipments: extendEach(s.shipments, () => ({ kind: 'sale', localCharges: 0, chargesPaid: false })),
    customers: withoutPayments(s.customers),
    stats: statsByDay(s.stats),
    yearTotals: isRecord(s.yearTotals) ? { ...s.yearTotals, expansion: 0 } : s.yearTotals,
    yearReports: extendEach(s.yearReports, () => ({ expansion: 0 })),
  };
}

/** Candidates per roll in version 2, when every roll had the same size. */
const V2_ROLL_SIZE = 3;

const MODES: readonly unknown[] = ['easy', 'normal', 'hardcore'] satisfies Mode[];

/**
 * The cards a version-2 save comes back to: one "While you were away" card listing the GoFreight products that
 * launched by the day it was saved, with the news pause, or none. Their launch cards never come. A malformed seed,
 * mode or day is left for validation.
 */
function whileYouWereAway(s: SaveRecord): Pick<SaveRecord, 'cards' | 'pauseReasons'> {
  const { seed, mode, day, pauseReasons } = s;
  if (typeof seed !== 'number' || !MODES.includes(mode) || typeof day !== 'number') return { cards: [], pauseReasons };
  const launched = launchedProducts(seed, mode as Mode, day);
  if (launched.length === 0) return { cards: [], pauseReasons };
  const addNews = Array.isArray(pauseReasons) && !pauseReasons.includes('news');
  return {
    cards: [{ kind: 'away', productIds: launched }],
    pauseReasons: addNews ? [...pauseReasons, 'news'] : pauseReasons,
  };
}

/**
 * Version 2 → 3: the company has no software or upgrades yet, and the GoFreight products that launched while it was
 * away wait on one card. Spreadsheet overhead ramps in from the day it was saved (`overheadRampFrom`), so a company
 * carried over from M2 isn't swamped at once. An open hiring session was rolled with version 2's roll size, and the
 * year figures gain `software` and `upgrades`. It draws no random numbers, so `rngState` and the run that follows
 * stay as they were.
 */
function noSoftwareYet(s: SaveRecord): SaveRecord {
  return {
    ...s,
    subscriptions: [],
    upgrades: [],
    ...whileYouWereAway(s),
    overheadNoticed: false,
    overheadRampFrom: s.day,
    hiring: isRecord(s.hiring) ? { ...s.hiring, rollSize: V2_ROLL_SIZE } : s.hiring,
    yearTotals: isRecord(s.yearTotals) ? { ...s.yearTotals, software: 0, upgrades: 0 } : s.yearTotals,
    yearReports: extendEach(s.yearReports, () => ({ software: 0, upgrades: 0 })),
  };
}

/**
 * Version 3 → 4: a run saved before first-time guidance existed has no guidance, so every part of the screen shows,
 * with no tour, notes or "new" dots. It draws no random numbers, so `rngState` and the run that follows stay as they
 * were.
 */
function noGuidance(s: SaveRecord): SaveRecord {
  return { ...s, guidance: null };
}

/**
 * A run saved before market events gets the schedule a new game with its seed would have, without the events before
 * `oldSaveDelay` days from the day it was saved (nor before `firstDay`), with nothing announced yet. A malformed seed
 * or day is left for validation.
 */
function scheduleFrom(seed: unknown, day: unknown): unknown {
  if (typeof seed !== 'number' || typeof day !== 'number') return undefined;
  const from = Math.max(day + B.events.oldSaveDelay, B.events.firstDay);
  return { ...drawSchedule(seed, from), live: [], news: [], tipShown: false };
}

/**
 * Version 4 → 5: the run gets its market events, starting at least `oldSaveDelay` days on. Ships keep sailing as
 * they were (no voyage of their own, none waiting in port) and no task is an incident. With guidance on, the news
 * ticker shows at once, as in a run with guidance off, without a note or a "new" dot; a save still on its tour on day
 * 0 is a new game in all but name, so the ticker appears on its day with its note. It draws nothing from the main
 * random stream, so `rngState` and the run that follows stay as they were.
 */
function marketEvents(s: SaveRecord): SaveRecord {
  const g = s.guidance;
  const showNews = isRecord(g) && g.tourPending !== true && Array.isArray(g.revealed);
  return {
    ...s,
    events: scheduleFrom(s.seed, s.day),
    shipments: extendEach(s.shipments, () => ({ voyage: null, readyDay: null })),
    tasks: extendEach(s.tasks, () => ({ what: null })),
    guidance: showNews ? { ...g, revealed: [...(g.revealed as unknown[]), 'news'] } : g,
  };
}

/** `capacity` doubled on each record of the list `v`. Anything malformed is left for validation. */
function doubleCapacity(v: unknown): unknown {
  return extendEach(v, (r) => (typeof r.capacity === 'number' ? { capacity: r.capacity * 2 } : {}));
}

/**
 * Version 5 → 6: a company handles twice as many shipments, each half the work, so a person holds twice as many open
 * tasks. Every employee's capacity is doubled, the owner's too, and so is each candidate's of an open job ad; tasks
 * and shipments keep the size they had. Each day's deliveries gain `sold`, the company's own sales among them; before
 * version 6 they weren't told apart, so all of them count as sold. It draws no random numbers, so `rngState` and the
 * run that follows stay as they were.
 */
function doubleVolume(s: SaveRecord): SaveRecord {
  const { stats, hiring } = s;
  return {
    ...s,
    employees: doubleCapacity(s.employees),
    hiring: isRecord(hiring) ? { ...hiring, candidates: doubleCapacity(hiring.candidates) } : hiring,
    stats: isRecord(stats) ? { ...stats, delivered: extendEach(stats.delivered, (d) => ({ sold: d.count })) } : stats,
  };
}

/**
 * Version 6 → 7: people grow. Each employee gets the potential the fixed rule gives their id with the run's seed (the
 * owner none), so the same save always loads to the same potentials; nobody has earned a star or worked a day yet, so
 * a whole company isn't handed its stars on loading. Salaries stay as they are and count as what each was hired at;
 * the first raise comes at the next year end. Candidates of an open job ad get their potential the same way, and the
 * year reports already written had no raises. It draws no random numbers, so `rngState` and the run that follows
 * stay as they were. A malformed seed or id is left for validation.
 */
function staffGrowth(s: SaveRecord): SaveRecord {
  const { seed, hiring } = s;
  if (typeof seed !== 'number') return s;
  const potential = (id: unknown) => (typeof id === 'string' ? { potential: potentialOf(seed, id) } : {});
  return {
    ...s,
    employees: extendEach(s.employees, (e) => ({
      ...(e.isOwner === true ? { potential: 0 } : potential(e.id)),
      stars: 0,
      workedDays: 0,
      starDay: null,
      hiredSalary: e.salary,
      raiseStars: 0,
    })),
    hiring: isRecord(hiring)
      ? { ...hiring, candidates: extendEach(hiring.candidates, (c) => potential(c.candidateId)) }
      : hiring,
    yearReports: extendEach(s.yearReports, () => ({ raises: null })),
  };
}

/** Upgrade steps for every past save version: step N takes a version-N save to version N + 1. */
export const migrations: Record<number, Step> = {
  1: namedAgentsAndLocalCharges, 2: noSoftwareYet, 3: noGuidance, 4: marketEvents, 5: doubleVolume, 6: staffGrowth,
};

/** A hiring session exactly as saved before hired slots existed: no `hired`, and every other part well formed. */
function isPreSlotsHiringSession(h: unknown): boolean {
  return (
    isRecord(h) && !Object.hasOwn(h, 'hired') && str(h.officeId) && dept(h.dept) &&
    arrayOf(candidateBefore7)(h.candidates)
  );
}

/**
 * Version 1 before release: a hiring session saved before hired slots existed can't show its slots, so only that
 * session is cancelled (its job ad was already paid for, as when the player closes it); the rest of the game is
 * kept. Any other session is left as it is, so a malformed one fails validation and the save is backed up.
 */
function cancelPreSlotsHiring(s: SaveRecord): SaveRecord {
  return isPreSlotsHiringSession(s.hiring) ? { ...s, hiring: null } : s;
}

const CHAIN: MigrationChain = {
  current: CURRENT_SAVE_VERSION,
  steps: migrations,
  normalize: { 1: cancelPreSlotsHiring },
};

/**
 * Brings a parsed save up to the current version, before `isValidSave` checks it. Fails for anything without a
 * whole-numbered version, a version with no way up from it, or a save made by a newer version of the game.
 */
export function migrateSave(raw: unknown, chain: MigrationChain = CHAIN): MigrateResult {
  if (!isRecord(raw)) return { ok: false, reason: 'not a save' };
  const from = raw.version;
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1) return { ok: false, reason: 'no save version' };
  if (from > chain.current) return { ok: false, reason: `made by a newer version (save version ${from})` };

  let s: SaveRecord = raw;
  try {
    for (let v = from; ; v++) {
      const fix = chain.normalize[v];
      if (fix) s = fix(s);
      if (v === chain.current) return { ok: true, state: s };
      const step = chain.steps[v];
      if (!step) return { ok: false, reason: `no migration from version ${v}` };
      const next = step(s);
      if (!isRecord(next)) return { ok: false, reason: `migration from version ${v} returned no save` };
      s = { ...next, version: v + 1 };
    }
  } catch (e) {
    return { ok: false, reason: `migration failed: ${String(e)}` };
  }
}
