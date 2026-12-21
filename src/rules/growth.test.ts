import { B } from './balance';
import { potentialOf } from './growth';

describe('potential', () => {
  it('is a whole number of stars from 1 to 5', () => {
    for (let i = 0; i < 1000; i++) {
      const p = potentialOf(7, `e${i}`);
      expect(Number.isInteger(p)).toBe(true);
      expect(p).toBeGreaterThanOrEqual(1);
      expect(p).toBeLessThanOrEqual(5);
    }
  });

  it('is the same for the same seed and id', () => {
    for (const [seed, id] of [[1, 'e2'], [42, 'k17'], [-99, 'e3005']] as const) {
      expect(potentialOf(seed, id)).toBe(potentialOf(seed, id));
    }
  });

  it('changes with the seed, so two runs give the same id different potentials', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `k${i}`);
    const differ = ids.filter((id) => potentialOf(1, id) !== potentialOf(2, id));
    expect(differ.length).toBeGreaterThan(100);
  });

  it.each([1, 2, 12345])('over 10,000 ids lands within 2 points of each starting chance (seed %i)', (seed) => {
    const n = 10_000;
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) counts[potentialOf(seed, `${i % 2 ? 'e' : 'k'}${i}`) - 1]++;
    B.growth.potentialChance.forEach((chance, i) => {
      expect(Math.abs(counts[i] / n - chance), `${i + 1} stars`).toBeLessThanOrEqual(0.02);
    });
  });
});
