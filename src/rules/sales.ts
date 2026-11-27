import { B } from './balance';
import { winChanceAt, type EffectTable } from './effects';
import type { Employee } from './types';

/** Chance the salesperson wins a quote at `officeId`: the rough rate through the effects, clamped to `B.winClamp`. */
export function winChance(salesperson: Employee, fx: EffectTable, officeId: string): number {
  const [min, max] = B.winClamp;
  return Math.min(max, Math.max(min, winChanceAt(fx, officeId, salesperson.winRate * B.roughRateFactor)));
}
