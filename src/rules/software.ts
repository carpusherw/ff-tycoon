import { B } from './balance';
import { AI_PARENTS, CATEGORY_OF, PRODUCTS, type Category, type GoFreightId, type ProductId } from './catalog';
import { deliveredSince, soldSince } from './chain';
import type { EffectTable } from './effects';
import { isRevealed } from './guidance';
import { addLog } from './log';
import { chance, pick, randInt } from './rng';
import type { GameState, Mode, NewsCard, Result, Subscription } from './types';

/**
 * Software subscriptions (§11): GoFreight's launch dates and launch cards, subscribing, switching, cancelling,
 * renewal, dependent products ending together, month-end billing and Kludgeport's outage days. What a product does while it acts is in
 * the effects fold (effects.ts); this file decides what the player owns and what it costs.
 *
 * Prices are per shipment (§14, Balance): a month end bills each product on the shipments delivered that month, every
 * one for an FMS or GoFreight AI (agents' shipments too), only the ones the company sold for an RMS. A monthly figure
 * shown before then (the Money panel, the previews, the early-exit fee) is an estimate: the price × the shipments of
 * the last 30 days. Every preview here is what the action charges: the rules call the same functions.
 */

const SW = B.software;
const GOFREIGHT_IDS: readonly GoFreightId[] = ['gofreightFms', 'gofreightRms', 'gofreightAi'];

/**
 * The day each GoFreight product launches: the first days of years 3, 4 and 6, each moved by up to `jitterDays`,
 * never before day 1. The dates come from their own stream derived from the seed, so the main stream never moves.
 * Easy has every product from day 0.
 */
export function launchDays(seed: number, mode: Mode): Record<GoFreightId, number> {
  if (mode === 'easy') return { gofreightFms: 0, gofreightRms: 0, gofreightAi: 0 };
  const rng = { rngState: (seed ^ 0x6f5e7a11) | 0 };
  const { jitterDays } = SW.launch;
  const days = {} as Record<GoFreightId, number>;
  for (const id of GOFREIGHT_IDS) days[id] = Math.max(1, SW.launch[id] + randInt(rng, -jitterDays, jitterDays));
  return days;
}

/** The GoFreight products launched by day `day`, in launch order. */
export function launchedProducts(seed: number, mode: Mode, day: number): GoFreightId[] {
  const days = launchDays(seed, mode);
  return GOFREIGHT_IDS.filter((id) => days[id] <= day);
}

/** Rival products are always on the list; a GoFreight product from its launch day. */
export function isLaunched(s: GameState, id: ProductId): boolean {
  if (PRODUCTS[id].maker === 'rival') return true;
  return s.day >= launchDays(s.seed, s.mode)[id as GoFreightId];
}

/** Whether a subscription still counts as the player's on day `s.day`: not ended, or ending on a later day. */
function isOpen(s: GameState, sub: Subscription): boolean {
  return sub.endDay === null || sub.endDay > s.day;
}

/** The open subscription in a category; there is at most one. */
export function openSubscription(s: GameState, category: Category): Subscription | null {
  return s.subscriptions.find((sub) => CATEGORY_OF[sub.productId] === category && isOpen(s, sub)) ?? null;
}

function openSubscriptionTo(s: GameState, id: ProductId): Subscription | null {
  return s.subscriptions.find((sub) => sub.productId === id && isOpen(s, sub)) ?? null;
}

/** A product's price per shipment on played day `day`. Gravalith's rises each year. */
export function pricePerShipment(id: ProductId, day: number): number {
  const product = SW.products[id];
  if (!('yearlyPriceMul' in product)) return product.price;
  const years = Math.max(0, Math.floor((day - 1) / B.daysPerYear));
  return Math.round(product.price * product.yearlyPriceMul ** years);
}

/**
 * The day whose month the next bill covers. Prices only change at a month's first day, so the next played day's price
 * is the price of the next month end's bill.
 */
const billingDay = (s: GameState) => s.day + 1;

/**
 * The shipments a product bills, from the 30 days ending today: every delivery for an FMS or GoFreight AI, only the
 * company's own sales for an RMS. At a month end that is the month's deliveries.
 */
export function usualShipments(s: GameState, id: ProductId): number {
  const since = s.day - B.daysPerMonth;
  return CATEGORY_OF[id] === 'rms' ? soldSince(s, since) : deliveredSince(s, since);
}

/** What a product would bill a month at the last 30 days' shipments, at the next month end's price. */
export function monthlyEstimate(s: GameState, id: ProductId): number {
  return pricePerShipment(id, billingDay(s)) * usualShipments(s, id);
}

/** The monthly software bill for the open products, at the last 30 days' shipments. */
export function softwareMonthlyCost(s: GameState): number {
  let total = 0;
  for (const sub of s.subscriptions) if (isOpen(s, sub)) total += monthlyEstimate(s, sub.productId);
  return total;
}

/** Whether `sub` acts on any played day from `from` to `to`. */
function actsBetween(sub: Subscription, from: number, to: number): boolean {
  return Math.max(from, sub.startDay + 1) <= Math.min(to, sub.endDay ?? to);
}

/** The products a month end on day `day` bills: each one acting on any day of the month, once. */
function billedProducts(subs: readonly Subscription[], day: number): Set<ProductId> {
  const from = day - B.daysPerMonth + 1;
  return new Set(subs.filter((sub) => actsBetween(sub, from, day)).map((sub) => sub.productId));
}

/**
 * The software bill at a month end on day `s.day`: each product acting on any day of the month is billed once, even
 * if it was cancelled and bought again, on all of the month's shipments, even if it acted only on its last day.
 */
export function billSoftware(s: GameState): number {
  let total = 0;
  for (const id of billedProducts(s.subscriptions, s.day)) total += pricePerShipment(id, s.day) * usualShipments(s, id);
  return total;
}

/** The first contract anniversary after day `day`: `startDay + 360k` for some k ≥ 1. */
export function nextAnniversary(sub: Subscription, day: number): number {
  const years = Math.max(1, Math.floor((day - sub.startDay) / SW.contractDays) + 1);
  return sub.startDay + years * SW.contractDays;
}

/**
 * Leaving before the contract year ends: half of the fees left until the next anniversary, whole months, each month
 * at the last 30 days' shipments, whether or not renewal is on. Leaving on the anniversary itself is free.
 */
export function exitFee(s: GameState, sub: Subscription): number {
  const since = s.day - sub.startDay;
  if (since > 0 && since % SW.contractDays === 0) return 0;
  const months = Math.ceil((nextAnniversary(sub, s.day) - s.day) / B.daysPerMonth);
  return Math.round(SW.earlyExitShare * months * monthlyEstimate(s, sub.productId));
}

/** Days of cut-over: longer when the product replaces another (old data to move). */
export function cutoverDays(replaces: ProductId | null): number {
  return replaces ? SW.cutover.switchDays : SW.cutover.firstDays;
}

/**
 * Whether dropping `dropped` (for `replacement`, if any) leaves GoFreight AI with no GoFreight parent, so AI ends with
 * it.
 */
function endsAi(s: GameState, dropped: ProductId, replacement: ProductId | null): boolean {
  if (!AI_PARENTS.includes(dropped) || !openSubscriptionTo(s, 'gofreightAi')) return false;
  if (replacement !== null && AI_PARENTS.includes(replacement)) return false;
  return !AI_PARENTS.some((p) => p !== dropped && openSubscriptionTo(s, p));
}

/** Ends GoFreight AI today, with no fee of its own. */
function endAi(s: GameState): void {
  const ai = openSubscriptionTo(s, 'gofreightAi');
  if (!ai) return;
  ai.endDay = s.day;
  addLog(s, 'info', { key: 'log.aiEnded' });
}

/**
 * Everything subscribing to a product costs and changes. A switch (`replaces` set) pays the migration fee and the old
 * product's exit fee now (`upfront`), and the old product is billed once more at this month end (paying twice). Buying
 * a product soon after cancelling another in its category is a switch too, without the exit fee paid at the cancel.
 * `monthlyChange` is the change to the monthly software bill, counting GoFreight AI if the switch ends it. The monthly
 * figures are estimates at the last 30 days' shipments; the migration fee is per office.
 */
export interface SwitchCost { replaces: ProductId | null; migrationFee: number; exitFee: number; upfront: number;
  oldBilledThisMonth: number; newMonthly: number; monthlyChange: number; cutoverDays: number; endsAi: boolean }

/** The next month end after day `day`: the bill a purchase made on `day` is first part of. */
const nextMonthEnd = (day: number) => (Math.floor(day / B.daysPerMonth) + 1) * B.daysPerMonth;

/**
 * The subscription a new product replaces. Only the category's most recent record counts: the open one, else the one
 * that ended last (ties: the one started last). It is replaced when it is open or ended this billing month (or today,
 * even if it never acted), so cancelling first costs the same as switching, and when it's a different product: buying
 * back the product just cancelled replaces nothing. `open` says whether it still has to be ended (and its exit fee
 * paid).
 */
function replacedSubscription(s: GameState, id: ProductId): { sub: Subscription; open: boolean } | null {
  const category = CATEGORY_OF[id];
  const open = openSubscription(s, category);
  let latest = open;
  if (!latest) {
    for (const sub of s.subscriptions) {
      if (CATEGORY_OF[sub.productId] !== category) continue;
      const end = sub.endDay ?? Infinity;
      const best = latest?.endDay ?? -Infinity;
      if (!latest || end > best || (end === best && sub.startDay >= latest.startDay)) latest = sub;
    }
  }
  if (!latest || latest.productId === id) return null;
  if (open) return { sub: open, open: true };
  const since = Math.min(s.day, nextMonthEnd(s.day) - B.daysPerMonth + 1);
  return latest.endDay !== null && latest.endDay >= since ? { sub: latest, open: false } : null;
}

export function subscribeCost(s: GameState, id: ProductId): SwitchCost {
  const offices = s.offices.length;
  const replaced = replacedSubscription(s, id);
  const old = replaced?.sub ?? null;
  const replaces = old?.productId ?? null;
  const migrationFee = old ? SW.migrationFeePerOffice * offices : 0;
  // A product cancelled earlier this month paid its exit fee then.
  const fee = replaced?.open ? exitFee(s, replaced.sub) : 0;
  let oldBilledThisMonth = 0;
  let oldMonthly = 0;
  if (old) {
    const billDay = nextMonthEnd(s.day);
    const after = s.subscriptions.map((sub) => (sub === old && replaced?.open ? { ...sub, endDay: s.day } : sub));
    if (billedProducts(after, billDay).has(old.productId)) {
      oldBilledThisMonth = pricePerShipment(old.productId, billDay) * usualShipments(s, old.productId);
    }
    if (replaced?.open) oldMonthly = monthlyEstimate(s, old.productId);
  }
  const ends = replaced?.open === true && endsAi(s, replaced.sub.productId, id);
  const newMonthly = monthlyEstimate(s, id);
  const aiMonthly = ends ? monthlyEstimate(s, 'gofreightAi') : 0;
  return { replaces, migrationFee, exitFee: fee, upfront: migrationFee + fee, oldBilledThisMonth, newMonthly,
    monthlyChange: newMonthly - oldMonthly - aiMonthly, cutoverDays: cutoverDays(replaces), endsAi: ends };
}

export function canSubscribe(s: GameState, id: ProductId): Result {
  if (!isRevealed(s, 'software')) return { ok: false, reason: 'error.notYet' };
  if (!isLaunched(s, id)) return { ok: false, reason: 'error.notLaunched' };
  if (openSubscriptionTo(s, id)) return { ok: false, reason: 'error.alreadySubscribed' };
  if (CATEGORY_OF[id] === 'ai' && !AI_PARENTS.some((p) => openSubscriptionTo(s, p))) {
    return { ok: false, reason: 'error.needsGofreight' };
  }
  if (s.cash < subscribeCost(s, id).upfront) return { ok: false, reason: 'error.cannotAfford' };
  return { ok: true };
}

/**
 * Subscribes from the next played day. A switch ends the old product today and ends GoFreight AI with it when it was
 * AI's last parent. The migration and exit fees are paid now, into the year's upgrades.
 */
export function subscribe(s: GameState, id: ProductId): Result {
  const check = canSubscribe(s, id);
  if (!check.ok) return check;
  const cost = subscribeCost(s, id);
  // Ends the old product when it's still open; one cancelled this month has ended already.
  const old = cost.replaces ? openSubscriptionTo(s, cost.replaces) : null;
  if (old) old.endDay = s.day;
  s.subscriptions.push({ productId: id, startDay: s.day, endDay: null, replaces: cost.replaces });
  s.cash -= cost.upfront;
  s.yearTotals.upgrades += cost.upfront;
  if (cost.replaces) {
    addLog(s, 'good', { key: 'log.switched',
      params: { from: PRODUCTS[cost.replaces].name, to: PRODUCTS[id].name, days: cost.cutoverDays } });
  } else {
    addLog(s, 'good', { key: 'log.subscribed', params: { product: PRODUCTS[id].name, days: cost.cutoverDays } });
  }
  if (cost.endsAi) endAi(s);
  return { ok: true };
}

/** What cancelling a product costs: its exit fee, whether GoFreight AI ends with it, and whether no FMS is left. */
export function cancelCost(s: GameState, id: ProductId): { exitFee: number; endsAi: boolean;
  backToSpreadsheets: boolean } {
  const sub = openSubscriptionTo(s, id);
  return { exitFee: sub ? exitFee(s, sub) : 0, endsAi: endsAi(s, id, null),
    backToSpreadsheets: CATEGORY_OF[id] === 'fms' };
}

export function canCancel(s: GameState, id: ProductId): Result {
  if (!openSubscriptionTo(s, id)) return { ok: false, reason: 'error.notSubscribed' };
  if (s.cash < cancelCost(s, id).exitFee) return { ok: false, reason: 'error.cannotAfford' };
  return { ok: true };
}

/** Ends a product today and pays its exit fee; GoFreight AI ends with its last parent, with no fee of its own. */
export function cancelSubscription(s: GameState, id: ProductId): Result {
  const check = canCancel(s, id);
  if (!check.ok) return check;
  const cost = cancelCost(s, id);
  openSubscriptionTo(s, id)!.endDay = s.day;
  s.cash -= cost.exitFee;
  s.yearTotals.upgrades += cost.exitFee;
  addLog(s, 'info', { key: 'log.cancelled', params: { product: PRODUCTS[id].name } });
  if (cost.endsAi) endAi(s);
  return { ok: true };
}

/**
 * Renewal off ends the product at its next anniversary, for free; on keeps it going again while that day is still
 * ahead.
 */
export function setRenewal(s: GameState, id: ProductId, on: boolean): Result {
  const sub = openSubscriptionTo(s, id);
  if (!sub) return { ok: false, reason: 'error.notSubscribed' };
  if (on) sub.endDay = null;
  else if (sub.endDay === null) sub.endDay = nextAnniversary(sub, s.day);
  return { ok: true };
}

/**
 * The start of each played day `s.day`, before the effects are folded: GoFreight AI ends the day its last parent does
 * (a parent with renewal off running out), and a product whose cut-over ended yesterday says so.
 */
export function startSoftwareDay(s: GameState): void {
  if (openSubscriptionTo(s, 'gofreightAi') && !AI_PARENTS.some((p) => openSubscriptionTo(s, p))) endAi(s);
  for (const sub of s.subscriptions) {
    if (!actsBetween(sub, s.day, s.day) || s.day !== sub.startDay + cutoverDays(sub.replaces) + 1) continue;
    addLog(s, 'good', { key: 'log.cutoverDone', params: { product: PRODUCTS[sub.productId].name } });
  }
}

/**
 * Kludgeport's outage day: while it acts from `outage.fromDay`, a daily chance that grows by `chancePerYear` each year
 * (1% in year 4, 2% in year 5). Draws from the main stream only then. On a hit the day's fold gets `{ outage: true }`.
 */
export function rollOutage(s: GameState): boolean {
  const { fromDay, chancePerYear } = SW.outage;
  const kludgeportActs = s.subscriptions.some((sub) => sub.productId === 'legacyFms' && actsBetween(sub, s.day, s.day));
  if (s.day < fromDay || !kludgeportActs) return false;
  const years = Math.ceil(s.day / B.daysPerYear) - Math.ceil(fromDay / B.daysPerYear) + 1;
  if (!chance(s, chancePerYear * years)) return false;
  addLog(s, 'bad', { key: 'log.outage', params: { product: PRODUCTS.legacyFms.name } });
  return true;
}

type LaunchCard = Extract<NewsCard, { kind: 'launch' }>;

/**
 * The ways a launch can reach the player today, each with the names it uses: always the news; a referral from one
 * of the player's agents; a remark from an active customer; a meeting at a trade-show booth running today.
 */
function launchForms(s: GameState, fx: EffectTable): (() => Pick<LaunchCard, 'form' | 'params'>)[] {
  const forms: (() => Pick<LaunchCard, 'form' | 'params'>)[] = [() => ({ form: 'news', params: {} })];
  if (s.agents.length > 0) {
    forms.push(() => {
      const agent = pick(s, s.agents);
      return { form: 'agent', params: { agent: agent.name, city: agent.portId } };
    });
  }
  const active = s.customers.filter((c) => c.status === 'active');
  if (active.length > 0) forms.push(() => ({ form: 'customer', params: { customer: pick(s, active).name } }));
  const booths = [...new Set(fx.effects.flatMap((e) =>
    e.source.kind === 'upgrade' && e.source.upgradeId === 'tradeShow' && e.officeId !== null ? [e.officeId] : []))];
  if (booths.length > 0) {
    forms.push(() => {
      const officeId = pick(s, booths);
      return { form: 'tradeShow', params: { city: s.offices.find((o) => o.id === officeId)!.portId } };
    });
  }
  return forms;
}

/**
 * GoFreight's launch cards (§11), after today's effects are folded: each product launching today gets one card, in
 * a form picked from those the player's company allows today. Every form has the same effect (the product is on the
 * list from today); only the words change. The news pause is held while a card waits, and the card's text goes in
 * the log. Draws from the main stream only on a launch day.
 */
export function announceLaunches(s: GameState, fx: EffectTable): void {
  const days = launchDays(s.seed, s.mode);
  for (const productId of GOFREIGHT_IDS) {
    if (days[productId] !== s.day) continue;
    const { form, params } = pick(s, launchForms(s, fx))();
    s.cards.push({ kind: 'launch', productId, form, params });
    if (!s.pauseReasons.includes('news')) s.pauseReasons.push('news');
    addLog(s, 'info', { key: `card.${form}.${productId}`, params });
    // With market events on, the launch is in the news too, under its news headline.
    s.events?.news.unshift({ day: s.day, untilDay: s.day + B.events.news.launch - 1, msg: { key: `card.news.${productId}` },
      eventId: null });
  }
}

/** Puts away the first waiting card (See software or Later); the news pause ends with the last one. */
export function dismissCard(s: GameState): void {
  s.cards.shift();
  if (s.cards.length === 0) s.pauseReasons = s.pauseReasons.filter((r) => r !== 'news');
}
