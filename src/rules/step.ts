import { B } from './balance';
import { advanceShipments, customersById, onTaskCompleted, shipmentsById } from './chain';
import { handleMissedDeadlines } from './deadlines';
import { generateRequests } from './demand';
import { closuresOn, stepEvents } from './eventStep';
import { revealDue } from './guidance';
import { foldEffects } from './effects';
import { generateHandling } from './handling';
import { applyRaises, growStaff } from './growth';
import { addLog } from './log';
import { monthEnd } from './money';
import { lostPaperwork, noticeOverhead } from './overhead';
import { pruneState } from './prune';
import { announceLaunches, rollOutage, startSoftwareDay } from './software';
import type { GameState } from './types';
import { settleVoyages } from './voyage';
import { assignTasks, progressTasks } from './work';
import { recordYearReport } from './yearReport';

/** Plays one in-game day. Does nothing once the run has ended (completed or bankrupt). */
export function stepDay(s: GameState): void {
  if (s.ended) return;
  s.day += 1;
  startSoftwareDay(s);
  stepEvents(s);
  // What is shut today: departures, course choices and quotes read it.
  const today = closuresOn(s, s.day);
  // Folded once: every rule reads today's levers from this table.
  const fx = foldEffects(s, s.day, { outage: rollOutage(s) });
  announceLaunches(s, fx);
  advanceShipments(s, fx, today);
  generateRequests(s, fx, today);
  generateHandling(s, fx);
  assignTasks(s, fx);
  // Before the day's work, so a task assigned and finished today still counts as a worked day.
  growStaff(s);
  // Built once: finishing a task adds no shipment and no customer.
  const shipments = shipmentsById(s);
  const customers = customersById(s);
  for (const task of progressTasks(s, fx)) onTaskCompleted(s, fx, task, today, shipments, customers);
  noticeOverhead(s, fx);
  lostPaperwork(s, fx);
  assignTasks(s, fx);
  handleMissedDeadlines(s, fx);
  // After every arrival and departure of the day, so a ship that sailed today is readied for tomorrow too. It reads
  // tomorrow's closures, the day it looks at; nothing after it sends a ship to sea.
  settleVoyages(s, closuresOn(s, s.day + 1));
  if (s.day % B.daysPerMonth === 0) {
    monthEnd(s, fx);
    pruneState(s);
  }
  // The year is reported even when its last month end just bankrupted the company.
  if (s.day % B.daysPerYear === 0) recordYearReport(s);
  if (s.day % B.daysPerYear === 0 && !s.ended) {
    // With auto-pause off nobody answers a year end until Resume, so one is kept, not one per year.
    if (!s.pauseReasons.includes('yearEnd')) s.pauseReasons.push('yearEnd');
    addLog(s, 'info', { key: 'log.yearEnd', params: { year: s.day / B.daysPerYear } });
    // After the report, so the year keeps the salaries it paid; none at the last year end, where the run ends.
    if (s.day < B.runDays) applyRaises(s);
  }
  // After the month end and the year report, so on day 360 the report waits for the Software note.
  revealDue(s);
  if (s.day >= B.runDays && !s.ended) {
    s.ended = { reason: 'completed', day: s.day };
    s.pauseReasons.push('runEnded');
  }
}
