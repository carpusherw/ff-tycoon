import { B } from './balance';
import { foldEffects, winBonus, type EffectTable } from './effects';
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

  it('GoFreight RMS and discount pricing each add 5 points, and the 95% clamp holds', () => {
    const s = game();
    s.subscriptions.push({ productId: 'gofreightRms', startDay: 0, endDay: null, replaces: null });
    const rms = foldEffects(s, 30);
    s.upgrades.push({ upgradeId: 'discountPricing', officeId: null, level: 1, startDay: 0, endDay: null });
    const both = foldEffects(s, 30);
    expect(B.software.products.gofreightRms.winBonus).toBe(0.05);
    expect(B.upgrades.discountPricing.winBonus).toBe(0.05);
    expect(winBonus(rms, 'o1')).toBeCloseTo(0.05, 10);
    expect(winBonus(both, 'o1')).toBeCloseTo(0.1, 10);
    expect(winChance(salesperson(0.5), rms, 'o1')).toBeCloseTo(0.35, 10);
    expect(winChance(salesperson(0.5), both, 'o1')).toBeCloseTo(0.4, 10);
    expect(winChance(salesperson(1.5), both, 'o1')).toBe(0.95);
  });
});
