import { createGame } from '../rules/newGame';
import type { GameState } from '../rules/types';
import lateGame from './__fixtures__/saves/v5/day-2000-late-game.json?raw';
import { packSave, unpackSave } from './pack';
import { loadGame, SAVE_KEY } from './persistence';

function storageWith(raw: string): Storage {
  const data = new Map([[SAVE_KEY, raw]]);
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}

/** `state` as it comes back from the stored text. */
const throughText = (state: unknown): unknown => unpackSave(JSON.parse(JSON.stringify(packSave(state))));

const LISTS = ['shipments', 'tasks', 'customers'] as const;

describe('packing a save', () => {
  const late = () => loadGame(storageWith(lateGame))!;

  it('a late game packs its lists into rows and comes back equal', () => {
    const s = late();
    const packed = packSave(s) as Record<string, unknown>;
    for (const key of LISTS) {
      expect(s[key].length, key).toBeGreaterThan(0);
      expect(packed[key], key).toEqual({ keys: Object.keys(s[key][0]), rows: expect.any(Array) });
    }
    expect(throughText(s)).toEqual(s);
  });

  it("doesn't change the state it packs", () => {
    const s = late();
    const before = structuredClone(s);
    packSave(s);
    expect(s).toEqual(before);
  });

  it('stores a late game in under 60% of the plain text', () => {
    const s = late();
    expect(JSON.stringify(packSave(s)).length).toBeLessThan(JSON.stringify(s).length * 0.6);
  });

  it('leaves a list whose records differ in keys as a plain list, and it still round-trips', () => {
    const s = late();
    delete (s.tasks[1] as Partial<GameState['tasks'][number]>).what;
    const packed = packSave(s) as Record<string, unknown>;
    expect(packed.tasks).toBe(s.tasks);
    expect(packed.shipments).not.toBe(s.shipments);
    expect(throughText(s)).toEqual(s);
  });

  it('leaves a list with an extra key in one record as a plain list', () => {
    const s = late();
    (s.customers[2] as unknown as Record<string, unknown>).extra = 1;
    expect((packSave(s) as Record<string, unknown>).customers).toBe(s.customers);
    expect(throughText(s)).toEqual(s);
  });

  it('round-trips empty lists', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.shipments = [];
    s.tasks = [];
    s.customers = [];
    expect((packSave(s) as Record<string, unknown>).shipments).toEqual([]);
    expect(throughText(s)).toEqual(s);
  });

  it('returns a plain save unchanged when unpacking', () => {
    const plain = JSON.parse(lateGame) as unknown;
    const copy = structuredClone(plain);
    expect(unpackSave(plain)).toEqual(copy);
  });

  it.each<[string, unknown]>([
    ['rows that are not a list', { keys: ['id'], rows: 'x' }],
    ['a row of the wrong length', { keys: ['id', 'name'], rows: [['c1']] }],
    ['a row that is not a list', { keys: ['id'], rows: [{ id: 'c1' }] }],
    ['keys that are not strings', { keys: [1], rows: [['c1']] }],
    ['a key named twice', { keys: ['id', 'name', 'name'], rows: [['c1', 'Acme', 'Other']] }],
    ['a property besides keys and rows', { keys: ['id'], rows: [['c1']], extra: 1 }],
    ['no rows', { keys: ['id'], rows: [] }],
    ['no keys', { keys: [], rows: [[]] }],
  ])('leaves a malformed packed list as it is: %s', (_name, customers) => {
    const raw = { version: 5, customers };
    const unpacked = unpackSave(raw) as Record<string, unknown>;
    expect(unpacked.customers).toBe(customers);
    expect(unpacked).toEqual({ version: 5, customers });
  });

  it('a record with an undefined value is stored as plain JSON would store it: the list stays plain, the key is dropped', () => {
    const s = late();
    (s.customers[0] as unknown as Record<string, unknown>).name = undefined;
    expect((packSave(s) as Record<string, unknown>).customers).toBe(s.customers);
    const loaded = throughText(s) as GameState;
    expect(loaded).toEqual(JSON.parse(JSON.stringify(s)));
    expect(Object.hasOwn(loaded.customers[0], 'name')).toBe(false);
    expect(Object.keys(loaded.customers[1])).toContain('name');
  });

  it('returns anything that is not a save unchanged', () => {
    for (const value of [null, 'text', 3, [1, 2], undefined]) {
      expect(packSave(value)).toBe(value);
      expect(unpackSave(value)).toBe(value);
    }
  });
});
