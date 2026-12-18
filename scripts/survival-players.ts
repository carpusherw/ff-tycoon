/**
 * The players of the survival check (`npm run simulate-events`, §12's anti-goal) and the balance check
 * (`npm run balance`, §14). Each is the fixtures' careful player (`save-fixtures.ts`), who buys, expands and keeps
 * reserves the same way, with its own staffing at a month end. They all start with an Ops and an Accounting hire, as
 * the careful player alone goes bankrupt in about half its runs without any events: the owner sells, but nothing ships
 * or gets invoiced. Changing them never redraws a fixture.
 */
import { B } from '../src/rules/balance';
import { letGo } from '../src/rules/letGo';
import { nextDayEffects } from '../src/rules/effects';
import { openOffice, signAgent } from '../src/rules/network';
import type { DeptKey, GameState } from '../src/rules/types';
import { PORTS } from '../src/rules/world';
import {
  backlog, busiestDept, busiestLanePort, hireInto, inDownturn, monthlyCosts, nearestUncoveredPort, shedStaff, slumpOn,
  type PlayerOptions,
} from './save-fixtures';

/** The owner sells; nothing ships or gets invoiced without Ops and Accounting. */
function starterHires(s: GameState): void {
  hireInto(s, 'ops');
  hireInto(s, 'accounting');
}

/**
 * Whether an office's department is losing work: Sales is whenever its queue outgrew it, as quotes expire; Ops and
 * Accounting when a task in it is already late.
 */
function losingWork(s: GameState, officeId: string, dept: DeptKey): boolean {
  return dept === 'sales' || s.tasks.some((t) => t.officeId === officeId && t.dept === dept && t.late);
}

/**
 * Hires to the workload, in a downturn too: into each office's busiest department whose queue outgrew it, keeping 1
 * month of costs where that department is losing work and 4 elsewhere (plus $5,000 either way).
 */
function hireToWorkload(s: GameState): void {
  for (const office of s.offices) {
    const dept = busiestDept(s, office.id);
    const months = losingWork(s, office.id, dept) ? 1 : 4;
    if (backlog(s, office.id, dept) > 1 && s.cash > monthlyCosts(s) * months + 5_000) {
      hireInto(s, dept, true, office.id);
    }
  }
}

/** The runs whose current downturn has already cost someone their job. */
const shedThisDownturn = new WeakSet<GameState>();

/**
 * Lets someone go the way a careful owner would: only while requests are down (a tariff's slump or a pandemic's crash;
 * a margin cut leaves the work as it was), with cash under 4 months of costs, at most one person a downturn, and only
 * someone with no task in hand, in a department whose queue is at most half its capacity: the priciest such employee.
 * Returns whether someone went.
 */
function shedSensibly(s: GameState): boolean {
  if (!inDownturn(s)) shedThisDownturn.delete(s);
  if (shedThisDownturn.has(s) || slumpOn(s).requests >= 1 || s.cash >= monthlyCosts(s) * 4) return false;
  const busy = new Set(s.tasks.map((t) => t.assigneeId));
  const idle = s.employees.filter((e) => {
    if (e.isOwner || busy.has(e.id) || backlog(s, e.officeId, e.dept) > 0.5) return false;
    return s.employees.filter((x) => x.officeId === e.officeId && x.dept === e.dept).length > 1;
  });
  if (idle.length === 0) return false;
  const priciest = idle.reduce((a, b) => (b.salary > a.salary ? b : a));
  if (!letGo(s, nextDayEffects(s), priciest.id).ok) return false;
  shedThisDownturn.add(s);
  return true;
}

/** Hires into each office's busiest department whose queue outgrew it, keeping only 1 month of costs. */
function hireFast(s: GameState): void {
  for (const office of s.offices) {
    const dept = busiestDept(s, office.id);
    if (backlog(s, office.id, dept) > 1 && s.cash > monthlyCosts(s)) hireInto(s, dept, true, office.id);
  }
}

/** The most offices the fast player runs, the home office included. */
const FAST_OFFICES = 4;

/**
 * Expands as fast as cash allows at a month end: signs an agent at the nearest uncovered port, keeping 1 month of
 * costs, then opens an office at the port of the home office's busiest lane whose region has none, keeping 2, and
 * hires Ops and Sales there.
 */
function expandFast(s: GameState): void {
  const near = nearestUncoveredPort(s);
  if (near && s.cash > monthlyCosts(s) + B.agents.signCost) signAgent(s, near);
  if (s.offices.length >= FAST_OFFICES || s.cash <= monthlyCosts(s) * 2 + B.offices.openCost) return;
  const port = busiestLanePort(s, (p) => !s.offices.some((o) => o.regionId === PORTS[p].regionId));
  if (!port || !openOffice(s, port).ok) return;
  const officeId = s.offices[s.offices.length - 1].id;
  hireInto(s, 'ops', true, officeId);
  hireInto(s, 'sales', true, officeId);
}

/**
 * `steady` hires to its workload and never lets anyone go: the main measure. `sensible` also lets someone idle go in
 * a fall in requests (`shedSensibly`). `blunt` lets staff go by the brief's rule (`shedStaff`), every month end of a
 * downturn. After a month end that let someone go, a player hires again from the next one, once there is work.
 * `careful` is the fixtures' own player, without the starter hires (opt in with `--players careful`). `offAs` names
 * the player whose events-off runs stand for this one's: with no events there is no downturn, so it plays them alike.
 * The balance check adds `spreadsheets`, `steady` without software or upgrades, and `fast`, which hires on 1 month of
 * costs and expands as fast as cash allows (`expandFast`).
 */
export const PLAYERS = {
  steady: { opts: { start: starterHires, staffing: hireToWorkload } },
  sensible: {
    opts: { start: starterHires, staffing: (s: GameState) => void (shedSensibly(s) || hireToWorkload(s)) },
    offAs: 'steady',
  },
  blunt: {
    opts: { start: starterHires, staffing: (s: GameState) => void (shedStaff(s) || hireToWorkload(s)) },
    offAs: 'steady',
  },
  careful: { opts: {} },
  spreadsheets: { opts: { start: starterHires, staffing: hireToWorkload, software: false } },
  fast: { opts: { start: starterHires, staffing: hireFast, expanding: expandFast } },
} as const satisfies Record<string, { opts: PlayerOptions; offAs?: string }>;
export type PlayerId = keyof typeof PLAYERS;

/** The players a check plays unless told otherwise. */
export const MAIN_PLAYERS: readonly PlayerId[] = ['steady', 'sensible', 'blunt'];
