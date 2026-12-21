import { B } from './balance';
import { addLog } from './log';
import { nextFloat } from './rng';
import type { Employee, GameState } from './types';

/** FNV-1a of a string, as a 32-bit integer. */
function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h | 0;
}

/**
 * How many stars a person can earn, 1 to 5, at the chances of `B.growth.potentialChance`. It is fixed by the run's
 * seed and the person's id, from one draw of a stream of its own, so it reads and writes no state: a roll's main
 * random stream stays as it was, and an older save loads to the same potentials every time.
 */
export function potentialOf(seed: number, id: string): number {
  const rngState = (hashId(id) ^ Math.imul(seed | 0, 0x9e3779b1) ^ 0x51a7e5) | 0;
  const r = nextFloat({ rngState });
  const chances = B.growth.potentialChance;
  let below = 0;
  for (let i = 0; i < chances.length; i++) {
    below += chances[i];
    if (r < below) return i + 1;
  }
  return chances.length;
}

/**
 * Gives a worked day to every employee but the owner who has at least one task on their desk today, a stalled one
 * included, and a star to those whose worked days reach the next one in `B.growth.starDays`, up to their potential.
 * Each person earning one gets a log line; when more than `B.growth.sharedLogOver` people in the company earn one on
 * the same day, they share one line instead.
 */
export function growStaff(s: GameState): void {
  // One pass over the tasks: a big company holds hundreds of people and tasks.
  const holders = new Set<string>();
  for (const t of s.tasks) if (t.assigneeId !== null) holders.add(t.assigneeId);
  const earned: Employee[] = [];
  for (const e of s.employees) {
    if (e.isOwner || !holders.has(e.id)) continue;
    e.workedDays += 1;
    if (e.stars < e.potential && e.workedDays >= B.growth.starDays[e.stars]) {
      earnStar(e);
      e.starDay = s.day;
      earned.push(e);
    }
  }
  if (earned.length > B.growth.sharedLogOver) {
    addLog(s, 'good', { key: 'log.starsEarned', params: { count: earned.length } });
    return;
  }
  for (const e of earned) {
    addLog(s, 'good', { key: 'log.starEarned', params: { name: e.name, n: e.stars, max: e.potential } });
  }
}

/**
 * One more star: speed grows by `starSpeed` of the speed hired with, Sales staff win `starWinRate` more often, and the
 * stars in `capacityAtStars` add 1 capacity.
 */
function earnStar(e: Employee): void {
  const g = B.growth;
  e.speed = (e.speed * (1 + g.starSpeed * (e.stars + 1))) / (1 + g.starSpeed * e.stars);
  if (e.dept === 'sales') e.winRate += g.starWinRate;
  e.stars += 1;
  if (g.capacityAtStars.some((star) => star === e.stars)) e.capacity += 1;
}

/**
 * The year-end raise (Raises in the design): every employee but the owner gets `raiseAll` of their salary, and
 * `raisePerStar` more for each star earned since the last year end. Call it after the year's report is recorded: the
 * month end that closed the year paid the old salaries, so the report's costs and profit stay as they are, and it gets
 * the raises that start now in `raises`, null when nobody got one. The log carries the same line, as a run with
 * "Pause for big moments" off shows no report.
 */
export function applyRaises(s: GameState): void {
  const g = B.growth;
  let total = 0;
  let top: { e: Employee; amount: number } | null = null;
  for (const e of s.employees) {
    if (e.isOwner) continue;
    const old = e.salary;
    e.salary = Math.round(old * (1 + g.raiseAll + g.raisePerStar * (e.stars - e.raiseStars)));
    e.raiseStars = e.stars;
    const amount = e.salary - old;
    total += amount;
    // The biggest by amount; on a tie the first id, in the order the engine sorts ids.
    if (amount > 0 && (!top || amount > top.amount || (amount === top.amount && e.id < top.e.id))) top = { e, amount };
  }
  const raises = top ? { total, topName: top.e.name, topOfficeId: top.e.officeId, topAmount: top.amount } : null;
  const report = s.yearReports.at(-1);
  if (report) report.raises = raises;
  if (raises) {
    addLog(s, 'info', { key: 'log.raises', params: { total, name: raises.topName, amount: raises.topAmount } });
  }
}
