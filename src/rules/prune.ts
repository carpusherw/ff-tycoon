import { B } from './balance';
import type { GameState } from './types';
import { upgradeIsGone } from './upgrades';

/**
 * Drops history nothing reads any more, so the state (and the save) stays small over a 10-year run:
 * - finished shipments (done or lost) that no task or live market event points at. Only shipments under way are
 *   advanced by the rules or drawn on the map; a finished one may still have an incident task, or be named by an
 *   event still running.
 * - revenue and deliveries older than a year. The longest window anything reads is the last 360 days
 *   (company value); the year report reads the year ending today, cash flow and shipments per operator the last
 *   30 days.
 * - prospects no shipment points at.
 * - subscriptions that ended before the last month: their last month is already billed.
 * - policies switched off and timed upgrades that ran out more than a month ago: a policy's last days are billed at
 *   the month end after it's switched off.
 * The quote counters, year reports and log are kept as they are.
 */
export function pruneState(s: GameState): void {
  const since = s.day - B.daysPerYear;
  const tasked = new Set([...s.tasks.map((t) => t.shipmentId), ...(s.events?.live.flatMap((e) => e.shipmentIds) ?? [])]);
  s.shipments = s.shipments.filter((sh) => (sh.status !== 'done' && sh.status !== 'lost') || tasked.has(sh.id));
  const quoted = new Set(s.shipments.map((sh) => sh.customerId));
  s.customers = s.customers.filter((c) => c.status === 'active' || quoted.has(c.id));
  s.stats.revenue = s.stats.revenue.filter((r) => r.day > since);
  s.stats.delivered = s.stats.delivered.filter((d) => d.day > since);
  s.subscriptions = s.subscriptions.filter((sub) => sub.endDay === null || sub.endDay >= s.day - B.daysPerMonth);
  s.upgrades = s.upgrades.filter((u) => !upgradeIsGone(u, s.day));
}
