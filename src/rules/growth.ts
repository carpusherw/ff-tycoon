import { B } from './balance';
import { nextFloat } from './rng';

/** FNV-1a of a string, as a 32-bit integer. */
function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h | 0;
}

/**
 * How many stars a person can earn, 1 to 5, at the chances of `B.growth.potentialChance`. It is fixed by the run's
 * seed and the person's id, from one draw of a stream of its own, so it reads and writes no state: a roll's main
 * random stream stays as it was, and an older save loads to the same potentials every time.
 */
export function potentialOf(seed: number, id: string): number {
  const rngState = (hashId(id) ^ Math.imul(seed | 0, 0x9e3779b1) ^ 0x51a7e5) | 0;
  const r = nextFloat({ rngState });
  const chances = B.growth.potentialChance;
  let below = 0;
  for (let i = 0; i < chances.length; i++) {
    below += chances[i];
    if (r < below) return i + 1;
  }
  return chances.length;
}
