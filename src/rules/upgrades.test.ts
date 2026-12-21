import { t, type MsgKey } from '../i18n';
import { en } from '../i18n/en';
import { B } from './balance';
import { UPGRADE_IDS, UPGRADES } from './catalog';
import { foldEffects, nextDayEffects, salaryOf, speedOf, type EffectTable } from './effects';
import { endTour, revealPart } from './guidance';
import { newId } from './ids';
import { fixedMonthlyCosts, monthEnd } from './money';
import { createGame } from './newGame';
import { companyValue } from './score';
import type { DeptKey, Employee, GameState } from './types';
import {
  buyUpgrade,
  canBuyUpgrade,
  nextLevel,
  setPolicy,
  upgradeCost,
  upgradeMonthlyCost,
  upgradeParams,
} from './upgrades';
import { recordYearReport } from './yearReport';
import { noGrowth } from './testStaff';

/** Today's effects, as the daily loop folds them. */
const fx = (s: GameState): EffectTable => foldEffects(s, s.day);

function newGame(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.cash = 1e6;
  return s;
}

/** A second office in Singapore, added by hand so the main random stream isn't touched. */
function secondOffice(s: GameState): void {
  s.offices.push({ id: 'o2', portId: 'SIN', regionId: 'SG', rent: 2000 });
}

function hire(s: GameState, dept: DeptKey, salary = 3000, officeId = 'o1'): Employee {
  const e: Employee = { id: newId(s, 'e'), name: 'Test Staff', officeId, dept, isOwner: false, salary, hiredDay: 0,
    speed: 1, capacity: 3, winRate: 0.4, ...noGrowth(salary) };
  s.employees.push(e);
  return e;
}

/** Plays the month end of day `day`. */
function monthEndOn(s: GameState, day: number): void {
  s.day = day;
  monthEnd(s, fx(s));
}

describe('upgrades', () => {
  it("a hidden upgrade can't be bought by any route", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    s.cash = 1e6;
    const notYet = { ok: false, reason: 'error.notYet' };

    expect(canBuyUpgrade(s, 'printer', 'o1')).toEqual(notYet);
    expect(buyUpgrade(s, 'printer', 'o1')).toEqual(notYet);
    expect(buyUpgrade(s, 'recruiter', null)).toEqual(notYet);
    expect(buyUpgrade(s, 'espresso', 'o1')).toEqual(notYet);
    expect(setPolicy(s, 'overtime', true)).toEqual(notYet);
    expect(s.cash).toBe(1e6);
    expect(s.upgrades).toEqual([]);

    for (const part of ['deptUpgrades', 'officeUpgrades', 'companyUpgrades'] as const) {
      revealPart(s, part, { note: false });
    }
    expect(canBuyUpgrade(s, 'printer', 'o1')).toEqual({ ok: true });
    expect(buyUpgrade(s, 'printer', 'o1')).toEqual({ ok: true });
    expect(buyUpgrade(s, 'recruiter', null)).toEqual({ ok: true });
    expect(buyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: true });
    expect(setPolicy(s, 'overtime', true)).toEqual({ ok: true });
    expect(s.upgrades.map((u) => u.upgradeId)).toEqual(['printer', 'recruiter', 'espresso', 'overtime']);
  });

  it('each part opens only its own upgrades, and a game without guidance has them all', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    s.cash = 1e6;
    revealPart(s, 'deptUpgrades', { note: false });
    expect(canBuyUpgrade(s, 'printer', 'o1')).toEqual({ ok: true });
    expect(canBuyUpgrade(s, 'jobBoard', null)).toEqual({ ok: true });
    expect(canBuyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: false, reason: 'error.notYet' });
    expect(canBuyUpgrade(s, 'standingDesk', null)).toEqual({ ok: false, reason: 'error.notYet' });

    const off = newGame();
    expect(canBuyUpgrade(off, 'printer', 'o1')).toEqual({ ok: true });
    expect(canBuyUpgrade(off, 'espresso', 'o1')).toEqual({ ok: true });
    expect(canBuyUpgrade(off, 'standingDesk', null)).toEqual({ ok: true });
  });

  it('office equipment shows only the next level and counts the highest', () => {
    const s = newGame();
    secondOffice(s);
    const e = hire(s, 'ops');
    expect(B.upgrades.officeEquipment.price).toEqual([2000, 4000, 7000]);
    expect(nextLevel(s, 'officeEquipment', 'o1')).toBe(1);
    expect(upgradeCost('officeEquipment', 1)).toEqual({ price: 2000, monthly: 0 });
    expect(upgradeCost('officeEquipment', 2)).toEqual({ price: 4000, monthly: 0 });
    expect(upgradeCost('officeEquipment', 3)).toEqual({ price: 7000, monthly: 0 });

    const cash = s.cash;
    expect(buyUpgrade(s, 'officeEquipment', 'o1')).toEqual({ ok: true });
    expect(nextLevel(s, 'officeEquipment', 'o1')).toBe(2);
    expect(speedOf(nextDayEffects(s), e)).toBeCloseTo(1.03, 12);
    expect(buyUpgrade(s, 'officeEquipment', 'o1')).toEqual({ ok: true });
    expect(buyUpgrade(s, 'officeEquipment', 'o1')).toEqual({ ok: true });
    expect(cash - s.cash).toBe(2000 + 4000 + 7000);
    expect(s.yearTotals.upgrades).toBe(13000);
    expect(s.upgrades.map((u) => u.level)).toEqual([1, 2, 3]);

    // At the top there's no next level; only level III acts, not the three multiplied.
    expect(nextLevel(s, 'officeEquipment', 'o1')).toBeNull();
    expect(canBuyUpgrade(s, 'officeEquipment', 'o1')).toEqual({ ok: false, reason: 'error.alreadyBought' });
    expect(speedOf(nextDayEffects(s), e)).toBeCloseTo(1.1, 12);
    // The other office starts at level I.
    expect(nextLevel(s, 'officeEquipment', 'o2')).toBe(1);
    expect(s.log[0].msg).toEqual({ key: 'log.upgradeBought', params: { upgrade: 'officeEquipment' } });
  });

  it('upgradeCost refuses an invalid level', () => {
    expect(() => upgradeCost('espresso', 2)).toThrow('espresso has no level 2');
    expect(() => upgradeCost('espresso', 0)).toThrow();
    expect(() => upgradeCost('espresso', 1.5)).toThrow();
    expect(() => upgradeCost('officeEquipment', 4)).toThrow();
    expect(upgradeCost('officeEquipment', 3)).toEqual({ price: 7000, monthly: 0 });
  });

  it('the espresso machine bills $100 at each month end', () => {
    const s = newGame();
    s.day = 5;
    expect(upgradeCost('espresso', 1)).toEqual({ price: 1500, monthly: 100 });
    expect(upgradeMonthlyCost(s)).toBe(0);
    expect(buyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: true });
    expect(upgradeMonthlyCost(s)).toBe(100);
    expect(fixedMonthlyCosts(s, nextDayEffects(s)).upgrades).toBe(100);
    expect(s.yearTotals.upgrades).toBe(1500);

    for (const day of [30, 60]) {
      const shown = fixedMonthlyCosts(s, nextDayEffects(s));
      const cash = s.cash;
      monthEndOn(s, day);
      expect(cash - s.cash).toBe(shown.total);
      expect(shown.upgrades).toBe(100);
    }
    expect(s.yearTotals.upgrades).toBe(1500 + 200);
    expect(s.log.some((e) => e.msg.key === 'log.upgradesBilled' && e.msg.params?.amount === 100)).toBe(true);
  });

  it('a trade-show booth runs 90 days and can be bought again after', () => {
    const s = newGame();
    expect(B.upgrades.tradeShow.days).toBe(90);
    s.day = 10;
    expect(buyUpgrade(s, 'tradeShow', 'o1')).toEqual({ ok: true });
    const booth = (day: number) => foldEffects(s, day).effects.some((e) => e.source.kind === 'upgrade' &&
      e.source.upgradeId === 'tradeShow');
    expect(booth(10)).toBe(false);
    expect(booth(11)).toBe(true);
    expect(booth(100)).toBe(true);
    expect(booth(101)).toBe(false);

    s.day = 99;
    expect(nextLevel(s, 'tradeShow', 'o1')).toBeNull();
    expect(canBuyUpgrade(s, 'tradeShow', 'o1')).toEqual({ ok: false, reason: 'error.alreadyBought' });
    // Day 100 was its last day: a new booth runs on from day 101.
    s.day = 100;
    expect(nextLevel(s, 'tradeShow', 'o1')).toBe(1);
    const cash = s.cash;
    expect(buyUpgrade(s, 'tradeShow', 'o1')).toEqual({ ok: true });
    expect(cash - s.cash).toBe(4000);
    expect(booth(101)).toBe(true);
    expect(booth(190)).toBe(true);
    expect(booth(191)).toBe(false);
  });

  it('overtime can be switched off at any time and salaries pay its surcharge only for the days it acted', () => {
    const s = newGame();
    const e = hire(s, 'ops', 3000);
    s.day = 5;
    const cash = s.cash;
    expect(setPolicy(s, 'overtime', true)).toEqual({ ok: true });
    expect(s.cash).toBe(cash);
    expect(s.yearTotals.upgrades).toBe(0);
    expect(setPolicy(s, 'overtime', true)).toEqual({ ok: false, reason: 'error.alreadyBought' });
    expect(salaryOf(nextDayEffects(s), e)).toBe(3300);

    // It acted on days 6 to 30: 25 days of the 10% surcharge.
    monthEndOn(s, 30);
    expect(s.yearTotals.salaries).toBe(3250);

    s.day = 40;
    expect(setPolicy(s, 'overtime', false)).toEqual({ ok: true });
    expect(s.upgrades).toEqual([{ upgradeId: 'overtime', officeId: null, level: 1, startDay: 5, endDay: 40 }]);
    expect(setPolicy(s, 'overtime', false)).toEqual({ ok: false, reason: 'error.policyOff' });
    expect(salaryOf(nextDayEffects(s), e)).toBe(3000);
    // Days 31 to 40 still pay it; the month after pays none.
    monthEndOn(s, 60);
    expect(s.yearTotals.salaries).toBe(3250 + 3100);
    monthEndOn(s, 90);
    expect(s.yearTotals.salaries).toBe(3250 + 3100 + 3000);

    // It can be switched on again.
    expect(setPolicy(s, 'overtime', true)).toEqual({ ok: true });
    expect(salaryOf(nextDayEffects(s), e)).toBe(3300);
  });

  it('video calls stay locked with one office', () => {
    const s = newGame();
    expect(B.upgrades.videoCalls.unlockOffices).toBe(2);
    expect(canBuyUpgrade(s, 'videoCalls', null)).toEqual({ ok: false, reason: 'error.locked' });
    expect(buyUpgrade(s, 'videoCalls', null)).toEqual({ ok: false, reason: 'error.locked' });
    expect(s.upgrades).toEqual([]);
    secondOffice(s);
    expect(canBuyUpgrade(s, 'videoCalls', null)).toEqual({ ok: true });
    expect(buyUpgrade(s, 'videoCalls', null)).toEqual({ ok: true });
    expect(upgradeMonthlyCost(s)).toBe(400);
  });

  it('header upgrades are bought for one department of one office', () => {
    const s = newGame();
    secondOffice(s);
    const acc1 = hire(s, 'accounting');
    const ops1 = hire(s, 'ops');
    const acc2 = hire(s, 'accounting', 3000, 'o2');
    expect(canBuyUpgrade(s, 'printer', null)).toEqual({ ok: false, reason: 'error.wrongPlace' });
    expect(canBuyUpgrade(s, 'printer', 'o9')).toEqual({ ok: false, reason: 'error.wrongPlace' });
    expect(canBuyUpgrade(s, 'standingDesk', 'o1')).toEqual({ ok: false, reason: 'error.wrongPlace' });
    expect(canBuyUpgrade(s, 'recruiter', 'o1')).toEqual({ ok: false, reason: 'error.wrongPlace' });
    expect(buyUpgrade(s, 'printer', 'o1')).toEqual({ ok: true });
    const next = nextDayEffects(s);
    expect(speedOf(next, acc1)).toBeCloseTo(1.08, 12);
    expect(speedOf(next, ops1)).toBe(1);
    expect(speedOf(next, acc2)).toBe(1);
  });

  it("the four Sales upgrades are bought for one office's Sales and cost what balance says", () => {
    const s = newGame();
    secondOffice(s);
    expect(upgradeCost('quoteTemplates', 1)).toEqual({ price: 2500, monthly: 0 });
    expect(upgradeCost('headsets', 1)).toEqual({ price: 1200, monthly: 0 });
    expect(upgradeCost('sharedInbox', 1)).toEqual({ price: 1000, monthly: 150 });
    expect(upgradeCost('salesTraining', 1)).toEqual({ price: 3000, monthly: 200 });
    for (const id of ['quoteTemplates', 'headsets', 'sharedInbox', 'salesTraining'] as const) {
      expect(UPGRADES[id]).toMatchObject({ shape: 'single', where: 'dept', dept: 'sales', levels: 1 });
      expect(canBuyUpgrade(s, id, null)).toEqual({ ok: false, reason: 'error.wrongPlace' });
    }
    const cash = s.cash;
    for (const id of ['quoteTemplates', 'headsets', 'sharedInbox', 'salesTraining'] as const) {
      expect(buyUpgrade(s, id, 'o1')).toEqual({ ok: true });
      expect(buyUpgrade(s, id, 'o1')).toEqual({ ok: false, reason: 'error.alreadyBought' });
    }
    expect(cash - s.cash).toBe(2500 + 1200 + 1000 + 3000);
    expect(s.yearTotals.upgrades).toBe(7700);
    expect(upgradeMonthlyCost(s)).toBe(150 + 200);
    // The other office buys its own.
    expect(nextLevel(s, 'headsets', 'o2')).toBe(1);
    const seller = hire(s, 'sales');
    expect(speedOf(nextDayEffects(s), seller)).toBeCloseTo(1.08, 12);
    expect(speedOf(nextDayEffects(s), hire(s, 'sales', 3000, 'o2'))).toBe(1);
  });

  it("the same single item can't be bought twice in one office, but another office can", () => {
    const s = newGame();
    secondOffice(s);
    expect(buyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: true });
    expect(nextLevel(s, 'espresso', 'o1')).toBeNull();
    const before = structuredClone(s);
    expect(buyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: false, reason: 'error.alreadyBought' });
    expect(s).toEqual(before);
    expect(buyUpgrade(s, 'espresso', 'o2')).toEqual({ ok: true });
    expect(upgradeMonthlyCost(s)).toBe(200);
    // A company item is bought once for the whole company.
    expect(buyUpgrade(s, 'standingDesk', null)).toEqual({ ok: true });
    expect(buyUpgrade(s, 'standingDesk', null)).toEqual({ ok: false, reason: 'error.alreadyBought' });
  });

  it('exactly enough cash buys it; one dollar short is refused and changes nothing', () => {
    const s = newGame();
    s.cash = 1499;
    expect(canBuyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: false, reason: 'error.cannotAfford' });
    const before = structuredClone(s);
    expect(buyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: false, reason: 'error.cannotAfford' });
    expect(s).toEqual(before);
    s.cash = 1500;
    expect(buyUpgrade(s, 'espresso', 'o1')).toEqual({ ok: true });
    expect(s.cash).toBe(0);
    expect(s.upgrades).toEqual([{ upgradeId: 'espresso', officeId: 'o1', level: 1, startDay: 0, endDay: null }]);
  });

  it('upgrades lower company value by exactly the cash spent', () => {
    const s = newGame();
    const start = companyValue(s);
    expect(buyUpgrade(s, 'officeEquipment', 'o1')).toEqual({ ok: true });
    expect(buyUpgrade(s, 'website', 'o1')).toEqual({ ok: true });
    expect(start.total - companyValue(s).total).toBe(2000 + 3000);
    expect(setPolicy(s, 'discountPricing', true)).toEqual({ ok: true });
    expect(start.total - companyValue(s).total).toBe(5000);
    expect(companyValue(s).network).toBe(start.network);
  });

  it('the effect texts take their numbers from balance', () => {
    expect([1, 2, 3].map((l) => upgradeParams('officeEquipment', l))).toEqual([{ p: 3 }, { p: 6 }, { p: 10 }]);
    expect([1, 2].map((l) => upgradeParams('website', l))).toEqual([{ p: 10 }, { p: 20 }]);
    expect(upgradeParams('openPlan', 1)).toEqual({ p: 8, n: 2, min: 2 });
    expect(upgradeParams('overtime', 1)).toEqual({ p: 10, salary: 10 });
    expect(upgradeParams('discountPricing', 1)).toEqual({ pts: 5, margin: 10 });
    expect(upgradeParams('rushRequests', 1)).toEqual({ p: 20, quote: 1, booking: 2 });
    expect(upgradeParams('cheaperBuilding', 1)).toEqual({ rent: 25, p: 10 });
    expect(upgradeParams('wallCalendar', 1)).toEqual({ from: 300, to: 200 });
    expect(upgradeParams('reminderLetters', 1)).toEqual({ from: 75, to: 50 });
    expect(upgradeParams('recruiter', 1)).toEqual({ n: 4, was: 3 });
    expect(upgradeParams('jobBoard', 1)).toEqual({ from: 400, to: 200 });
    expect(upgradeParams('agentGala', 1)).toEqual({ p: 25 });
    expect(upgradeParams('videoCalls', 1)).toEqual({ p: 10 });
    expect(upgradeParams('quoteTemplates', 1)).toEqual({ p: 20 });
    expect(upgradeParams('headsets', 1)).toEqual({ p: 8 });
    expect(upgradeParams('sharedInbox', 1)).toEqual({ d: 1 });
    expect(upgradeParams('salesTraining', 1)).toEqual({ pts: 3 });
    // Every text placeholder gets a number, in every language.
    for (const id of UPGRADE_IDS) {
      for (let level = 1; level <= UPGRADES[id].levels; level++) {
        const params = upgradeParams(id, level);
        for (const lang of ['en', 'zh-Hant', 'zh-Hans'] as const) {
          const keys = [`upgrade.${id}.effect`, `upgrade.${id}.cost`].filter((k) => Object.hasOwn(en, k)) as MsgKey[];
          for (const key of keys) expect(t(lang, key, params)).not.toMatch(/\{\w+\}/);
        }
      }
    }
  });

  it('profit equals the change in cash with one-time and monthly upgrade costs', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    hire(s, 'ops', 3000);
    s.cash += 100000;
    s.stats.revenue.push({ day: 5, invoices: 100000, charges: 0 });
    const buys = new Map<number, () => unknown>([
      [5, () => buyUpgrade(s, 'espresso', 'o1')],
      [40, () => buyUpgrade(s, 'website', 'o1')],
      [100, () => buyUpgrade(s, 'website', 'o1')],
      [200, () => buyUpgrade(s, 'tradeShow', 'o1')],
      // Day 210 is a month end: it's switched on after that month's salaries are paid.
      [210, () => setPolicy(s, 'overtime', true)],
    ]);
    for (let day = 1; day <= B.daysPerYear; day++) {
      if (day % B.daysPerMonth === 0) monthEndOn(s, day);
      s.day = day;
      const buy = buys.get(day);
      if (buy) expect(buy()).toEqual({ ok: true });
    }
    recordYearReport(s);

    const [r] = s.yearReports;
    // Espresso 1500 + 12 × 100; website I 3000 + 2 × 150 (days 60, 90); II 6000 + 9 × 300; the booth 4000.
    expect(r.upgrades).toBe(1500 + 1200 + 3000 + 300 + 6000 + 2700 + 4000);
    // Overtime shows in salaries: 7 months at 3000, then 5 at 3300 (days 240-360).
    expect(r.salaries).toBe(7 * 3000 + 5 * 3300);
    expect(r.profit).toBe(r.revenue - r.salaries - r.rent - r.software - r.fees - r.hiring - r.expansion - r.upgrades);
    expect(r.profit).toBe(r.cashEnd - r.cashStart);
    expect(s.ended).toBeNull();
  });
});
