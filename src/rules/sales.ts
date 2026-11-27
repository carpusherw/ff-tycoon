import { B } from './balance';
import { winBonus, type EffectTable } from './effects';
import type { Employee } from './types';

/** Chance the salesperson wins a quote at `officeId` at the rough rate, plus any bonus, clamped to `B.winClamp`. */
export function winChance(salesperson: Employee, fx: EffectTable, officeId: string): number {
  const [min, max] = B.winClamp;
  return Math.min(max, Math.max(min, salesperson.winRate * B.roughRateFactor + winBonus(fx, officeId)));
}
