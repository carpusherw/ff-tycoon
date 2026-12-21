/**
 * Saved games for the end-to-end checks, built in Node with the real rules: `createGame`, then `stepDay` with a
 * careful player's hires, agent signings and second office in between and no cash added, pruned as loading prunes
 * them. The specs seed them into `localStorage`. `fullNetwork` and `wideCompany`, for layout checks only, set cash
 * directly.
 */
import type { Page } from '@playwright/test';
import lateGame from '../src/app/__fixtures__/saves/v5/day-2000-late-game.json' with { type: 'json' };
import { unpackSave } from '../src/app/pack';
import { plainSaveText, SAVE_KEY } from '../src/app/persistence';
import { B } from '../src/rules/balance';
import { nextDayEffects } from '../src/rules/effects';
import { endTour } from '../src/rules/guidance';
import { newId } from '../src/rules/ids';
import type { EventId, GateId, MarketEvent } from '../src/rules/marketEvents';
import { coveredRegions, openOffice, signAgent } from '../src/rules/network';
import { createGame } from '../src/rules/newGame';
import { overheadTag } from '../src/rules/overhead';
import { pruneState } from '../src/rules/prune';
import { dismissCard, launchDays, subscribe } from '../src/rules/software';
import { cancelHiring, hireCandidate, moveOwner, startHiring } from '../src/rules/staff';
import { stepDay } from '../src/rules/step';
import { DEPTS, type Candidate, type DeptKey, type GameState, type Result } from '../src/rules/types';
import { buyUpgrade, setPolicy } from '../src/rules/upgrades';
import { byUrgency } from '../src/rules/work';
import { PORTS, route, type PortId } from '../src/rules/world';

/**
 * A department's open tasks at an office per unit of its capacity: above 1, its queue is longer than its staff can
 * take on.
 */
function backlog(s: GameState, officeId: string, dept: DeptKey): number {
  const open = s.tasks.filter((t) => t.officeId === officeId && t.dept === dept).length;
  const capacity = s.employees
    .filter((e) => e.officeId === officeId && e.dept === dept)
    .reduce((sum, e) => sum + e.capacity, 0);
  return open / Math.max(capacity, 1);
}

/** Monthly payroll and rent. */
function monthlyCosts(s: GameState): number {
  return s.employees.reduce((sum, e) => sum + e.salary, 0) + s.offices.reduce((sum, o) => sum + o.rent, 0);
}

/** Posts a job ad for `dept` at an office, hires the candidate with the most work per dollar and closes the dialog. */
function hire(s: GameState, dept: DeptKey, officeId: string): void {
  if (!startHiring(s, nextDayEffects(s), officeId, dept).ok) return;
  const value = (c: Candidate) => (c.speed * c.capacity) / c.salary;
  const best = s.hiring!.candidates.reduce((a, b) => (value(b) > value(a) ? b : a));
  hireCandidate(s, best.candidateId);
  cancelHiring(s);
}

/** The uncovered port the shortest sea route away from the home office, if any is left. */
function nearestUncoveredPort(s: GameState): PortId | undefined {
  const home = s.offices[0].portId as PortId;
  const covered = coveredRegions(s);
  const km = (p: PortId) => route(home, p).distanceKm;
  return (Object.keys(PORTS) as PortId[])
    .filter((p) => !covered.has(PORTS[p].regionId))
    .sort((a, b) => km(a) - km(b) || a.localeCompare(b))[0];
}

/** The far-end port of the home office's busiest lane: the one most of its shipments under way go to or come from. */
function busiestLanePort(s: GameState): PortId | undefined {
  const home = s.offices[0];
  const counts = new Map<PortId, number>();
  for (const sh of s.shipments) {
    if (sh.sellingOfficeId !== home.id) continue;
    const far = (sh.fromPortId === home.portId ? sh.toPortId : sh.fromPortId) as PortId;
    counts.set(far, (counts.get(far) ?? 0) + 1);
  }
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b))[0]?.[0];
}

/**
 * Expands at a month end, keeping 6 months of costs: signs an agent at the nearest uncovered port (one a month),
 * then, once it can afford one, opens a second office at the port of its busiest lane and hires Ops and Sales there.
 */
function expand(s: GameState): void {
  const near = nearestUncoveredPort(s);
  if (near && s.cash > monthlyCosts(s) * 6 + B.agents.signCost) signAgent(s, near);
  if (s.offices.length > 1 || s.cash <= monthlyCosts(s) * 6 + B.offices.openCost) return;
  const port = busiestLanePort(s);
  if (!port || !openOffice(s, port).ok) return;
  const officeId = s.offices[s.offices.length - 1].id;
  hire(s, 'ops', officeId);
  hire(s, 'sales', officeId);
}

/**
 * At each month end, hires into each office's busiest department when its queue outgrew it, keeping 4 months of
 * costs, then expands.
 */
function manage(s: GameState): void {
  if (s.day % B.daysPerMonth !== 0) return;
  for (const office of s.offices) {
    const dept = DEPTS.reduce((best, d) => (backlog(s, office.id, d) > backlog(s, office.id, best) ? d : best));
    if (backlog(s, office.id, dept) > 1 && s.cash > monthlyCosts(s) * 4 + 5_000) hire(s, dept, office.id);
  }
  expand(s);
}

/**
 * Plays on with the careful player until `done` holds, resuming after every year end and putting away every launch
 * card on the way; with `keepCards`, the cards of the day `done` first holds stay up.
 */
function playUntil(s: GameState, done: (s: GameState) => boolean, keepCards = false): void {
  while (!done(s) && !s.ended) {
    stepDay(s);
    s.pauseReasons = s.pauseReasons.filter((r) => r !== 'yearEnd');
    if (!(keepCards && done(s))) while (s.cards.length > 0) dismissCard(s);
    manage(s);
  }
}

/**
 * The careful player's company: Shanghai, seed 1. Shanghai, because this player keeps it solvent for all ten years,
 * so the last day can be seeded without adding cash.
 */
const careful = () => createGame({ seed: 1, homePortId: 'SHA', mode: 'normal' });

/** The careful player's Shanghai company played to `day`, with every year end and launch card put away. */
export function savedGame(day: number): GameState {
  const s = careful();
  playUntil(s, (g) => g.day >= day);
  if (s.day !== day) throw new Error(`the run ended on day ${s.day}, before day ${day}`);
  pruneState(s);
  return s;
}

/** The day `eventGame` plays the careful player's company to, and the first day `eventGameWhere` tries. */
const EVENT_DAY = 400;
/** How many days after `EVENT_DAY` `eventGameWhere` tries before it gives up. */
const EVENT_SEARCH_DAYS = 60;
/** The events' streams `eventGameWhere` tries on each day: the run's own (null), then these. */
const EVENT_STREAMS = [null, 1, 2, 3, 4] as const;

/**
 * The careful player's Shanghai company played to `EVENT_DAY` with market events on but none drawn, so it plays as
 * `savedGame` does.
 */
function quietCompany(): GameState {
  const s = createGame({ seed: 1, homePortId: 'SHA', mode: 'normal', events: true });
  s.events!.schedule = [];
  playUntil(s, (g) => g.day >= EVENT_DAY);
  if (s.day !== EVENT_DAY) throw new Error(`the run ended on day ${s.day}, before day ${EVENT_DAY}`);
  return s;
}

/** A copy of `company` with `event` its one event, due tomorrow, on the events' stream `rngState` (null: its own). */
function withEvent(company: GameState, event: EventId, rngState: number | null): GameState {
  const s = structuredClone(company);
  s.events!.schedule = [{ event, day: s.day + 1 }];
  if (rngState !== null) s.events!.rngState = rngState;
  pruneState(s);
  return s;
}

/**
 * The careful player's company on day 400 with `event` the one event due, on day 401, the first day the player
 * sees. `rngState` (the run's own unless given) sets the events' stream, so a test can choose where the event
 * strikes. It has ships at sea, at least one of them its own sale. No cash added.
 */
export function eventGame(event: EventId, opts: { rngState?: number } = {}): GameState {
  const s = withEvent(quietCompany(), event, opts.rngState ?? null);
  if (!s.shipments.some((sh) => sh.kind === 'sale' && sh.status === 'atSea')) {
    throw new Error(`no ship of its own at sea on day ${s.day}`);
  }
  return s;
}

/** How many bookings `cyberattackGame` checks it can add with every one drawn: the long list's row count. */
const LONG_LIST = 80;

/**
 * `game` (from `eventGame`) played to the first day of its carrier's cyberattack, its card put away, with `more` extra
 * bookings in its home Operations: copies of its most urgent one there, under new ids. Null if the attack doesn't
 * start that day or home Operations has no booking.
 */
function attackDay(game: GameState, more: number): GameState | null {
  const s = structuredClone(game);
  stepDay(s);
  while (s.cards.length > 0) dismissCard(s);
  s.pauseReasons = [];
  if (!s.events!.live.some((ev) => ev.event === 'cyber' && ev.startDay === s.day)) return null;
  const home = s.offices[0].id;
  const model = s.tasks.filter((t) => t.kind === 'booking' && t.officeId === home).sort(byUrgency)[0];
  if (!model) return null;
  for (let i = 0; i < more; i++) s.tasks.push({ ...model, id: newId(s, 't'), assigneeId: null, progress: 0 });
  return s;
}

/**
 * The careful player's company on the first day of a carrier's cyberattack, its card put away, with `more` extra
 * bookings in its home Operations (copies of its most urgent one), for layout checks only: every booking then looks
 * held. The save is the first (`eventGameWhere`) where, with `LONG_LIST` copies, home Operations' `LONG_LIST` most
 * urgent tasks are all bookings: a task of another kind due sooner (an arrival) would take a row of the long list.
 */
export function cyberattackGame(more = 0): GameState {
  const game = eventGameWhere('cyber', (g) => {
    const s = attackDay(g, LONG_LIST);
    if (!s) return false;
    const home = s.offices[0].id;
    const ops = s.tasks.filter((t) => t.officeId === home && t.dept === 'ops').sort(byUrgency);
    return ops.slice(0, LONG_LIST).every((t) => t.kind === 'booking');
  }, `a cyberattack starts and home Operations' ${LONG_LIST} most urgent tasks are all bookings`);
  const s = attackDay(game, more)!;
  pruneState(s);
  return s;
}

/**
 * Like `eventGame`, the first save where `holds` (a test's premise, checked with the rules) does: day 400 on the
 * run's own stream first, then streams 1 to 4, then each later day up to day 460 the same way. A test whose premise
 * hangs on one draw (how long a strike's warning is, how many ships meet a closure) then survives a change of
 * numbers in balance.ts. Throws, naming `what`, when no save holds.
 */
export function eventGameWhere(event: EventId, holds: (game: GameState) => boolean, what: string): GameState {
  const company = quietCompany();
  for (;;) {
    for (const rngState of EVENT_STREAMS) {
      const s = withEvent(company, event, rngState);
      if (holds(s)) return s;
    }
    if (company.day >= EVENT_DAY + EVENT_SEARCH_DAYS || company.ended) break;
    const next = company.day + 1;
    playUntil(company, (g) => g.day >= next);
  }
  throw new Error(
    `no save from day ${EVENT_DAY} to ${EVENT_DAY + EVENT_SEARCH_DAYS}, on any stream tried, where ${what}`,
  );
}

/** A first-time player's Taipei company (seed 1 unless given, the tutorial on), on day 0 with its tour still to take. */
export function tourGame(seed = 1): GameState {
  const s = createGame({ seed, homePortId: 'TPE', mode: 'normal', tutorial: true });
  pruneState(s);
  return s;
}

/**
 * The same company with its tour over, played to `day` by the careful player: hires as its queues grow, every card
 * (a part's note too) put away, and nothing bought. Parts already shown keep their new dot.
 */
export function guidedGame(day: number): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
  endTour(s);
  playUntil(s, (g) => g.day >= day);
  if (s.day !== day) throw new Error(`the run ended on day ${s.day}, before day ${day}`);
  if (s.upgrades.length > 0 || s.subscriptions.length > 0) throw new Error('the careful player bought something');
  pruneState(s);
  return s;
}

/**
 * The careful player's Shanghai company, seed 21, on GoFreight FMS's launch day (day 710), with that launch card up
 * and the clock held for it. It took a Kludgeport 2003 contract the day it opened its second office, so switching
 * to GoFreight FMS now costs a migration fee for two offices and an early-exit fee. Seed 21, the first seed whose
 * second office opens before the launch with cash for the contract. No cash added.
 */
export function softwareGame(): GameState {
  const s = createGame({ seed: 21, homePortId: 'SHA', mode: 'normal' });
  playUntil(s, (g) => g.offices.length > 1);
  const r = subscribe(s, 'legacyFms');
  if (!r.ok) throw new Error(`can't subscribe to Kludgeport 2003 on day ${s.day}: ${r.reason}`);
  const launch = launchDays(s.seed, s.mode).gofreightFms;
  playUntil(s, (g) => g.day >= launch, true);
  const card = s.cards[0];
  if (s.day !== launch || card?.kind !== 'launch' || card.productId !== 'gofreightFms') {
    throw new Error(`no GoFreight FMS launch card on day ${s.day}`);
  }
  pruneState(s);
  return s;
}

/**
 * The day `overheadGame` is saved on. Since staff earn stars and raises (save format 7), the second office opens at
 * Durban, whose overhead shows from about day 1240 on (the day was 1100 before, with the second office at Rotterdam).
 */
const OVERHEAD_DAY = 1300;

/**
 * The careful player's Shanghai company on `OVERHEAD_DAY`: no software, and both offices (Shanghai and Durban) past
 * the point where spreadsheet overhead shows. No cash added.
 */
export function overheadGame(): GameState {
  const s = savedGame(OVERHEAD_DAY);
  const fx = nextDayEffects(s);
  if (s.subscriptions.length > 0) throw new Error('the careful player bought software');
  for (const office of s.offices) {
    if (overheadTag(fx, office.id) === null) {
      throw new Error(`no spreadsheet overhead at ${office.portId} on day ${OVERHEAD_DAY}`);
    }
  }
  return s;
}

/**
 * The widest company, for layout checks: a Taipei company in Easy, so GoFreight's products are out from day 0, with
 * an office at every port (but `leaveOpen`, if given), GoFreight FMS, RMS and AI, several upgrades and Overtime.
 * Cash is set directly so it can pay for all of it; the rest goes through the rules. GoFreight FMS and AI are bought
 * on day 0 and RMS on day 15, after their cut-overs, so only Sales has a cut-over tag in its header.
 */
export function wideCompany(leaveOpen?: PortId): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'easy' });
  s.cash = 10_000_000;
  const ok = (r: Result, what: string) => {
    if (!r.ok) throw new Error(`${what}: ${r.reason}`);
  };
  const ports = (Object.keys(PORTS) as PortId[]).filter((p) => p !== s.offices[0].portId && p !== leaveOpen).sort();
  for (const port of ports) ok(openOffice(s, port), `open an office at ${port}`);
  ok(subscribe(s, 'gofreightFms'), 'subscribe to GoFreight FMS');
  ok(subscribe(s, 'gofreightAi'), 'subscribe to GoFreight AI');
  while (s.day < 15) {
    stepDay(s);
    while (s.cards.length > 0) dismissCard(s);
  }
  ok(subscribe(s, 'gofreightRms'), 'subscribe to GoFreight RMS');
  const home = s.offices[0].id;
  for (const office of s.offices) ok(buyUpgrade(s, 'website', office.id), `buy a website at ${office.portId}`);
  for (const [id, officeId] of [
    ['officeEquipment', home],
    ['officeEquipment', home],
    ['printer', home],
    ['videoCalls', null],
    ['recruiter', null],
    ['jobBoard', null],
  ] as const) {
    ok(buyUpgrade(s, id, officeId), `buy ${id}`);
  }
  ok(setPolicy(s, 'overtime', true), 'switch Overtime on');
  pruneState(s);
  return s;
}

/**
 * A Taipei company with ten hires in every department of its home office, each through a job ad, played to day 30
 * so it has shipments and tasks, for layout checks only: cash is set directly. Every column then holds two lines of
 * chips and a "+N", on the laptop and the phone.
 */
export function fullStaff(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.cash = 1_000_000;
  for (const dept of DEPTS) for (let i = 0; i < 10; i++) hire(s, dept, s.offices[0].id);
  if (s.employees.length !== 31) throw new Error(`hired ${s.employees.length - 1}, not 30`);
  while (s.day < 30) {
    stepDay(s);
    while (s.cards.length > 0) dismissCard(s);
  }
  pruneState(s);
  return s;
}

/** Where `fullNetwork` opens its three other offices: a crowded corner each, away from the Southeast Asia cluster. */
const FULL_NETWORK_OFFICES: PortId[] = ['SHA', 'RTM', 'LAX'];

/**
 * The map at its most crowded, for layout checks only: a Taipei company on day 0 with an agent at every other port and
 * offices at Shanghai, Rotterdam and Los Angeles, signed and opened with the real rules. Cash is set directly so it
 * can pay for all of it.
 */
export function fullNetwork(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.cash = 1_000_000;
  // Every port but home gets an agent: the starter agents, then one signed at each of the rest.
  const away = (Object.keys(PORTS) as PortId[]).filter((p) => p !== s.offices[0].portId).sort();
  for (const port of away) {
    if (s.agents.some((a) => a.portId === port)) continue;
    const r = signAgent(s, port);
    if (!r.ok) throw new Error(`can't sign an agent at ${port}: ${r.reason}`);
  }
  const agentPorts = () => JSON.stringify(s.agents.map((a) => a.portId).sort());
  const expected = JSON.stringify(away);
  if (agentPorts() !== expected) throw new Error(`agents at ${agentPorts()}, not at every port but home`);
  for (const port of FULL_NETWORK_OFFICES) {
    const r = openOffice(s, port);
    if (!r.ok) throw new Error(`can't open an office at ${port}: ${r.reason}`);
  }
  // Opening an office keeps the agent already there.
  if (agentPorts() !== expected) throw new Error(`after opening offices, agents at ${agentPorts()}`);
  return s;
}

/**
 * The map's signs at the busiest the rules allow: a late, crowded game (the day-2000 save fixture, hundreds of ships at
 * sea, so the phone names most ports) with an agent at every port it has no office at, and an event at every canal
 * and strait. Each event has its one place (a conflict the southern Red Sea, a sea monster Malacca, a drought Panama)
 * but a stuck ship, at Suez or Panama, so the only pair the rules allow at one place is a drought and a stuck ship at
 * Panama: that's here, with a stuck ship at Suez too. In simulated runs no more than three of the four had an event at
 * once. For the map's signs only: events are turned on, and written into `live` as the rules keep them, not drawn.
 */
export function gateSigns(): { game: GameState; at: Record<GateId, MarketEvent[]> } {
  const s = structuredClone(lateGame) as unknown as GameState;
  s.cash = Math.max(s.cash, 1_000_000);
  for (const port of Object.keys(PORTS) as PortId[]) {
    if (s.agents.some((a) => a.portId === port) || s.offices.some((o) => o.portId === port)) continue;
    const r = signAgent(s, port);
    if (!r.ok) throw new Error(`can't sign an agent at ${port}: ${r.reason}`);
  }
  const running = (event: EventId, gate: GateId, days: number): MarketEvent => ({
    id: newId(s, 'ev'), event, announcedDay: s.day - 5, startDay: s.day - 2, endDay: s.day + days, turnDay: null,
    twist: null, gate, waters: null, portIds: [], shipmentIds: [], ship: null, carrier: null, form: 1, late: null,
    card: { head: { key: `ev.${event}.name` }, body: { key: `ev.${event}.name` }, you: { key: `ev.${event}.name` } },
  });
  const at: Record<GateId, MarketEvent[]> = {
    suez: [running('stuck', 'suez', 6)],
    panama: [running('drought', 'panama', 80), running('stuck', 'panama', 9)],
    redSea: [running('conflict', 'redSea', 120)],
    malacca: [running('monster', 'malacca', 12)],
  };
  s.events = { rngState: s.rngState, schedule: [], live: Object.values(at).flat(), news: [], tipShown: true };
  pruneState(s);
  return { game: s, at };
}

/**
 * A Taipei company whose home Operations has late tasks (only the owner works there, in Sales), plus a second office
 * at Singapore with nobody in it, so one Operations header has a late badge and the other has none.
 */
export function lateOperations(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  const home = s.offices[0].id;
  const late = () => s.tasks.some((t) => t.officeId === home && t.dept === 'ops' && t.deadline < s.day);
  while (!late()) {
    if (s.day >= B.daysPerYear) throw new Error('no Operations task went late in a year');
    stepDay(s);
  }
  // The second office is given, so its cost is added to the cash.
  s.cash += B.offices.openCost;
  const r = openOffice(s, 'SIN');
  if (!r.ok) throw new Error(`can't open an office at Singapore: ${r.reason}`);
  pruneState(s);
  return s;
}

/**
 * `state` with `n` more won shipments at sea, sold by its first office, so that office shows spreadsheet overhead
 * (by default halfway from the free count to the full one: at least +15%). Each copies an existing shipment under a
 * new id; for layout checks only.
 */
export function withOverhead(s: GameState, n = B.overhead.free + (B.overhead.full - B.overhead.free) / 2): GameState {
  const model = s.shipments[0];
  if (!model) throw new Error('no shipment to copy');
  for (let i = 0; i < n; i++) {
    s.shipments.push({ ...model, id: newId(s, 's'), status: 'atSea', sellingOfficeId: s.offices[0].id });
  }
  return s;
}

/** The game the page has saved, read back from `localStorage` and expanded from its stored form. */
export async function storedGame(page: Page): Promise<GameState> {
  const stored = await page.evaluate((key) => window.localStorage.getItem(key), SAVE_KEY);
  const text = stored === null ? null : plainSaveText(stored);
  if (text === null) throw new Error('no readable save is stored');
  return unpackSave(JSON.parse(text)) as GameState;
}

/**
 * Stores `state` as the saved game before the page first loads. Only once per tab, so a reload loads what the game
 * itself saved.
 */
export async function seedSave(page: Page, state: GameState): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (window.sessionStorage.getItem('e2e-seeded')) return;
      window.sessionStorage.setItem('e2e-seeded', '1');
      window.localStorage.setItem(key, value);
    },
    [SAVE_KEY, JSON.stringify(state)],
  );
}

/**
 * A Taipei company on the day its first Sales task comes in, with `n` waiting Sales tasks at home (copies of that one)
 * and no others, for layout checks only: `crowdedSales(0)` and `crowdedSales(30)` differ only in that list. The owner
 * waits in Operations until then, so a quote isn't finished the day it comes in, and is back in Sales after.
 */
export function crowdedSales(n: number): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  const home = s.offices[0].id;
  const first = () => s.tasks.find((t) => t.officeId === home && t.dept === 'sales');
  moveOwner(s, 'ops');
  while (!first()) {
    if (s.day >= B.daysPerYear) throw new Error('no Sales task came in in a year');
    stepDay(s);
  }
  moveOwner(s, 'sales');
  const model = { ...first()!, assigneeId: null, progress: 0 };
  s.tasks = Array.from({ length: n }, () => ({ ...model, id: newId(s, 't') }));
  pruneState(s);
  return s;
}
