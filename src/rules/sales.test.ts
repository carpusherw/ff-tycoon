import { B } from './balance';
import { foldEffects, winChanceAt, type EffectTable } from './effects';
import { createGame } from './newGame';
import { winChance } from './sales';
import type { Employee, GameState } from './types';

const game = (): GameState => createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
const none: EffectTable = foldEffects(game(), 1);

function salesperson(winRate: number): Employee {
  return { ...game().employees[0], winRate };
}

describe('winChance', () => {
  it('rough rate scales the salesperson', () => {
    expect(winChance(salesperson(0.5), none, 'o1')).toBeCloseTo(0.3, 10);
  });

  it('clamped high', () => {
    expect(winChance(salesperson(2), none, 'o1')).toBe(0.95);
  });

  it('clamped low', () => {
    expect(winChance(salesperson(0.01), none, 'o1')).toBe(0.05);
  });

  it('GoFreight RMS and discount pricing each add their points, and the 95% clamp holds', () => {
    const s = game();
    s.subscriptions.push({ productId: 'gofreightRms', startDay: 0, endDay: null, replaces: null });
    const rms = foldEffects(s, 30);
    s.upgrades.push({ upgradeId: 'discountPricing', officeId: null, level: 1, startDay: 0, endDay: null });
    const both = foldEffects(s, 30);
    const rmsBonus = B.software.products.gofreightRms.winBonus;
    const discountBonus = B.upgrades.discountPricing.winBonus;
    expect(discountBonus).toBe(0.05);
    expect(winChanceAt(rms, 'o1', 0.3)).toBeCloseTo(0.3 + rmsBonus, 10);
    expect(winChanceAt(both, 'o1', 0.3)).toBeCloseTo(0.3 + rmsBonus + discountBonus, 10);
    // A rate of 0.5 is a rough 0.3.
    expect(winChance(salesperson(0.5), rms, 'o1')).toBeCloseTo(0.3 + rmsBonus, 10);
    expect(winChance(salesperson(0.5), both, 'o1')).toBeCloseTo(0.3 + rmsBonus + discountBonus, 10);
    expect(winChance(salesperson(1.5), both, 'o1')).toBe(0.95);
  });
});
