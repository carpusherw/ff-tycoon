/**
 * The scripted runs behind the golden save fixtures (`npm run save-fixtures`). Each one plays the game the way the
 * app does: `createGame`, then `stepDay` with the player's actions in between (job ads, hires, closing the hiring
 * dialog, resuming after a year end, putting away news cards, signing agents, opening a second office, buying
 * software and upgrades), with no cash added. The state is then pruned as loading prunes it, so each fixture is what
 * a player who reloaded that day has saved.
 */
import { B } from '../src/rules/balance';
import { CATEGORY_OF, UPGRADES, type GoFreightId, type UpgradeId } from '../src/rules/catalog';
import { nextDayEffects } from '../src/rules/effects';
import { fixedMonthlyCosts } from '../src/rules/money';
import { coveredRegions, openOffice, signAgent } from '../src/rules/network';
import { endTour } from '../src/rules/guidance';
import { eventEffects } from '../src/rules/eventEffects';
import { closuresOn } from '../src/rules/eventStep';
import { letGo } from '../src/rules/letGo';
import { drawSchedule, type EventId } from '../src/rules/marketEvents';
import { createGame } from '../src/rules/newGame';
import { overheadAdd } from '../src/rules/overhead';
import { pruneState } from '../src/rules/prune';
import { dismissCard, isLaunched, launchDays, openSubscription, subscribe, subscribeCost } from '../src/rules/software';
import { cancelHiring, hireCandidate, startHiring } from '../src/rules/staff';
import { stepDay } from '../src/rules/step';
import { DEPTS, type Candidate, type DeptKey, type GameState } from '../src/rules/types';
import { buyUpgrade, nextLevel, setPolicy, upgradeCost } from '../src/rules/upgrades';
import { PORTS, route, type HomePortId, type PortId } from '../src/rules/world';

/**
 * How a scripted player plays: `software` buys software and office upgrades as it grows (on unless off). `events`
 * starts the game with market events, as the app does (off unless on); `everyDay` looks at the state after each day.
 * `start` acts on the new game before its first day, `staffing` hires and lets staff go at each month end in place
 * of the careful player's own rule (`carefulStaffing`), and `expanding` signs agents and opens offices in place of its
 * `expand`: the players of the survival and balance checks (`survival-players.ts`) use them.
 */
export interface PlayerOptions { software?: boolean; events?: boolean; everyDay?: (s: GameState) => void;
  start?: (s: GameState) => void; staffing?: (s: GameState) => void; expanding?: (s: GameState) => void }

/**
 * A department's open tasks at an office per unit of its capacity: above 1, its queue is longer than its staff can
 * take on.
 */
export function backlog(s: GameState, officeId: string, dept: DeptKey): number {
  const open = s.tasks.filter((t) => t.officeId === officeId && t.dept === dept).length;
  const capacity = s.employees
    .filter((e) => e.officeId === officeId && e.dept === dept)
    .reduce((sum, e) => sum + e.capacity, 0);
  return open / Math.max(capacity, 1);
}

export function busiestDept(s: GameState, officeId: string): DeptKey {
  return DEPTS.reduce((best, d) => (backlog(s, officeId, d) > backlog(s, officeId, best) ? d : best));
}

/** This month's fixed costs as the Money panel shows them: salaries, rent, software and upgrades. */
export function monthlyCosts(s: GameState): number {
  return fixedMonthlyCosts(s, nextDayEffects(s)).total;
}

/**
 * Posts a job ad for `dept` at an office (the home office unless named) and hires the candidate with the most work
 * per dollar; the dialog stays open unless `close`.
 */
export function hireInto(s: GameState, dept: DeptKey, close = true, officeId = s.offices[0].id): void {
  if (!startHiring(s, nextDayEffects(s), officeId, dept).ok) return;
  const value = (c: Candidate) => (c.speed * c.capacity) / c.salary;
  const best = s.hiring!.candidates.reduce((a, b) => (value(b) > value(a) ? b : a));
  hireCandidate(s, best.candidateId);
  if (close) cancelHiring(s);
}

/** The uncovered port the shortest sea route away from the home office, if any is left. */
export function nearestUncoveredPort(s: GameState): PortId | undefined {
  const home = s.offices[0].portId as PortId;
  const covered = coveredRegions(s);
  const km = (p: PortId) => route(home, p).distanceKm;
  return (Object.keys(PORTS) as PortId[])
    .filter((p) => !covered.has(PORTS[p].regionId))
    .sort((a, b) => km(a) - km(b) || a.localeCompare(b))[0];
}

/**
 * The far-end port of the home office's busiest lane: the one most of its shipments under way go to or come from.
 * `allowed` leaves out the ports it rejects.
 */
export function busiestLanePort(s: GameState, allowed: (p: PortId) => boolean = () => true): PortId | undefined {
  const home = s.offices[0];
  const counts = new Map<PortId, number>();
  for (const sh of s.shipments) {
    if (sh.sellingOfficeId !== home.id) continue;
    const far = (sh.fromPortId === home.portId ? sh.toPortId : sh.fromPortId) as PortId;
    if (!allowed(far)) continue;
    counts.set(far, (counts.get(far) ?? 0) + 1);
  }
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b))[0]?.[0];
}

/**
 * Expands at a month end, keeping 6 months of costs: signs an agent at the nearest uncovered port (one a month, so
 * the handling tasks it brings don't swamp the staff), then, once it can afford one, opens a second office at the
 * port of its busiest lane and hires Ops and Sales there.
 */
function expand(s: GameState): void {
  const near = nearestUncoveredPort(s);
  if (near && s.cash > monthlyCosts(s) * 6 + B.agents.signCost) signAgent(s, near);
  if (s.offices.length > 1 || s.cash <= monthlyCosts(s) * 6 + B.offices.openCost) return;
  const port = busiestLanePort(s);
  if (!port || !openOffice(s, port).ok) return;
  const officeId = s.offices[s.offices.length - 1].id;
  hireInto(s, 'ops', true, officeId);
  hireInto(s, 'sales', true, officeId);
}

const GOFREIGHT: readonly GoFreightId[] = ['gofreightFms', 'gofreightRms', 'gofreightAi'];

/** Whether `id` is the open product in its category. */
const owns = (s: GameState, id: GoFreightId) => openSubscription(s, CATEGORY_OF[id])?.productId === id;

/**
 * Buys software at a month end, keeping 6 months of costs: GoFreight FMS (a switch from Kludgeport if it has it),
 * then GoFreight RMS and AI, from the first month end after each launches. Before GoFreight FMS launches, it
 * subscribes to Kludgeport once any office's spreadsheet overhead is noticeable.
 */
function buySoftware(s: GameState): void {
  for (const id of GOFREIGHT) {
    if (owns(s, id)) continue;
    if (!isLaunched(s, id) || s.cash <= monthlyCosts(s) * 6 + subscribeCost(s, id).upfront) break;
    if (!subscribe(s, id).ok) break;
  }
  if (openSubscription(s, 'fms') || isLaunched(s, 'gofreightFms')) return;
  const noticeable = s.offices.some((o) => overheadAdd(s, o.id, s.day) >= B.overhead.noticeable);
  if (noticeable && s.cash > monthlyCosts(s) * 6) subscribe(s, 'legacyFms');
}

/** The upgrades the careful player buys in each office: office equipment level by level, and the wall calendar. */
const CAREFUL_UPGRADES: readonly UpgradeId[] = ['officeEquipment', 'wallCalendar'];

/** Buys the next level of each careful upgrade in each office, keeping 8 months of costs. */
function buyUpgrades(s: GameState): void {
  for (const office of s.offices) {
    for (const id of CAREFUL_UPGRADES) {
      const level = nextLevel(s, id, office.id);
      if (level !== null && s.cash > monthlyCosts(s) * 8 + upgradeCost(id, level).price) buyUpgrade(s, id, office.id);
    }
  }
}

/**
 * What the market events do to demand and price today, all of them together: `requests` multiplies new requests (a
 * tariff, a pandemic and a cover story act on it), `margin` multiplies margin (a peak, a fuel surcharge, a rate war
 * and a pandemic's boom). `cutting` is the events that pull a lever which ends up below 1, so a fuel surcharge in a
 * pandemic's boom is no downturn.
 */
export interface Slump { requests: number; margin: number; cutting: EventId[] }

export function slumpOn(s: GameState): Slump {
  const effects = eventEffects(s, s.day).filter(({ effect }) => effect.op === 'mul');
  const net = (lever: 'newRequests' | 'margin') =>
    effects.filter(({ effect }) => effect.lever === lever).reduce((m, { effect }) => m * effect.amount, 1);
  const requests = net('newRequests');
  const margin = net('margin');
  const cut = (lever: string) => (lever === 'margin' ? margin < 1 : lever === 'newRequests' && requests < 1);
  const cutting = effects.filter(({ effect }) => effect.amount < 1 && cut(effect.lever)).map(({ event }) => event);
  return { requests, margin, cutting: [...new Set(cutting)] };
}

/**
 * Whether market events leave requests or margin below normal today: a tariff's slump, a fuel surcharge, a rate war,
 * a pandemic's crash.
 */
export function inDownturn(s: GameState): boolean {
  const { requests, margin } = slumpOn(s);
  return requests < 1 || margin < 1;
}

/**
 * The brief's blunt rule: in a downturn, with cash under 4 months of costs, lets go the priciest employee of the
 * department with the shortest queue, keeping one person in each office's department (the owner counts, and stays).
 * Returns whether someone went.
 */
export function shedStaff(s: GameState): boolean {
  if (!inDownturn(s) || s.cash >= monthlyCosts(s) * 4) return false;
  const fx = nextDayEffects(s);
  let pick: { office: string; dept: DeptKey; queue: number } | null = null;
  for (const office of s.offices) {
    for (const dept of DEPTS) {
      const staff = s.employees.filter((e) => e.officeId === office.id && e.dept === dept);
      if (staff.length < 2 || !staff.some((e) => !e.isOwner)) continue;
      const queue = backlog(s, office.id, dept);
      if (!pick || queue < pick.queue) pick = { office: office.id, dept, queue };
    }
  }
  if (!pick) return false;
  const priciest = s.employees
    .filter((e) => e.officeId === pick.office && e.dept === pick.dept && !e.isOwner)
    .reduce((a, b) => (b.salary > a.salary ? b : a));
  return letGo(s, fx, priciest.id).ok;
}

/**
 * The careful player's staffing at a month end: unless it lets someone go in a downturn (`shedStaff`), it hires into
 * each office's department whose queue outgrew it, keeping 4 months of costs.
 */
function carefulStaffing(s: GameState): void {
  if (shedStaff(s)) return;
  for (const office of s.offices) {
    const dept = busiestDept(s, office.id);
    if (backlog(s, office.id, dept) > 1 && s.cash > monthlyCosts(s) * 4 + 5_000) hireInto(s, dept, true, office.id);
  }
}

/**
 * A careful player: at each month end, hires and lets staff go (`staffing`, or the careful player's own rule), then
 * expands (`expanding`, or its own `expand`), then (unless `software` is off) buys software and upgrades.
 */
function manage(s: GameState, software: boolean, opts: PlayerOptions): void {
  if (s.day % B.daysPerMonth !== 0) return;
  const { staffing = carefulStaffing, expanding = expand } = opts;
  staffing(s);
  expanding(s);
  if (!software) return;
  buySoftware(s);
  buyUpgrades(s);
}

/** Puts away every waiting news card, as a player pressing Later on each would; the news pause ends with them. */
function dismissCards(s: GameState): void {
  while (s.cards.length > 0) dismissCard(s);
}

/**
 * Plays to `day`, resuming after every year end and putting away every news card before it, as a player pressing
 * Resume and Later would.
 */
function playTo(s: GameState, day: number, opts: PlayerOptions = {}): void {
  const { software = true, everyDay } = opts;
  while (s.day < day && !s.ended) {
    stepDay(s);
    everyDay?.(s);
    if (s.day < day) {
      s.pauseReasons = s.pauseReasons.filter((r) => r !== 'yearEnd');
      dismissCards(s);
      manage(s, software, opts);
    }
  }
}

function newGame(seed: number, homePortId: HomePortId, events = false): GameState {
  return createGame({ seed, homePortId, mode: 'normal', events });
}

/**
 * A careful player's run from a new game to `day` (or until it ends), pruned as loading prunes it. It buys software
 * and upgrades unless `software` is false.
 */
export function carefulRun(seed: number, homePortId: HomePortId, day: number, opts: PlayerOptions = {}): GameState {
  const s = newGame(seed, homePortId, opts.events);
  opts.start?.(s);
  playTo(s, day, opts);
  pruneState(s);
  return s;
}

/** Prunes `s` as loading would; throws unless its run reached `day` and is still going, or `check` fails. */
function fixture(s: GameState, day: number, check?: [string, (s: GameState) => boolean]): GameState {
  if (s.day !== day || s.ended) throw new Error(`the run ended on day ${s.day}, before day ${day}`);
  if (check && !check[1](s)) throw new Error(`day ${day}: ${check[0]}`);
  pruneState(s);
  return s;
}

/** A fixture's file name (without `.json`): its day, four digits, then what it shows. */
const fileName = (day: number, name: string) => `day-${String(day).padStart(4, '0')}-${name}`;

/** The first month end after day `day`. */
const nextMonthEnd = (day: number) => (Math.floor(day / B.daysPerMonth) + 1) * B.daysPerMonth;

/** The day the month holding day `day` started after: its last month end. */
const lastMonthEnd = (day: number) => Math.floor(day / B.daysPerMonth) * B.daysPerMonth;

/** The M3 scenarios, each on a day picked from its seed's GoFreight launch days but the overhead one. */
function m3Fixtures(): Record<string, GameState> {
  // GoFreight FMS's launch day: its card is up and the news pause held.
  const cardDay = launchDays(2, 'normal').gofreightFms;
  const launchCard = newGame(2, 'RTM');
  playTo(launchCard, cardDay);

  // Seed 18 TPE has Kludgeport when GoFreight FMS launches (seed 2 did before format 7's salaries, seed 15 before staff
  // earned stars, seed 6 before the yearly raise). On the launch day the player reads the card and switches,
  // mid-month, so the save is a week into the cut-over with Kludgeport ended and its last month not billed yet.
  const switchDay = launchDays(18, 'normal').gofreightFms;
  const cutoverDay = switchDay + 7;
  if (cutoverDay >= nextMonthEnd(switchDay)) throw new Error(`the switch on day ${switchDay} is too near a month end`);
  const cutover = newGame(18, 'TPE');
  playTo(cutover, switchDay);
  dismissCards(cutover);
  const switched = subscribe(cutover, 'gofreightFms');
  if (!switched.ok) throw new Error(`day ${switchDay}: the switch to GoFreight FMS failed (${switched.reason})`);
  playTo(cutover, cutoverDay);

  // A player who never buys software, busy enough that paperwork was just lost (seed 27 before format 7's salaries,
  // seed 3 before staff earned stars, seed 9 before the yearly raise).
  const overheadDay = 1000;
  const overhead = newGame(5, 'RTM');
  playTo(overhead, overheadDay, { software: false });

  // The whole GoFreight set, ten days after the month end that bought AI. Then overtime on, a trade-show booth and
  // website I and II in the home office, five days before the save.
  const suiteBuyDay = nextMonthEnd(launchDays(1, 'normal').gofreightAi) + 10;
  const suiteDay = suiteBuyDay + 5;
  const suite = newGame(1, 'TPE');
  playTo(suite, suiteBuyDay);
  const home = suite.offices[0].id;
  for (const buy of [
    () => setPolicy(suite, 'overtime', true),
    () => buyUpgrade(suite, 'tradeShow', home),
    () => buyUpgrade(suite, 'website', home),
    () => buyUpgrade(suite, 'website', home),
  ]) {
    const bought = buy();
    if (!bought.ok) throw new Error(`day ${suiteBuyDay}: a purchase failed (${bought.reason})`);
  }
  playTo(suite, suiteDay);

  return {
    [fileName(cardDay, 'launch-card')]: fixture(launchCard, cardDay, [
      'needs a GoFreight FMS launch card and the news pause',
      (s) => s.cards.some((c) => c.kind === 'launch' && c.productId === 'gofreightFms') && s.pauseReasons.includes('news'),
    ]),
    [fileName(cutoverDay, 'cutover')]: fixture(cutover, cutoverDay, [
      'needs GoFreight FMS mid cut-over, replacing Kludgeport ended this month and not billed yet',
      (s) =>
        s.subscriptions.some((sub) => sub.productId === 'legacyFms' && sub.endDay === switchDay &&
          switchDay > lastMonthEnd(s.day)) &&
        s.subscriptions.some((sub) => sub.productId === 'gofreightFms' && sub.replaces === 'legacyFms' &&
          sub.startDay === switchDay && s.day - sub.startDay < B.software.cutover.switchDays),
    ]),
    [fileName(overheadDay, 'overhead')]: fixture(overhead, overheadDay, [
      'needs no software, an office past noticeable overhead and lost paperwork in the log',
      (s) =>
        s.subscriptions.length === 0 && s.upgrades.length === 0 &&
        s.offices.some((o) => overheadAdd(s, o.id, s.day) >= B.overhead.noticeable) &&
        s.log.some((l) => l.msg.key === 'log.paperworkLost'),
    ]),
    [fileName(suiteDay, 'gofreight-suite')]: fixture(suite, suiteDay, [
      'needs GoFreight FMS, RMS and AI, a policy on, a timed item running and a track at level 2',
      (s) =>
        GOFREIGHT.every((id) => owns(s, id)) &&
        s.upgrades.some((u) => UPGRADES[u.upgradeId].shape === 'policy' && u.endDay === null) &&
        s.upgrades.some((u) => UPGRADES[u.upgradeId].shape === 'timed' && u.startDay < s.day &&
          s.day <= u.startDay + UPGRADES[u.upgradeId].days!) &&
        s.upgrades.some((u) => UPGRADES[u.upgradeId].shape === 'track' && u.level === 2 &&
          !s.upgrades.some((v) => v.upgradeId === u.upgradeId && v.officeId === u.officeId && v.level > 2)),
    ]),
  };
}

/** File name (without `.json`) → state. */
export function buildSaveFixtures(): Record<string, GameState> {
  const fresh = newGame(1, 'TPE');

  // A new game with the tutorial on, saved before the tour was finished.
  const tour = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });

  // The same after the tour, on the day the department upgrades appear: their note is up and the news pause held.
  const guidedNote = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
  endTour(guidedNote);
  playTo(guidedNote, 60, { software: false });

  const early = newGame(2, 'SHA');
  playTo(early, 3);
  hireInto(early, 'ops');
  playTo(early, 12);
  hireInto(early, 'accounting');
  playTo(early, 40);

  // Mid-run with the hiring dialog open after one hire, so the session has a hired slot and two candidates.
  const hiringOpen = newGame(3, 'SIN');
  playTo(hiringOpen, 150);
  hireInto(hiringOpen, 'sales', false);

  // Day 360 as the year end paused it: its report is written and the Resume banner is up.
  const yearEnd = newGame(2, 'LAX');
  playTo(yearEnd, 360);

  const agentsSigned = newGame(1, 'TPE');
  playTo(agentsSigned, 500);

  const secondOffice = newGame(1, 'SHA');
  playTo(secondOffice, 1500);

  // A run with market events, as the app starts one: its first event, a fuel surcharge (days 227 to 293), has been
  // announced, has run and is over; the next is due on day 377.
  const withEvents = newGame(1, 'TPE', true);
  playTo(withEvents, 300);

  // Seed 2: seed 3 goes bankrupt before day 2000 under the M2 rules.
  const late = newGame(2, 'RTM');
  playTo(late, 2000);

  return {
    'day-0000-new-game': fixture(fresh, 0),
    'day-0000-tour': fixture(tour, 0, ['needs the tour pending', (s) => s.guidance?.tourPending === true]),
    'day-0060-guided-note': fixture(guidedNote, 60, [
      'needs the department upgrades note last in the cards and the news pause',
      (s) => {
        const last = s.cards.at(-1);
        return last?.kind === 'note' && last.part === 'deptUpgrades' && s.pauseReasons.includes('news');
      },
    ]),
    'day-0040-staff-hired': fixture(early, 40),
    'day-0150-hiring-open': fixture(hiringOpen, 150),
    'day-0300-events': fixture(withEvents, 300, [
      'needs events on, with the schedule consumed up to today: a downturn announced and its card read',
      (s) =>
        s.events !== null && s.events.tipShown && s.events.schedule.length > 0 && s.events.schedule[0].day > s.day &&
        drawSchedule(s.seed).schedule.some((e) => e.day <= s.day),
    ]),
    'day-0360-year-end': fixture(yearEnd, 360),
    'day-0500-agents-signed': fixture(agentsSigned, 500, [
      'no agent signed after the start',
      (s) => s.agents.some((a) => a.signedDay > 0),
    ]),
    'day-1500-second-office': fixture(secondOffice, 1500, [
      'needs a second office, a handling shipment under way and a charges task',
      (s) =>
        s.offices.length === 2 &&
        s.shipments.some((sh) => sh.kind === 'handling' && sh.status !== 'done') &&
        s.tasks.some((t) => t.kind === 'charges'),
    ]),
    'day-2000-late-game': fixture(late, 2000),
    ...m3Fixtures(),
    ...m6Fixtures(),
  };
}

/** The M6 scenarios, each a careful player's run with market events on, saved the first day its case holds. */
function m6Fixtures(): Record<string, GameState> {
  // Seed 3 Taipei: an incident task is open in Operations.
  const incidentDay = 213;
  const incident = newGame(3, 'TPE', true);
  playTo(incident, incidentDay);

  // Seed 2 Rotterdam: a port is closed, ships wait offshore for it and a booked shipment waits in port.
  const portDay = 376;
  const port = newGame(2, 'RTM', true);
  playTo(port, portDay);

  // Seed 2 Rotterdam again: a canal or strait is shut, and ships at sea sail the long way round it.
  const detourDay = 1296;
  const detour = newGame(2, 'RTM', true);
  playTo(detour, detourDay);

  const shutPorts = (s: GameState) =>
    new Set(closuresOn(s, s.day).flatMap((c) => ('port' in c.at && c.queue === null ? [c.at.port] : [])));
  return {
    [fileName(incidentDay, 'incident')]: fixture(incident, incidentDay, [
      'needs an open incident task',
      (s) => s.tasks.some((t) => t.kind === 'incident' && t.progress < t.workload),
    ]),
    [fileName(portDay, 'port-closed')]: fixture(port, portDay, [
      'needs a ship held offshore at a closed port and a ship waiting in port',
      (s) =>
        s.shipments.some((sh) => sh.status === 'atSea' && shutPorts(s).has(sh.voyage?.hold?.place ?? '')) &&
        s.shipments.some((sh) => sh.status === 'origin' && sh.readyDay !== null),
    ]),
    [fileName(detourDay, 'detour')]: fixture(detour, detourDay, [
      'needs a closed gate and a ship at sea on a detour',
      (s) =>
        closuresOn(s, s.day).some((c) => 'gate' in c.at && c.queue === null) &&
        s.shipments.some((sh) => sh.status === 'atSea' && sh.voyage?.path !== null && sh.voyage?.path !== undefined),
    ]),
  };
}
