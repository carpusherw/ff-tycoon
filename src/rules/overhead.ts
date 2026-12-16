import { B } from './balance';
import { CATEGORY_OF } from './catalog';
import { customerName } from './chain';
import type { EffectTable } from './effects';
import { addLog } from './log';
import { chance, pick } from './rng';
import type { GameState, ShipmentStatus } from './types';

/**
 * Growing without an FMS (§11): spreadsheet overhead and lost paperwork. Both scale with an office's active
 * shipments and stop the day any FMS acts.
 */

/** Won and not yet done: from the booking through the last invoice or local charges. A quote isn't a shipment yet. */
const ACTIVE: readonly ShipmentStatus[] = ['origin', 'atSea', 'destination'];

/** Active shipments an office sold or works an end of. */
export function activeShipments(s: GameState, officeId: string): number {
  let n = 0;
  for (const sh of s.shipments) {
    if (!ACTIVE.includes(sh.status)) continue;
    if (sh.sellingOfficeId === officeId ||
      (sh.origin.kind === 'office' && sh.origin.officeId === officeId) ||
      (sh.destination.kind === 'office' && sh.destination.officeId === officeId)) n += 1;
  }
  return n;
}

/** Whether any FMS acts on played day `day` (a subscription acts after its start day, through its end day). */
function fmsActs(s: GameState, day: number): boolean {
  return s.subscriptions.some((sub) => CATEGORY_OF[sub.productId] === 'fms' && sub.startDay < day &&
    (sub.endDay === null || day <= sub.endDay));
}

/** How far a save carried over from M2 has ramped in on `day`, from 0 to 1; always 1 for a new game. */
function rampOf(s: GameState, day: number): number {
  if (s.overheadRampFrom === null) return 1;
  return Math.min(1, Math.max(0, (day - s.overheadRampFrom) / B.overhead.rampDays));
}

/** The active-shipment count where overhead becomes noticeable, before any ramp (45). */
const NOTICEABLE_AT = B.overhead.free + (B.overhead.noticeable * (B.overhead.full - B.overhead.free)) /
  B.overhead.fullAdd;

/**
 * Spreadsheet overhead's extra share of work on every task in an office on played day `day` (0.3 is +30%), 0 while
 * any FMS acts. The effects fold turns it into a workload multiplier of `1 + overheadAdd`.
 */
export function overheadAdd(s: GameState, officeId: string, day: number): number {
  if (fmsActs(s, day)) return 0;
  const { free, full, fullAdd, maxAdd } = B.overhead;
  const n = activeShipments(s, officeId);
  return Math.min(maxAdd, (fullAdd * Math.max(0, n - free)) / (full - free)) * rampOf(s, day);
}

/** An office's daily chance of lost paperwork on `day`, while its overhead is noticeable. */
export function lostChance(s: GameState, officeId: string, day: number): number {
  const { base, perShipment, max } = B.overhead.lost;
  const n = activeShipments(s, officeId);
  return Math.min(max, base + perShipment * Math.max(0, n - NOTICEABLE_AT)) * rampOf(s, day);
}

/** The overhead an office's department headers show (0.18 is "+18%"), or null below noticeable. */
export function overheadTag(fx: EffectTable, officeId: string): number | null {
  const effect = fx.effects.find((e) => e.source.kind === 'overhead' && e.officeId === officeId);
  const share = effect ? effect.amount - 1 : 0;
  return share >= B.overhead.noticeable ? share : null;
}

/** The first day any office's overhead is noticeable, says so once, naming an FMS as the fix. */
export function noticeOverhead(s: GameState, fx: EffectTable): void {
  if (s.overheadNoticed) return;
  for (const office of s.offices) {
    const share = overheadTag(fx, office.id);
    if (share === null) continue;
    s.overheadNoticed = true;
    addLog(s, 'bad', { key: 'log.overheadNoticed', params: { city: office.portId, pct: Math.round(share * 100) } });
    return;
  }
}

/**
 * Each office with noticeable overhead may lose one task with progress: it goes back to the queue with its progress
 * reset and its deadline kept. Offices below noticeable roll nothing, so a small company draws no random numbers.
 */
export function lostPaperwork(s: GameState, fx: EffectTable): void {
  for (const office of s.offices) {
    if (overheadTag(fx, office.id) === null) continue;
    if (!chance(s, lostChance(s, office.id, fx.day))) continue;
    // An incident is extra work an event brought, not paperwork a spreadsheet can lose.
    const started = s.tasks.filter((t) => t.officeId === office.id && t.progress > 0 && t.kind !== 'incident');
    if (started.length === 0) continue;
    const task = pick(s, started);
    task.progress = 0;
    task.assigneeId = null;
    const shipment = s.shipments.find((sh) => sh.id === task.shipmentId);
    const customer = shipment ? customerName(s, shipment) : '';
    addLog(s, 'bad', { key: 'log.paperworkLost', params: { task: task.kind, customer } });
  }
}
