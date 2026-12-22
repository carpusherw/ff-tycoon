import { B } from './balance';
import { PRODUCTS, type ProductId } from './catalog';
import { deliveredSince, recordDelivery } from './chain';
import { foldEffects } from './effects';
import { endTour, revealPart } from './guidance';
import { newId } from './ids';
import { fixedMonthlyCosts, monthEnd } from './money';
import { openOffice } from './network';
import { createGame } from './newGame';
import { nextFloat } from './rng';
import {
  announceLaunches,
  billSoftware,
  canCancel,
  cancelCost,
  cancelSubscription,
  canSubscribe,
  dismissCard,
  exitFee,
  isLaunched,
  launchDays,
  openSubscription,
  pricePerShipment,
  rollOutage,
  setRenewal,
  softwareMonthlyCost,
  subscribe,
  subscribeCost,
  usualShipments,
} from './software';
import { stepDay } from './step';
import type { Employee, GameState, Mode, NewsCard, Task } from './types';
import { buyUpgrade } from './upgrades';
import { noGrowth } from './testStaff';

function newGame(mode: Mode = 'normal', seed = 1): GameState {
  return createGame({ seed, homePortId: 'TPE', mode });
}

/** A Normal game, on the first seed whose GoFreight FMS has launched by `day`. */
function launchedBy(day: number): GameState {
  for (let seed = 1; ; seed++) {
    if (launchDays(seed, 'normal').gofreightFms <= day) return newGame('normal', seed);
  }
}

/** A second office in Singapore, added by hand so the main random stream isn't touched. */
function secondOffice(s: GameState): void {
  s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 2000 });
}

const P = B.software.products;
const MIGRATION = B.software.migrationFeePerOffice;
/** Half of `months` months of `monthly`, rounded: the early-exit fee. */
const exitOf = (months: number, monthly: number) => Math.round(B.software.earlyExitShare * months * monthly);

/** Records `sold` of the company's own shipments and `handled` agents' shipments as delivered on day `day`. */
function deliver(s: GameState, day: number, sold: number, handled = 0): void {
  const today = s.day;
  s.day = day;
  for (let i = 0; i < sold; i++) recordDelivery(s, 'sale');
  for (let i = 0; i < handled; i++) recordDelivery(s, 'handling');
  s.day = today;
}

/** Subscribes on `day` and expects it to work. */
function buy(s: GameState, id: ProductId, day: number): void {
  s.day = day;
  expect(subscribe(s, id)).toEqual({ ok: true });
}

/** Plays the month end of `day` as the daily loop does. */
function payMonth(s: GameState, day: number): void {
  s.day = day;
  monthEnd(s, foldEffects(s, s.day));
}

/** The sources acting on `day`, apart from spreadsheet overhead. */
const sourcesOn = (s: GameState, day: number) =>
  foldEffects(s, day).effects.map((e) => e.source).filter((src) => src.kind !== 'overhead');
const logKeys = (s: GameState) => s.log.map((l) => l.msg.key);

describe('GoFreight launches', () => {
  it('launch days are years 3, 4 and 6, each within 60 days, the same for the same seed, and never move the main random stream', () => {
    expect(B.software.launch).toEqual({ gofreightFms: 721, gofreightRms: 1081, gofreightAi: 1801, jitterDays: 60 });
    const seen = { gofreightFms: new Set<number>(), gofreightRms: new Set<number>(), gofreightAi: new Set<number>() };
    for (let seed = 1; seed <= 300; seed++) {
      const days = launchDays(seed, 'normal');
      expect(launchDays(seed, 'normal')).toEqual(days);
      expect(launchDays(seed, 'hardcore')).toEqual(days);
      expect(Math.abs(days.gofreightFms - 721)).toBeLessThanOrEqual(60);
      expect(Math.abs(days.gofreightRms - 1081)).toBeLessThanOrEqual(60);
      expect(Math.abs(days.gofreightAi - 1801)).toBeLessThanOrEqual(60);
      for (const id of ['gofreightFms', 'gofreightRms', 'gofreightAi'] as const) seen[id].add(days[id]);
    }
    // The dates really move, over most of the window.
    for (const days of Object.values(seen)) expect(days.size).toBeGreaterThan(80);
    expect(Math.min(...seen.gofreightFms)).toBeLessThan(671);
    expect(Math.max(...seen.gofreightFms)).toBeGreaterThan(771);

    const s = newGame();
    const before = s.rngState;
    const { gofreightFms } = launchDays(s.seed, s.mode);
    s.day = gofreightFms - 1;
    expect(isLaunched(s, 'gofreightFms')).toBe(false);
    expect(canSubscribe(s, 'gofreightFms')).toEqual({ ok: false, reason: 'error.notLaunched' });
    s.day = gofreightFms;
    expect(isLaunched(s, 'gofreightFms')).toBe(true);
    expect(isLaunched(s, 'gofreightAi')).toBe(false);
    expect(isLaunched(s, 'legacyFms')).toBe(true);
    expect(s.rngState).toBe(before);
  });

  it('Easy has every GoFreight product from day 0', () => {
    expect(launchDays(7, 'easy')).toEqual({ gofreightFms: 0, gofreightRms: 0, gofreightAi: 0 });
    const s = newGame('easy');
    expect(s.day).toBe(0);
    for (const id of ['gofreightFms', 'gofreightRms', 'gofreightAi'] as const) expect(isLaunched(s, id)).toBe(true);
    expect(subscribe(s, 'gofreightFms')).toEqual({ ok: true });
  });
});

describe('subscriptions', () => {
  it("hidden Software can't be subscribed", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    expect(canSubscribe(s, 'legacyFms')).toEqual({ ok: false, reason: 'error.notYet' });
    expect(subscribe(s, 'legacyFms')).toEqual({ ok: false, reason: 'error.notYet' });
    expect(s.subscriptions).toEqual([]);

    revealPart(s, 'software', { note: false });
    expect(subscribe(s, 'legacyFms')).toEqual({ ok: true });
    expect(newGame().guidance).toBeNull();
    expect(canSubscribe(newGame(), 'legacyFms')).toEqual({ ok: true });
  });

  it('a first FMS costs nothing up front, has a 14-day cut-over and is billed per shipment at the month end', () => {
    const s = newGame();
    secondOffice(s);
    deliver(s, 3, 4, 2);
    s.day = 5;
    const cost = subscribeCost(s, 'legacyFms');
    expect(cost).toEqual({ replaces: null, migrationFee: 0, exitFee: 0, upfront: 0, oldBilledThisMonth: 0,
      newMonthly: P.legacyFms.price * 6, monthlyChange: P.legacyFms.price * 6, cutoverDays: 14, endsAi: false });
    const cash = s.cash;
    expect(subscribe(s, 'legacyFms')).toEqual({ ok: true });
    expect(s.cash).toBe(cash);
    expect(s.yearTotals.upgrades).toBe(0);
    expect(s.subscriptions).toEqual([{ productId: 'legacyFms', startDay: 5, endDay: null, replaces: null }]);
    expect(s.log[0].msg).toEqual({ key: 'log.subscribed', params: { product: 'Kludgeport 2003', days: 14 } });
    expect(openSubscription(s, 'fms')).toBe(s.subscriptions[0]);

    // The cut-over acts on days 6 to 19, the 14 days after the purchase.
    expect(sourcesOn(s, 19)).toContainEqual({ kind: 'cutover', productId: 'legacyFms' });
    expect(sourcesOn(s, 20)).not.toContainEqual({ kind: 'cutover', productId: 'legacyFms' });
    while (s.day < 20) stepDay(s);
    expect(s.log.find((l) => l.msg.key === 'log.cutoverDone')).toEqual({ day: 20, tone: 'good',
      msg: { key: 'log.cutoverDone', params: { product: 'Kludgeport 2003' } } });

    expect(softwareMonthlyCost(s)).toBe(P.legacyFms.price * deliveredSince(s, s.day - B.daysPerMonth));
    while (s.day < 30) stepDay(s);
    // Every shipment of the month, whichever office delivered it: the two offices pay once.
    expect(deliveredSince(s, 0)).toBeGreaterThanOrEqual(6);
    expect(s.yearTotals.software).toBe(P.legacyFms.price * deliveredSince(s, 0));
  });

  it('switching mid-contract charges exactly the preview', () => {
    const s = launchedBy(760);
    buy(s, 'legacyFms', 30);
    secondOffice(s);
    deliver(s, 755, 10, 4);
    s.day = 760;
    s.cash = 50000;
    // The contract year runs to day 1110: 350 days, 12 months at half of the price × the last 30 days' 14 shipments.
    const exit = exitOf(12, P.legacyFms.price * 14);
    expect(exitFee(s, openSubscription(s, 'fms')!)).toBe(exit);
    const cost = subscribeCost(s, 'gofreightFms');
    expect(cost).toEqual({ replaces: 'legacyFms', migrationFee: MIGRATION * 2, exitFee: exit,
      upfront: MIGRATION * 2 + exit, oldBilledThisMonth: P.legacyFms.price * 14, newMonthly: P.gofreightFms.price * 14,
      monthlyChange: (P.gofreightFms.price - P.legacyFms.price) * 14, cutoverDays: 21, endsAi: false });
    expect(B.software.migrationFeePerOffice).toBe(3000);

    expect(subscribe(s, 'gofreightFms')).toEqual({ ok: true });
    expect(50000 - s.cash).toBe(cost.upfront);
    expect(s.yearTotals.upgrades).toBe(cost.migrationFee + cost.exitFee);
    expect(s.subscriptions).toEqual([
      { productId: 'legacyFms', startDay: 30, endDay: 760, replaces: null },
      { productId: 'gofreightFms', startDay: 760, endDay: null, replaces: 'legacyFms' },
    ]);
    expect(s.log[0].msg).toEqual({ key: 'log.switched',
      params: { from: 'Kludgeport 2003', to: 'GoFreight FMS', days: 21 } });
    expect(sourcesOn(s, 781)).toContainEqual({ kind: 'cutover', productId: 'gofreightFms' });
    expect(sourcesOn(s, 782)).not.toContainEqual({ kind: 'cutover', productId: 'gofreightFms' });

    // Paying twice: the month end bills both on the month's shipments, the next only GoFreight FMS.
    s.day = 780;
    expect(billSoftware(s)).toBe(cost.oldBilledThisMonth + cost.newMonthly);
    const software = s.yearTotals.software;
    payMonth(s, 780);
    expect(s.yearTotals.software - software).toBe((P.legacyFms.price + P.gofreightFms.price) * 14);
    deliver(s, 800, 5, 5);
    s.day = 810;
    expect(billSoftware(s)).toBe(P.gofreightFms.price * 10);
  });

  it('cancelling then subscribing within the month costs the same as switching directly', () => {
    const setup = () => {
      const s = newGame();
      s.cash = 100000;
      buy(s, 'legacyFms', 0);
      secondOffice(s);
      deliver(s, 35, 6, 2);
      s.day = 40;
      return s;
    };
    const direct = setup();
    const directCost = subscribeCost(direct, 'monolithFms');
    expect(subscribe(direct, 'monolithFms')).toEqual({ ok: true });

    const twoStep = setup();
    const exit = cancelCost(twoStep, 'legacyFms').exitFee;
    expect(cancelSubscription(twoStep, 'legacyFms')).toEqual({ ok: true });
    const afterCancel = subscribeCost(twoStep, 'monolithFms');
    expect(subscribe(twoStep, 'monolithFms')).toEqual({ ok: true });

    // 320 days left in the year: 11 months at half of the price × 8 shipments; the migration fee for 2 offices.
    const fee = exitOf(11, P.legacyFms.price * 8);
    expect(directCost).toMatchObject({ replaces: 'legacyFms', migrationFee: MIGRATION * 2, exitFee: fee,
      upfront: MIGRATION * 2 + fee, oldBilledThisMonth: P.legacyFms.price * 8, cutoverDays: 21 });
    expect(afterCancel).toMatchObject({ replaces: 'legacyFms', migrationFee: MIGRATION * 2, exitFee: 0,
      upfront: MIGRATION * 2, oldBilledThisMonth: P.legacyFms.price * 8, cutoverDays: 21 });
    expect(exit + afterCancel.upfront).toBe(directCost.upfront);
    expect(twoStep.cash).toBe(direct.cash);
    expect(twoStep.yearTotals.upgrades).toBe(direct.yearTotals.upgrades);
    expect(twoStep.subscriptions.at(-1)).toEqual(direct.subscriptions.at(-1));
    expect(twoStep.log[0].msg).toEqual(direct.log[0].msg);
    expect(sourcesOn(twoStep, 61)).toEqual(sourcesOn(direct, 61));
    expect(sourcesOn(twoStep, 61)).toContainEqual({ kind: 'cutover', productId: 'monolithFms' });
    for (const day of [60, 90]) {
      direct.day = day;
      twoStep.day = day;
      expect(billSoftware(twoStep)).toBe(billSoftware(direct));
    }
    direct.day = 60;
    expect(billSoftware(direct)).toBe((P.legacyFms.price + P.monolithFms.price) * 8);

    // Later in the same month it is still a switch; once a month end has billed the old product's last month, not.
    const later = setup();
    cancelSubscription(later, 'legacyFms');
    later.day = 59;
    expect(subscribeCost(later, 'monolithFms'))
      .toMatchObject({ replaces: 'legacyFms', upfront: MIGRATION * 2, cutoverDays: 21 });
    later.day = 61;
    expect(subscribeCost(later, 'monolithFms')).toMatchObject({ replaces: null, upfront: 0, cutoverDays: 14 });

    // Cancelling on a month end and buying the same day is a switch too, with no second bill for the old product.
    const monthEndDay = setup();
    monthEndDay.day = 60;
    cancelSubscription(monthEndDay, 'legacyFms');
    expect(subscribeCost(monthEndDay, 'monolithFms')).toMatchObject({ replaces: 'legacyFms',
      migrationFee: MIGRATION * 2, exitFee: 0, oldBilledThisMonth: 0, cutoverDays: 21 });
    // Buying the same product again is not a switch.
    expect(subscribeCost(monthEndDay, 'legacyFms')).toMatchObject({ replaces: null, upfront: 0 });
  });

  it('subscribing, cancelling and switching on one day costs the same as switching directly', () => {
    const setup = () => {
      const s = newGame();
      s.cash = 100000;
      secondOffice(s);
      deliver(s, 35, 6, 2);
      buy(s, 'legacyFms', 40);
      return s;
    };
    const direct = setup();
    const directCost = subscribeCost(direct, 'monolithFms');
    expect(subscribe(direct, 'monolithFms')).toEqual({ ok: true });

    const twoStep = setup();
    expect(cancelSubscription(twoStep, 'legacyFms')).toEqual({ ok: true });
    const afterCancel = subscribeCost(twoStep, 'monolithFms');
    expect(subscribe(twoStep, 'monolithFms')).toEqual({ ok: true });

    // Kludgeport never acted, so it isn't billed; a whole contract year is left: 12 months at half of the price × 8.
    const exit = exitOf(12, P.legacyFms.price * 8);
    expect(directCost).toMatchObject({ replaces: 'legacyFms', migrationFee: MIGRATION * 2, exitFee: exit,
      upfront: MIGRATION * 2 + exit, oldBilledThisMonth: 0, cutoverDays: 21 });
    expect(afterCancel).toMatchObject({ replaces: 'legacyFms', migrationFee: MIGRATION * 2, exitFee: 0,
      upfront: MIGRATION * 2, oldBilledThisMonth: 0, cutoverDays: 21 });
    expect(twoStep.cash).toBe(direct.cash);
    expect(twoStep.yearTotals.upgrades).toBe(direct.yearTotals.upgrades);
    expect(twoStep.subscriptions.at(-1)).toEqual(direct.subscriptions.at(-1));
    expect(sourcesOn(twoStep, 61)).toEqual(sourcesOn(direct, 61));
    for (const day of [60, 90]) {
      direct.day = day;
      twoStep.day = day;
      expect(billSoftware(twoStep)).toBe(billSoftware(direct));
    }
    direct.day = 60;
    expect(billSoftware(direct)).toBe(P.monolithFms.price * 8);
  });

  it('re-buying the product you just cancelled after switching back is not a switch', () => {
    const s = newGame();
    s.cash = 100000;
    buy(s, 'legacyFms', 0);
    // All in one billing month (days 31 to 60), so Gravalith is still billed this month when Kludgeport is re-bought.
    buy(s, 'monolithFms', 35);
    buy(s, 'legacyFms', 38);
    s.day = 40;
    expect(cancelSubscription(s, 'legacyFms')).toEqual({ ok: true });
    s.day = 45;
    expect(subscribeCost(s, 'legacyFms')).toMatchObject({ replaces: null, migrationFee: 0, exitFee: 0, upfront: 0,
      oldBilledThisMonth: 0, cutoverDays: 14 });
    const cash = s.cash;
    expect(subscribe(s, 'legacyFms')).toEqual({ ok: true });
    expect(s.cash).toBe(cash);
    expect(s.subscriptions.at(-1)).toEqual({ productId: 'legacyFms', startDay: 45, endDay: null, replaces: null });
    expect(s.log[0].msg.key).toBe('log.subscribed');
    // Gravalith, from the older switch, is still a switch away.
    expect(subscribeCost(s, 'monolithFms').replaces).toBe('legacyFms');
  });

  it('one dollar short is refused and changes nothing; exactly enough succeeds', () => {
    const s = launchedBy(760);
    buy(s, 'legacyFms', 30);
    secondOffice(s);
    deliver(s, 755, 10);
    s.day = 760;
    const { upfront } = subscribeCost(s, 'gofreightFms');
    expect(upfront).toBe(MIGRATION * 2 + exitOf(12, P.legacyFms.price * 10));
    s.cash = upfront - 1;
    const before = structuredClone(s);
    expect(canSubscribe(s, 'gofreightFms')).toEqual({ ok: false, reason: 'error.cannotAfford' });
    expect(subscribe(s, 'gofreightFms')).toEqual({ ok: false, reason: 'error.cannotAfford' });
    expect(s).toEqual(before);

    s.cash = upfront;
    expect(subscribe(s, 'gofreightFms')).toEqual({ ok: true });
    expect(s.cash).toBe(0);
    expect(openSubscription(s, 'fms')?.productId).toBe('gofreightFms');
  });

  it('with renewal off the product ends at its anniversary with no fee', () => {
    const s = newGame();
    buy(s, 'legacyFms', 30);
    s.day = 100;
    const cash = s.cash;
    expect(setRenewal(s, 'legacyFms', false)).toEqual({ ok: true });
    expect(s.cash).toBe(cash);
    expect(s.subscriptions[0].endDay).toBe(390);
    s.day = 389;
    expect(openSubscription(s, 'fms')?.productId).toBe('legacyFms');
    s.day = 390;
    expect(openSubscription(s, 'fms')).toBeNull();
    expect(s.cash).toBe(cash);
    expect(setRenewal(s, 'legacyFms', true)).toEqual({ ok: false, reason: 'error.notSubscribed' });
    // Its last month is billed, and nothing after.
    deliver(s, 380, 5);
    expect(billSoftware(s)).toBe(P.legacyFms.price * 5);
    deliver(s, 400, 5);
    s.day = 420;
    expect(billSoftware(s)).toBe(0);
    expect(sourcesOn(s, 390)).toContainEqual({ kind: 'software', productId: 'legacyFms' });
    expect(sourcesOn(s, 391)).toEqual([]);
  });

  it('renewal back on before then keeps it', () => {
    const s = newGame();
    buy(s, 'legacyFms', 30);
    s.day = 100;
    setRenewal(s, 'legacyFms', false);
    s.day = 389;
    expect(setRenewal(s, 'legacyFms', true)).toEqual({ ok: true });
    expect(s.subscriptions[0].endDay).toBeNull();
    s.day = 400;
    expect(openSubscription(s, 'fms')?.productId).toBe('legacyFms');
  });

  it('leaving on the anniversary itself costs no exit fee', () => {
    const s = newGame();
    buy(s, 'legacyFms', 30);
    deliver(s, 380, 10);
    s.day = 389;
    expect(exitFee(s, s.subscriptions[0])).toBe(exitOf(1, P.legacyFms.price * 10));
    s.day = 390;
    expect(exitFee(s, s.subscriptions[0])).toBe(0);
    expect(cancelCost(s, 'legacyFms').exitFee).toBe(0);
    s.day = 391;
    // 359 days to day 750: 12 months at half of the price × 10 shipments.
    expect(exitFee(s, s.subscriptions[0])).toBe(exitOf(12, P.legacyFms.price * 10));
  });

  it("Gravalith's price per shipment rises 10% each year", () => {
    const { price, yearlyPriceMul } = P.monolithFms;
    const year2 = Math.round(price * yearlyPriceMul);
    expect(pricePerShipment('monolithFms', 1)).toBe(price);
    expect(pricePerShipment('monolithFms', 360)).toBe(price);
    expect(pricePerShipment('monolithFms', 361)).toBe(year2);
    expect(pricePerShipment('monolithFms', 720)).toBe(year2);
    // Year 3: the price is rounded once, then multiplied by the shipments.
    expect(pricePerShipment('monolithFms', 721)).toBe(Math.round(price * yearlyPriceMul ** 2));
    expect(pricePerShipment('legacyFms', 3000)).toBe(P.legacyFms.price);
    expect(pricePerShipment('gofreightFms', 3000)).toBe(P.gofreightFms.price);

    const s = newGame();
    buy(s, 'monolithFms', 0);
    deliver(s, 350, 10);
    s.day = 360;
    expect(billSoftware(s)).toBe(price * 10);
    // On screen after day 360's month end, the month ahead is year 2's.
    expect(softwareMonthlyCost(s)).toBe(year2 * 10);
    deliver(s, 385, 7);
    s.day = 390;
    expect(billSoftware(s)).toBe(year2 * 7);
    s.day = 750;
    deliver(s, 740, 3);
    expect(billSoftware(s)).toBe(Math.round(price * yearlyPriceMul ** 2) * 3);
  });

  it('only one FMS and one RMS at a time', () => {
    const s = newGame();
    buy(s, 'legacyFms', 10);
    buy(s, 'rateBinderRms', 10);
    expect(canSubscribe(s, 'legacyFms')).toEqual({ ok: false, reason: 'error.alreadySubscribed' });
    expect(subscribeCost(s, 'monolithFms').replaces).toBe('legacyFms');
    buy(s, 'monolithFms', 50);
    const open = s.subscriptions.filter((sub) => sub.endDay === null || sub.endDay > s.day);
    expect(open.map((sub) => sub.productId)).toEqual(['rateBinderRms', 'monolithFms']);
    expect(openSubscription(s, 'fms')?.productId).toBe('monolithFms');
    expect(openSubscription(s, 'rms')?.productId).toBe('rateBinderRms');
    expect(sourcesOn(s, 51).filter((src) => src.kind === 'software')).toEqual([
      { kind: 'software', productId: 'rateBinderRms' },
      { kind: 'software', productId: 'monolithFms' },
    ]);
  });
});

describe('dependent products', () => {
  it("dropping AI's last GoFreight parent ends AI the same day with no fee, and the preview said so", () => {
    const s = newGame('easy');
    s.cash = 100000;
    buy(s, 'gofreightFms', 0);
    buy(s, 'gofreightRms', 0);
    expect(canSubscribe(s, 'gofreightAi')).toEqual({ ok: true });
    buy(s, 'gofreightAi', 0);
    deliver(s, 90, 6, 4);

    s.day = 100;
    expect(cancelCost(s, 'gofreightRms').endsAi).toBe(false);
    expect(cancelSubscription(s, 'gofreightRms')).toEqual({ ok: true });
    expect(openSubscription(s, 'ai')?.productId).toBe('gofreightAi');

    const preview = cancelCost(s, 'gofreightFms');
    // 260 days to day 360: 9 months at half of the price × the last 30 days' 10 shipments.
    expect(preview).toEqual({ exitFee: exitOf(9, P.gofreightFms.price * 10), endsAi: true, backToSpreadsheets: true });
    const cash = s.cash;
    const upgrades = s.yearTotals.upgrades;
    expect(cancelSubscription(s, 'gofreightFms')).toEqual({ ok: true });
    expect(cash - s.cash).toBe(preview.exitFee);
    expect(s.yearTotals.upgrades - upgrades).toBe(preview.exitFee);
    expect(s.subscriptions.find((sub) => sub.productId === 'gofreightAi')?.endDay).toBe(100);
    expect(openSubscription(s, 'ai')).toBeNull();
    expect(logKeys(s).slice(0, 2)).toEqual(['log.aiEnded', 'log.cancelled']);
    expect(sourcesOn(s, 101)).toEqual([]);

    // A switch away from the last parent says so too, and its monthly change counts AI's price.
    const t = newGame('easy');
    t.cash = 100000;
    buy(t, 'gofreightFms', 0);
    buy(t, 'gofreightAi', 0);
    deliver(t, 90, 6, 4);
    t.day = 100;
    const cost = subscribeCost(t, 'legacyFms');
    expect(cost.endsAi).toBe(true);
    expect(cost.monthlyChange).toBe((P.legacyFms.price - P.gofreightFms.price - P.gofreightAi.price) * 10);
    const tCash = t.cash;
    expect(subscribe(t, 'legacyFms')).toEqual({ ok: true });
    expect(tCash - t.cash).toBe(cost.upfront);
    expect(cost.upfront).toBe(MIGRATION + exitOf(9, P.gofreightFms.price * 10));
    expect(openSubscription(t, 'ai')).toBeNull();
    expect(logKeys(t).slice(0, 2)).toEqual(['log.aiEnded', 'log.switched']);

    // AI needs a GoFreight parent to be bought at all.
    const u = newGame('easy');
    expect(canSubscribe(u, 'gofreightAi')).toEqual({ ok: false, reason: 'error.needsGofreight' });
  });

  it("AI ends the day its last parent's renewal runs out", () => {
    const s = newGame('easy');
    buy(s, 'gofreightRms', 0);
    buy(s, 'gofreightAi', 0);
    s.day = 50;
    s.cash = 100000;
    setRenewal(s, 'gofreightRms', false);
    while (s.day < 360 && !s.ended) stepDay(s);
    const ai = s.subscriptions.find((sub) => sub.productId === 'gofreightAi')!;
    expect(ai.endDay).toBe(360);
    expect(s.log.find((l) => l.msg.key === 'log.aiEnded')?.day).toBe(360);
    expect(sourcesOn(s, 361)).toEqual([]);
  });

  it('the combo stops while either is missing', () => {
    const s = newGame('easy');
    buy(s, 'gofreightFms', 0);
    buy(s, 'gofreightRms', 0);
    const hasCombo = (day: number) => sourcesOn(s, day).some((src) => src.kind === 'combo');
    expect(hasCombo(100)).toBe(true);
    s.day = 100;
    cancelSubscription(s, 'gofreightRms');
    expect(hasCombo(100)).toBe(true);
    expect(hasCombo(101)).toBe(false);
    buy(s, 'gofreightRms', 120);
    expect(hasCombo(120)).toBe(false);
    expect(hasCombo(121)).toBe(true);
  });

  it('cancelling an FMS goes back to spreadsheets', () => {
    const s = newGame();
    buy(s, 'legacyFms', 0);
    deliver(s, 35, 3);
    s.day = 40;
    const preview = cancelCost(s, 'legacyFms');
    // 320 days to day 360: 11 months at half of the price × 3 shipments, rounded.
    const fee = exitOf(11, P.legacyFms.price * 3);
    expect(preview).toEqual({ exitFee: fee, endsAi: false, backToSpreadsheets: true });
    expect(cancelCost(s, 'legacyFms').backToSpreadsheets).toBe(true);
    const cash = s.cash;
    expect(canCancel(s, 'legacyFms')).toEqual({ ok: true });
    expect(cancelSubscription(s, 'legacyFms')).toEqual({ ok: true });
    expect(cash - s.cash).toBe(fee);
    expect(openSubscription(s, 'fms')).toBeNull();
    expect(s.log[0].msg).toEqual({ key: 'log.cancelled', params: { product: 'Kludgeport 2003' } });
    expect(sourcesOn(s, 41)).toEqual([]);
    expect(canCancel(s, 'legacyFms')).toEqual({ ok: false, reason: 'error.notSubscribed' });
  });

  it('cancelling needs the cash for the exit fee', () => {
    const s = newGame();
    buy(s, 'legacyFms', 0);
    deliver(s, 35, 3);
    s.day = 40;
    s.cash = cancelCost(s, 'legacyFms').exitFee - 1;
    expect(s.cash).toBeGreaterThanOrEqual(0);
    const before = structuredClone(s);
    expect(canCancel(s, 'legacyFms')).toEqual({ ok: false, reason: 'error.cannotAfford' });
    expect(cancelSubscription(s, 'legacyFms')).toEqual({ ok: false, reason: 'error.cannotAfford' });
    expect(s).toEqual(before);
  });
});

describe('billing', () => {
  it('cancelling and buying again in one month bills once', () => {
    const s = newGame();
    buy(s, 'legacyFms', 0);
    s.day = 40;
    cancelSubscription(s, 'legacyFms');
    buy(s, 'legacyFms', 50);
    expect(s.subscriptions).toHaveLength(2);
    deliver(s, 45, 4, 1);
    s.day = 60;
    expect(billSoftware(s)).toBe(P.legacyFms.price * 5);
    const software = s.yearTotals.software;
    payMonth(s, 60);
    expect(s.yearTotals.software - software).toBe(P.legacyFms.price * 5);
    expect(s.log.find((l) => l.msg.key === 'log.softwareBilled')?.msg.params).toEqual({ amount: P.legacyFms.price * 5 });
  });

  it('a new office adds nothing to the software bill, with no migration fee or cut-over', () => {
    const s = newGame();
    buy(s, 'legacyFms', 0);
    buy(s, 'rateBinderRms', 0);
    deliver(s, 90, 6, 4);
    s.day = 100;
    s.cash = 100000;
    // An FMS bills every shipment, an RMS only the 6 sold.
    const monthly = P.legacyFms.price * 10 + P.rateBinderRms.price * 6;
    expect(softwareMonthlyCost(s)).toBe(monthly);
    const cash = s.cash;
    expect(openOffice(s, 'SIN')).toEqual({ ok: true });
    expect(cash - s.cash).toBe(B.offices.openCost);
    expect(s.yearTotals.upgrades).toBe(0);
    expect(s.subscriptions).toHaveLength(2);
    expect(softwareMonthlyCost(s)).toBe(monthly);
    expect(sourcesOn(s, 101).some((src) => src.kind === 'cutover')).toBe(false);
    s.day = 120;
    deliver(s, 110, 6, 4);
    expect(billSoftware(s)).toBe(monthly);
  });
});

describe('priced per shipment', () => {
  it("a month end bills GoFreight FMS at its price × the month's deliveries, agents' shipments included, whatever the number of offices", () => {
    const s = newGame('easy');
    buy(s, 'gofreightFms', 0);
    // Day 30 belongs to the month before; days 31 to 60 are this month's.
    deliver(s, 30, 9, 9);
    deliver(s, 31, 5, 3);
    deliver(s, 60, 2);
    s.day = 60;
    const one = billSoftware(s);
    expect(one).toBe(P.gofreightFms.price * 10);
    secondOffice(s);
    expect(billSoftware(s)).toBe(one);
    const software = s.yearTotals.software;
    payMonth(s, 60);
    expect(s.yearTotals.software - software).toBe(one);
    expect(s.log.find((l) => l.msg.key === 'log.softwareBilled')?.msg.params).toEqual({ amount: one });
  });

  it("GoFreight RMS bills only the shipments sold, and nothing in a month of agents' shipments alone", () => {
    const s = newGame('easy');
    buy(s, 'gofreightFms', 0);
    buy(s, 'gofreightRms', 0);
    deliver(s, 40, 4, 6);
    s.day = 60;
    expect(usualShipments(s, 'gofreightFms')).toBe(10);
    expect(usualShipments(s, 'gofreightRms')).toBe(4);
    expect(billSoftware(s)).toBe(P.gofreightFms.price * 10 + P.gofreightRms.price * 4);

    // A month of agents' shipments only: the FMS bills them, the RMS nothing.
    deliver(s, 70, 0, 8);
    s.day = 90;
    expect(usualShipments(s, 'gofreightRms')).toBe(0);
    expect(billSoftware(s)).toBe(P.gofreightFms.price * 8);
    expect(softwareMonthlyCost(s)).toBe(P.gofreightFms.price * 8);
  });

  it('a month with no deliveries bills $0, and every monthly figure with it is $0', () => {
    const s = newGame();
    s.cash = 100000;
    buy(s, 'legacyFms', 0);
    buy(s, 'rateBinderRms', 0);
    // Shipments delivered in the first month, then none for over 30 days: the depth of a slump.
    deliver(s, 20, 5, 5);
    payMonth(s, 30);
    const billed = P.legacyFms.price * 10 + P.rateBinderRms.price * 5;
    expect(s.yearTotals.software).toBe(billed);
    s.day = 55;
    expect(usualShipments(s, 'legacyFms')).toBe(0);
    expect(softwareMonthlyCost(s)).toBe(0);
    expect(fixedMonthlyCosts(s, foldEffects(s, s.day + 1)).software).toBe(0);
    expect(exitFee(s, openSubscription(s, 'fms')!)).toBe(0);
    expect(cancelCost(s, 'rateBinderRms').exitFee).toBe(0);
    expect(subscribeCost(s, 'monolithFms')).toMatchObject({ migrationFee: MIGRATION, exitFee: 0, upfront: MIGRATION,
      oldBilledThisMonth: 0, newMonthly: 0, monthlyChange: 0 });
    s.day = 60;
    expect(billSoftware(s)).toBe(0);
    payMonth(s, 60);
    expect(s.yearTotals.software).toBe(billed);
    expect(s.log.filter((l) => l.day === 60).map((l) => l.msg.key)).not.toContain('log.softwareBilled');
  });

  it("a product bought on the month's last day is billed on the whole month's shipments at that month end", () => {
    const s = newGame('easy');
    deliver(s, 5, 3, 1);
    deliver(s, 20, 2, 2);
    // Bought while day 29 shows, they act from day 30, the month's last day.
    buy(s, 'gofreightFms', 29);
    buy(s, 'gofreightRms', 29);
    payMonth(s, 30);
    expect(s.yearTotals.software).toBe(P.gofreightFms.price * 8 + P.gofreightRms.price * 5);

    // Bought after day 30's month end, it is first billed at the next one.
    const t = newGame('easy');
    deliver(t, 20, 2, 2);
    buy(t, 'gofreightFms', 30);
    payMonth(t, 30);
    expect(t.yearTotals.software).toBe(0);
    deliver(t, 45, 1);
    payMonth(t, 60);
    expect(t.yearTotals.software).toBe(P.gofreightFms.price);
  });

  it('a switch on day 15 bills both products for the month and charges the migration fee per office', () => {
    const s = newGame();
    s.cash = 100000;
    secondOffice(s);
    buy(s, 'legacyFms', 0);
    deliver(s, 10, 6, 2);
    s.day = 15;
    const cost = subscribeCost(s, 'monolithFms');
    // 345 days to day 360: 12 months at half of the price × the last 30 days' 8 shipments.
    expect(cost).toMatchObject({ replaces: 'legacyFms', migrationFee: MIGRATION * 2,
      exitFee: exitOf(12, P.legacyFms.price * 8), oldBilledThisMonth: P.legacyFms.price * 8,
      newMonthly: P.monolithFms.price * 8 });
    const cash = s.cash;
    expect(subscribe(s, 'monolithFms')).toEqual({ ok: true });
    expect(cash - s.cash).toBe(cost.migrationFee + cost.exitFee);

    // Both bill every shipment of the month, before and after the switch.
    deliver(s, 25, 3, 1);
    payMonth(s, 30);
    expect(s.yearTotals.software).toBe((P.legacyFms.price + P.monolithFms.price) * 12);
    deliver(s, 50, 2);
    s.day = 60;
    expect(billSoftware(s)).toBe(P.monolithFms.price * 2);
  });

  it("the exit fee is half of the months left × the price × the last 30 days' shipments", () => {
    const s = newGame('easy');
    buy(s, 'gofreightFms', 0);
    buy(s, 'gofreightRms', 0);
    deliver(s, 60, 99, 99);
    deliver(s, 75, 7, 5);
    s.day = 100;
    // 260 days to day 360: 9 months. The RMS counts only the 7 sold.
    expect(exitFee(s, openSubscription(s, 'fms')!)).toBe(exitOf(9, P.gofreightFms.price * 12));
    expect(exitFee(s, openSubscription(s, 'rms')!)).toBe(exitOf(9, P.gofreightRms.price * 7));
  });

  it("the monthly bill on screen is the open products' price × the last 30 days' shipments", () => {
    const s = newGame('easy');
    buy(s, 'gofreightFms', 0);
    buy(s, 'gofreightRms', 0);
    buy(s, 'gofreightAi', 0);
    deliver(s, 60, 99, 99);
    deliver(s, 75, 7, 5);
    s.day = 100;
    expect(softwareMonthlyCost(s)).toBe((P.gofreightFms.price + P.gofreightAi.price) * 12 + P.gofreightRms.price * 7);
  });
});

describe('Kludgeport outages', () => {
  /** A random-stream state whose next draw is in [lo, hi). */
  function stateDrawing(lo: number, hi: number): number {
    for (let r = 0; ; r++) {
      const x = nextFloat({ rngState: r });
      if (x >= lo && x < hi) return r;
    }
  }

  function opsStaff(s: GameState, officeId: string): Employee {
    const e: Employee = { id: newId(s, 'e'), name: 'Test Staff', officeId, dept: 'ops', isOwner: false, salary: 3000,
      hiredDay: 0, speed: 1, capacity: 3, winRate: 0.4, ...noGrowth(3000) };
    s.employees.push(e);
    return e;
  }

  function booking(s: GameState, officeId: string, assigneeId: string): Task {
    const task: Task = { id: newId(s, 't'), kind: 'booking', officeId, dept: 'ops', shipmentId: 'none', workload: 2,
      progress: 0, minDuration: 4, createdDay: s.day, deadline: s.day + 20, assigneeId, late: false, what: null };
    s.tasks.push(task);
    return task;
  }

  it('Kludgeport has no outage before year 4; on an outage day no Ops task progresses in any office', () => {
    expect(B.software.outage).toEqual({ fromDay: 1081, chancePerYear: 0.01, speedMul: 0 });
    const hit = stateDrawing(0, 0.01);
    const s = newGame();
    buy(s, 'legacyFms', 0);
    for (let day = 1; day <= 1080; day++) {
      s.day = day;
      s.rngState = hit;
      expect(rollOutage(s)).toBe(false);
      expect(s.rngState).toBe(hit);
    }
    s.day = 1081;
    expect(rollOutage(s)).toBe(true);
    expect(s.log[0]).toEqual({ day: 1081, tone: 'bad',
      msg: { key: 'log.outage', params: { product: PRODUCTS.legacyFms.name } } });

    // The chance grows a point a year: a draw of 0.015 misses in year 4 and hits in year 5.
    const mid = stateDrawing(0.01, 0.02);
    s.rngState = mid;
    expect(rollOutage(s)).toBe(false);
    s.day = 1441;
    s.rngState = mid;
    expect(rollOutage(s)).toBe(true);

    // Without Kludgeport no outage is rolled, and no random number is drawn.
    const t = newGame();
    buy(t, 'monolithFms', 0);
    t.day = 1500;
    t.rngState = hit;
    expect(rollOutage(t)).toBe(false);
    expect(t.rngState).toBe(hit);

    // The day's fold gets the outage: no Ops task moves in either office.
    const u = newGame();
    buy(u, 'legacyFms', 0);
    secondOffice(u);
    u.day = 1080;
    const here = booking(u, 'o1', opsStaff(u, 'o1').id);
    const there = booking(u, 'o2', opsStaff(u, 'o2').id);
    u.rngState = hit;
    stepDay(u);
    expect(u.day).toBe(1081);
    expect(logKeys(u)).toContain('log.outage');
    expect(here.progress).toBe(0);
    expect(there.progress).toBe(0);
    // The next day without an outage, both move again.
    u.rngState = stateDrawing(0.5, 1);
    stepDay(u);
    expect(here.progress).toBeGreaterThan(0);
    expect(there.progress).toBeGreaterThan(0);
  });
});

type LaunchCard = Extract<NewsCard, { kind: 'launch' }>;
type Form = LaunchCard['form'];

/** A Normal game on `seed`, on the day before its GoFreight FMS launches. */
function dayBeforeLaunch(seed: number): GameState {
  const s = newGame('normal', seed);
  s.day = launchDays(seed, 'normal').gofreightFms - 1;
  return s;
}

/** What a launch can mention: `agents` keeps the starter agents, `customers` adds an active one and a prospect. */
function withWhatThePlayerHas(s: GameState, has: { agents?: boolean; customers?: boolean; booth?: boolean }): void {
  if (!has.agents) s.agents = [];
  if (has.customers) {
    s.customers.push({ id: newId(s, 'c'), name: 'Picklezorp Snacks', officeId: 'o1', status: 'active' });
    s.customers.push({ id: newId(s, 'c'), name: 'Fizzlewump Sodas', officeId: 'o1', status: 'prospect' });
  }
  // Bought the day before, the booth runs on the launch day.
  if (has.booth) expect(buyUpgrade(s, 'tradeShow', 'o1')).toEqual({ ok: true });
}

/** GoFreight FMS's launch card on each of `seeds`, with what the player has set up the day before. */
function launchCards(has: Parameters<typeof withWhatThePlayerHas>[1], seeds = 80): Map<Form, LaunchCard[]> {
  const byForm = new Map<Form, LaunchCard[]>();
  for (let seed = 1; seed <= seeds; seed++) {
    const s = dayBeforeLaunch(seed);
    withWhatThePlayerHas(s, has);
    const agents = s.agents.map((a) => ({ agent: a.name, city: a.portId }));
    stepDay(s);

    // One card, the news pause once, and the card's text in the log.
    expect(s.cards).toHaveLength(1);
    expect(s.pauseReasons.filter((r) => r === 'news')).toEqual(['news']);
    const card = s.cards[0] as LaunchCard;
    expect(card.kind).toBe('launch');
    expect(card.productId).toBe('gofreightFms');
    expect(s.log.filter((l) => l.msg.key.startsWith('card.'))).toEqual([
      { day: s.day, tone: 'info', msg: { key: `card.${card.form}.gofreightFms`, params: card.params } },
    ]);
    // The params name what the player has.
    if (card.form === 'news') expect(card.params).toEqual({});
    if (card.form === 'agent') expect(agents).toContainEqual(card.params);
    if (card.form === 'customer') expect(card.params).toEqual({ customer: 'Picklezorp Snacks' });
    if (card.form === 'tradeShow') expect(card.params).toEqual({ city: 'TPE' });
    byForm.set(card.form, [...(byForm.get(card.form) ?? []), card]);
  }
  return byForm;
}

describe('GoFreight launch cards', () => {
  it('a launch pushes one card and a news pause, and its form only uses what the player has', () => {
    expect([...launchCards({}).keys()]).toEqual(['news']);
    expect([...launchCards({ agents: true }).keys()].sort()).toEqual(['agent', 'news']);
    expect([...launchCards({ customers: true }).keys()].sort()).toEqual(['customer', 'news']);
    expect([...launchCards({ booth: true }).keys()].sort()).toEqual(['news', 'tradeShow']);
    expect([...launchCards({ agents: true, customers: true, booth: true }).keys()].sort())
      .toEqual(['agent', 'customer', 'news', 'tradeShow']);

    // Quiet days draw no random number; the launch day does.
    const quiet = dayBeforeLaunch(1);
    quiet.day -= 1;
    const before = quiet.rngState;
    announceLaunches(quiet, foldEffects(quiet, quiet.day));
    expect(quiet.rngState).toBe(before);
    expect(quiet.cards).toEqual([]);
    quiet.day = launchDays(1, 'normal').gofreightFms;
    announceLaunches(quiet, foldEffects(quiet, quiet.day));
    expect(quiet.rngState).not.toBe(before);
    expect(quiet.cards).toHaveLength(1);

    // A second launch while the first card waits adds its card; the news pause is held once.
    const later = dayBeforeLaunch(1);
    stepDay(later);
    later.day = launchDays(1, 'normal').gofreightRms - 1;
    stepDay(later);
    expect(later.cards.map((c) => c.kind === 'launch' && c.productId)).toEqual(['gofreightFms', 'gofreightRms']);
    expect(later.pauseReasons).toEqual(['news']);
  });

  it('every form has the same effect: the product is on the list from that day', () => {
    const seen = new Set<Form>();
    for (let seed = 1; seed <= 80 && seen.size < 4; seed++) {
      const s = dayBeforeLaunch(seed);
      withWhatThePlayerHas(s, { agents: true, customers: true, booth: true });
      expect(isLaunched(s, 'gofreightFms')).toBe(false);
      expect(canSubscribe(s, 'gofreightFms')).toEqual({ ok: false, reason: 'error.notLaunched' });
      stepDay(s);
      const card = s.cards[0] as LaunchCard;
      if (seen.has(card.form)) continue;
      seen.add(card.form);
      expect(isLaunched(s, 'gofreightFms'), card.form).toBe(true);
      expect(canSubscribe(s, 'gofreightFms'), card.form).toEqual({ ok: true });
      expect(subscribe(s, 'gofreightFms'), card.form).toEqual({ ok: true });
      // RMS and AI are still to come, whatever the card said.
      expect(isLaunched(s, 'gofreightRms'), card.form).toBe(false);
      expect(isLaunched(s, 'gofreightAi'), card.form).toBe(false);
    }
    expect([...seen].sort()).toEqual(['agent', 'customer', 'news', 'tradeShow']);
  });

  it('dismissing the last card clears the news pause', () => {
    const s = dayBeforeLaunch(1);
    stepDay(s);
    s.day = launchDays(1, 'normal').gofreightRms - 1;
    stepDay(s);
    s.pauseReasons.push('yearEnd');
    const [first, second] = s.cards;

    dismissCard(s);
    expect(s.cards).toEqual([second]);
    expect(s.pauseReasons).toEqual(['news', 'yearEnd']);
    dismissCard(s);
    expect(s.cards).toEqual([]);
    // Only the news pause goes; the year end still waits for its report.
    expect(s.pauseReasons).toEqual(['yearEnd']);
    expect(first).not.toEqual(second);
    // With no card left, dismissing changes nothing.
    dismissCard(s);
    expect(s.cards).toEqual([]);
    expect(s.pauseReasons).toEqual(['yearEnd']);
  });

  it('a launch on a year-end day holds both the year-end and the news pause', () => {
    let seed = 1;
    while (launchDays(seed, 'normal').gofreightFms !== 2 * B.daysPerYear) seed++;
    const s = dayBeforeLaunch(seed);
    stepDay(s);
    expect(s.day).toBe(720);
    expect(s.cards).toHaveLength(1);
    expect([...s.pauseReasons].sort()).toEqual(['news', 'yearEnd']);
  });

  it('Easy has no launch card: everything is on the list from the start', () => {
    const s = newGame('easy');
    for (let day = 1; day <= 3; day++) stepDay(s);
    expect(s.cards).toEqual([]);
    expect(s.pauseReasons).toEqual([]);
  });
});
