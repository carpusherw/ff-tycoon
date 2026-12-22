import { B } from './balance';
import { rerollCostOf, rollSizeOf, type EffectTable } from './effects';
import { potentialOf } from './growth';
import { showTip } from './guidance';
import { newId } from './ids';
import { addLog } from './log';
import { PERSON_NAMES } from './personNames';
import { pick, randInt, randRange } from './rng';
import type { Candidate, DeptKey, GameState, HiringSession, Result } from './types';
import { unassignAll } from './work';
import { COUNTRIES, REGIONS } from './world';

/** The country an office is in (a key of `COUNTRIES`). */
export function officeCountry(s: GameState, officeId: string): string {
  const office = s.offices.find((o) => o.id === officeId);
  if (!office) throw new Error(`Unknown office ${officeId}`);
  return REGIONS[office.regionId].country;
}

function officePool(s: GameState, officeId: string): { salaryMult: number; skillMult: number } {
  return COUNTRIES[officeCountry(s, officeId)].pool;
}

/**
 * A name from the office's country list, in one random draw. It skips the names already in this roll and those of
 * everyone working in the office; once the office has used every name, any name not already in the roll may come
 * again.
 */
function rollName(s: GameState, officeId: string, rolled: readonly string[]): string {
  const list = PERSON_NAMES[officeCountry(s, officeId)];
  const inRoll = new Set(rolled);
  const working = new Set(s.employees.filter((e) => e.officeId === officeId).map((e) => e.name));
  const unused = list.filter((n) => !inRoll.has(n) && !working.has(n));
  if (unused.length > 0) return pick(s, unused);
  const notInRoll = list.filter((n) => !inRoll.has(n));
  return pick(s, notInRoll.length > 0 ? notInRoll : list);
}

function position(value: number, min: number, max: number): number {
  return max === min ? 0 : (value - min) / (max - min);
}

/**
 * Rolls one candidate from the office's country pool. Speed and win rate are scaled by the
 * pool's `skillMult`; capacity is an integer drawn from the department's range, unscaled.
 * The asking salary rises with quality: the mean position of each rolled stat in its range. It rises a little with
 * the candidate's potential, which comes from their id and draws nothing from the main stream, and by
 * `askingPerYear` for each year of the game. The name comes from the country's list and is none of `rolled`, the
 * names already in this roll.
 */
export function rollCandidate(s: GameState, officeId: string, dept: DeptKey, rolled: readonly string[] = []): Candidate {
  const { salaryMult, skillMult } = officePool(s, officeId);
  const h = B.hiring;

  const [sMin, sMax] = [h.speed[0] * skillMult, h.speed[1] * skillMult];
  const speed = randRange(s, sMin, sMax);
  const [cMin, cMax] = h.capacity[dept];
  const capacity = randInt(s, cMin, cMax);
  const parts = [position(speed, sMin, sMax), position(capacity, cMin, cMax)];

  let winRate = 0;
  if (dept === 'sales') {
    const [wMin, wMax] = [h.winRate[0] * skillMult, h.winRate[1] * skillMult];
    winRate = randRange(s, wMin, wMax);
    parts.push(position(winRate, wMin, wMax));
  }

  const quality = parts.reduce((a, b) => a + b, 0) / parts.length;
  const candidateId = newId(s, 'k');
  const potential = potentialOf(s.seed, candidateId);
  const g = B.growth;
  const years = Math.floor(s.day / B.daysPerYear);
  const salary = Math.round(
    h.baseSalary[dept] * salaryMult * (0.75 + 0.5 * quality) * (1 + g.potentialSalary * potential) *
      (1 + g.askingPerYear) ** years,
  );
  return { candidateId, name: rollName(s, officeId, rolled), speed, capacity, winRate, salary, potential };
}

function rollAll(s: GameState, officeId: string, dept: DeptKey, rollSize: number): Candidate[] {
  const roll: Candidate[] = [];
  for (let i = 0; i < rollSize; i++) roll.push(rollCandidate(s, officeId, dept, roll.map((c) => c.name)));
  return roll;
}

/** Pays for a job ad and opens a hiring session with a fresh roll of candidates; one session at a time. */
export function startHiring(s: GameState, fx: EffectTable, officeId: string, dept: DeptKey): Result {
  if (s.hiring) return { ok: false, reason: 'error.hiringOpen' };
  if (s.cash < B.hiring.jobAdCost) return { ok: false, reason: 'error.cannotAfford' };
  s.cash -= B.hiring.jobAdCost;
  s.yearTotals.hiring += B.hiring.jobAdCost;
  const rollSize = rollSizeOf(fx);
  s.hiring = { officeId, dept, candidates: rollAll(s, officeId, dept, rollSize), hired: [], rollSize };
  // The first hiring dialog of a guided run explains the candidates' stars.
  showTip(s, 'potential');
  return { ok: true };
}

export type HiringSlot =
  | { kind: 'open'; candidate: Candidate }
  | { kind: 'hired'; name: string; employeeId: string };

/**
 * The roll in the order it was rolled: each place holds a candidate still on offer or the one hired there.
 * Loading checks that the places add up; if they ever don't, every candidate on offer is still listed once
 * (any left over go at the end) and a hire that has no place left is dropped.
 */
export function hiringSlots(session: HiringSession): HiringSlot[] {
  const total = session.candidates.length + session.hired.length;
  const slots: HiringSlot[] = [];
  let next = 0;
  for (let slot = 0; slot < total; slot++) {
    const hired = session.hired.find((h) => h.slot === slot);
    if (hired) slots.push({ kind: 'hired', name: hired.name, employeeId: hired.employeeId });
    else if (next < session.candidates.length) slots.push({ kind: 'open', candidate: session.candidates[next++] });
  }
  for (; next < session.candidates.length; next++) slots.push({ kind: 'open', candidate: session.candidates[next] });
  return slots;
}

/** Pays to replace every candidate in the open session. */
export function rerollCandidates(s: GameState, fx: EffectTable): Result {
  const session = s.hiring;
  if (!session) return { ok: false, reason: 'error.noHiring' };
  const cost = rerollCostOf(fx);
  if (s.cash < cost) return { ok: false, reason: 'error.cannotAfford' };
  s.cash -= cost;
  s.yearTotals.hiring += cost;
  session.rollSize = rollSizeOf(fx);
  session.candidates = rollAll(s, session.officeId, session.dept, session.rollSize);
  session.hired = [];
  return { ok: true };
}

/**
 * Hires a candidate from the open session into its office and department. The rest of the roll stays
 * on offer. Hiring the last one leaves the session open with every slot hired, so the player can still
 * re-roll; only `cancelHiring` ends it.
 */
export function hireCandidate(s: GameState, candidateId: string): Result {
  const session = s.hiring;
  if (!session) return { ok: false, reason: 'error.noHiring' };
  const c = session.candidates.find((x) => x.candidateId === candidateId);
  if (!c) return { ok: false, reason: 'error.noCandidate' };
  const slot = hiringSlots(session).findIndex((x) => x.kind === 'open' && x.candidate === c);
  const employeeId = newId(s, 'e');
  s.employees.push({
    id: employeeId,
    name: c.name,
    officeId: session.officeId,
    dept: session.dept,
    isOwner: false,
    salary: c.salary,
    hiredDay: s.day,
    speed: c.speed,
    capacity: c.capacity,
    winRate: c.winRate,
    potential: c.potential,
    stars: 0,
    workedDays: 0,
    starDay: null,
    hiredSalary: c.salary,
    raiseStars: 0,
  });
  session.candidates = session.candidates.filter((x) => x !== c);
  session.hired.push({ slot, name: c.name, employeeId });
  addLog(s, 'good', { key: 'log.hired', params: { name: c.name } });
  return { ok: true };
}

/** Closes the hiring session; the money already spent is not refunded. */
export function cancelHiring(s: GameState): void {
  s.hiring = null;
}

/**
 * Moves the owner to a department of `officeId` (by default their own office); their open tasks go back to the
 * queue with progress kept. An unknown office does nothing.
 */
export function moveOwner(s: GameState, dept: DeptKey, officeId?: string): void {
  const owner = s.employees.find((e) => e.isOwner);
  if (!owner) return;
  const to = officeId ?? owner.officeId;
  if (!s.offices.some((o) => o.id === to)) return;
  unassignAll(s, owner.id);
  owner.officeId = to;
  owner.dept = dept;
}
