import { B } from './balance';
import { UPGRADES, type UpgradeId } from './catalog';
import { isRevealed, partOfUpgrade } from './guidance';
import { addLog } from './log';
import type { GameState, OwnedUpgrade, Result } from './types';

/**
 * Upgrades (§11): single items, tracks with levels, timed items and policies, bought in an office, a department
 * header, the hiring dialog or company-wide. Their effects reach the rules through the effects fold.
 */

/** One upgrade acting on a played day: a track at its highest level owned in that place. */
export interface ActingUpgrade { upgradeId: UpgradeId; level: number; officeId: string | null;
  untilDay: number | null }

/** Whether something bought on `startDay` and ended on `endDay` acts on played day `day`. */
function actsOn(startDay: number, endDay: number | null, day: number): boolean {
  return startDay < day && (endDay === null || day <= endDay);
}

/** The last played day a purchase acts: a timed item's run, a policy until it's switched off, else no end. */
function lastDay(owned: OwnedUpgrade): number | null {
  const days = UPGRADES[owned.upgradeId].days;
  if (days === undefined) return owned.endDay;
  const end = owned.startDay + days;
  return owned.endDay === null ? end : Math.min(end, owned.endDay);
}

/** The upgrades acting on played day `day`. Draws no random numbers. */
export function actingUpgrades(s: GameState, day: number): ActingUpgrade[] {
  const out: ActingUpgrade[] = [];
  // A track acts at the highest level owned in each place, not the sum of its levels.
  const tracks = new Map<string, ActingUpgrade>();
  for (const owned of s.upgrades) {
    const untilDay = lastDay(owned);
    if (!actsOn(owned.startDay, untilDay, day)) continue;
    const acting = { upgradeId: owned.upgradeId, level: owned.level, officeId: owned.officeId, untilDay };
    if (UPGRADES[owned.upgradeId].shape !== 'track') {
      out.push(acting);
      continue;
    }
    const key = `${owned.upgradeId}|${owned.officeId}`;
    const best = tracks.get(key);
    if (!best || owned.level > best.level) tracks.set(key, acting);
  }
  return [...out, ...tracks.values()];
}

/** Whether `level` is one of the upgrade's levels: a whole number from 1 to its `levels`. */
export function isUpgradeLevel(id: UpgradeId, level: number): boolean {
  return Number.isInteger(level) && level >= 1 && level <= UPGRADES[id].levels;
}

/** What a level costs: its one-time price and its monthly cost. Throws for a level the upgrade doesn't have. */
export function upgradeCost(id: UpgradeId, level: number): { price: number; monthly: number } {
  if (!isUpgradeLevel(id, level)) throw new Error(`${id} has no level ${level}`);
  const { price, monthly } = B.upgrades[id];
  return { price: price[level - 1], monthly: monthly[level - 1] };
}

/**
 * The level the player can buy next in a place: 1 for an item not owned, a track's next level, or null at a
 * track's top, while a single item is owned, a timed item still runs or a policy is on. A timed item that ran out
 * (its last day is today or earlier) can be bought again.
 */
export function nextLevel(s: GameState, id: UpgradeId, officeId: string | null): number | null {
  const upgrade = UPGRADES[id];
  const owned = s.upgrades.filter((u) => u.upgradeId === id && u.officeId === officeId);
  switch (upgrade.shape) {
    case 'track': {
      const top = owned.reduce((max, u) => Math.max(max, u.level), 0);
      return top >= upgrade.levels ? null : top + 1;
    }
    case 'timed':
      return owned.some((u) => s.day < u.startDay + upgrade.days!) ? null : 1;
    case 'policy':
      return owned.some((u) => u.endDay === null) ? null : 1;
    case 'single':
      return owned.length > 0 ? null : 1;
  }
}

/** Office and header items are bought for one of the player's offices; company and hiring items for none. */
export function rightPlace(s: GameState, id: UpgradeId, officeId: string | null): boolean {
  const where = UPGRADES[id].where;
  if (where === 'office' || where === 'dept') return officeId !== null && s.offices.some((o) => o.id === officeId);
  return officeId === null;
}

/**
 * Whether the upgrade records could have come from playing: every level is one the upgrade has, every record is in
 * its place, a single item is owned at most once per place, a track has each level at most once per place, and a
 * policy is on at most once. Timed items may repeat, as they're bought again once run out.
 */
export function upgradesFit(s: GameState): boolean {
  const seen = new Set<string>();
  for (const u of s.upgrades) {
    if (!isUpgradeLevel(u.upgradeId, u.level) || !rightPlace(s, u.upgradeId, u.officeId)) return false;
    const shape = UPGRADES[u.upgradeId].shape;
    const place = `${u.upgradeId}|${u.officeId}`;
    const key = shape === 'single' ? place : shape === 'track' ? `${place}|${u.level}`
      : shape === 'policy' && u.endDay === null ? `${place}|on` : null;
    if (key === null) continue;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Whether the next level of `id` can be bought in that place now; never while its part of the screen is hidden. */
export function canBuyUpgrade(s: GameState, id: UpgradeId, officeId: string | null): Result {
  if (!isRevealed(s, partOfUpgrade(id))) return { ok: false, reason: 'error.notYet' };
  if (!rightPlace(s, id, officeId)) return { ok: false, reason: 'error.wrongPlace' };
  const unlock = UPGRADES[id].unlockOffices;
  if (unlock !== undefined && s.offices.length < unlock) return { ok: false, reason: 'error.locked' };
  const level = nextLevel(s, id, officeId);
  if (level === null) return { ok: false, reason: 'error.alreadyBought' };
  if (s.cash < upgradeCost(id, level).price) return { ok: false, reason: 'error.cannotAfford' };
  return { ok: true };
}

/** Buys the next level of an item, track or timed item; it acts from the next played day. Policies use `setPolicy`. */
export function buyUpgrade(s: GameState, id: UpgradeId, officeId: string | null): Result {
  if (UPGRADES[id].shape === 'policy') throw new Error(`${id} is a policy: switch it with setPolicy`);
  const ok = canBuyUpgrade(s, id, officeId);
  if (!ok.ok) return ok;
  const level = nextLevel(s, id, officeId)!;
  const { price } = upgradeCost(id, level);
  s.cash -= price;
  s.yearTotals.upgrades += price;
  s.upgrades.push({ upgradeId: id, officeId, level, startDay: s.day, endDay: null });
  addLog(s, 'good', { key: 'log.upgradeBought', params: { upgrade: id } });
  return { ok: true };
}

/**
 * Switches a policy on (from the next played day) or off (it acts through today). A policy costs nothing up front:
 * its price is the lever it trades.
 */
export function setPolicy(s: GameState, id: UpgradeId, on: boolean): Result {
  if (UPGRADES[id].shape !== 'policy') throw new Error(`${id} is not a policy`);
  if (on) {
    const ok = canBuyUpgrade(s, id, null);
    if (!ok.ok) return ok;
    s.upgrades.push({ upgradeId: id, officeId: null, level: 1, startDay: s.day, endDay: null });
    addLog(s, 'info', { key: 'log.policyOn', params: { upgrade: id } });
    return { ok: true };
  }
  const current = s.upgrades.find((u) => u.upgradeId === id && u.endDay === null);
  if (!current) return { ok: false, reason: 'error.policyOff' };
  current.endDay = s.day;
  addLog(s, 'info', { key: 'log.policyOff', params: { upgrade: id } });
  return { ok: true };
}

/**
 * The monthly costs of every upgrade acting on the next played day: what the next month end charges, as nothing
 * bought while a day is on screen acts before then. A track costs its acting level's monthly cost.
 */
export function upgradeMonthlyCost(s: GameState): number {
  return actingUpgrades(s, s.day + 1).reduce((sum, a) => sum + upgradeCost(a.upgradeId, a.level).monthly, 0);
}

/**
 * Whether pruning may drop a purchase on `day`: a policy switched off or a timed item run out more than a month
 * ago. A policy's record bills its last days at the next month end (`payrollSalaries`), so it stays until then.
 */
export function upgradeIsGone(owned: OwnedUpgrade, day: number): boolean {
  const upgrade = UPGRADES[owned.upgradeId];
  if (upgrade.shape === 'policy') return owned.endDay !== null && owned.endDay < day - B.daysPerMonth;
  if (upgrade.shape === 'timed') return owned.startDay + upgrade.days! < day - B.daysPerMonth;
  return false;
}

const pct = (mul: number) => Math.round(Math.abs(mul - 1) * 100);

/**
 * The numbers an upgrade's `upgrade.<id>.effect` (and a policy's `.cost`) text shows at `level`, from `B`.
 * Percentages and counts are plain numbers; `from` and `to` are money.
 */
export function upgradeParams(id: UpgradeId, level: number): Record<string, number> {
  const U = B.upgrades;
  switch (id) {
    case 'officeEquipment':
      return { p: pct(U.officeEquipment.speedMul[level - 1]) };
    case 'espresso':
      return { p: pct(U.espresso.speedMul) };
    case 'printer':
      return { p: pct(U.printer.speedMul) };
    case 'standingDesk':
      return { p: pct(U.standingDesk.speedMul) };
    case 'openPlan':
      return { p: pct(U.openPlan.speedMul), n: -U.openPlan.capacityAdd, min: B.effects.minCapacity };
    case 'overtime':
      return { p: pct(U.overtime.speedMul), salary: pct(U.overtime.salaryMul) };
    case 'website':
      return { p: pct(U.website.requestMul[level - 1]) };
    case 'tradeShow':
      return { p: pct(U.tradeShow.requestMul) };
    case 'marketing':
      return { p: pct(U.marketing.newRequestMul) };
    case 'giftBaskets':
      return { p: pct(U.giftBaskets.repeatRequestMul) };
    case 'discountPricing':
      return { pts: Math.round(U.discountPricing.winBonus * 100), margin: pct(U.discountPricing.marginMul) };
    case 'rushRequests':
      return { p: pct(U.rushRequests.requestMul), quote: -U.rushRequests.quoteDeadlineAdd,
        booking: -U.rushRequests.bookingDeadlineAdd };
    case 'cheaperBuilding':
      return { rent: pct(U.cheaperBuilding.rentMul), p: pct(U.cheaperBuilding.newRequestMul) };
    case 'wallCalendar':
      return { from: B.penalties.opsMissFee, to: B.penalties.opsMissFee + U.wallCalendar.lateFeeAdd };
    case 'reminderLetters':
      return { from: B.penalties.invoiceLateFee, to: B.penalties.invoiceLateFee + U.reminderLetters.lateFeeAdd };
    case 'recruiter':
      return { n: B.hiring.candidatesPerRoll + U.recruiter.candidatesAdd, was: B.hiring.candidatesPerRoll };
    case 'jobBoard':
      return { from: B.hiring.rerollCost, to: B.hiring.rerollCost + U.jobBoard.rerollCostAdd };
    case 'agentGala':
      return { p: pct(U.agentGala.handlingMul) };
    case 'videoCalls':
      return { p: pct(U.videoCalls.workloadDiv) };
    case 'quoteTemplates':
      return { p: pct(U.quoteTemplates.quoteWorkloadMul) };
    case 'headsets':
      return { p: pct(U.headsets.speedMul) };
    case 'sharedInbox':
      return { d: U.sharedInbox.quoteDeadlineAdd };
    case 'salesTraining':
      return { pts: Math.round(U.salesTraining.winBonus * 100) };
  }
}
