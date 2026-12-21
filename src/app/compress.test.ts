import { COMPRESSED_MARKER, compressText, expandText } from './compress';

const fixtures = Object.entries(
  import.meta.glob<string>('./__fixtures__/saves/*/*.json', { eager: true, query: '?raw', import: 'default' }),
).map(([path, raw]) => [path.replace('./__fixtures__/saves/', ''), raw] as const);

/** A large, save-like text: many rows that repeat their shape, with numbers and names that vary. */
function largeText(rows: number): string {
  const names = ['Higglewump Home Decor', 'Quillfeather Tea Co.', 'Bramblecask Imports', 'Puddlestone Toys'];
  const list = Array.from({ length: rows }, (_, i) => [
    `sh${100_000 + i}`, 'sale', `c${i % 4000}`, i % 3 ? 'o1' : 'o2', i % 2 ? 'export' : 'import', 'TPE', 'RTM',
    { kind: 'office', officeId: 'o1' }, { kind: 'agent', agentId: `a${i % 17}` }, i % 5 ? 'lost' : 'atSea',
    800 + ((i * 37) % 900), (i * 13) % 400, 0, false, null, null, null, false, false, false, null, null,
    names[i % names.length], ((i * 7919) % 1000) / 997,
  ]);
  return JSON.stringify({ version: 6, day: 3149, shipments: { keys: ['id'], rows: list } });
}

/** Every character's code below U+0020 or a surrogate (U+D800–U+DFFF). */
const unsafeChars = (s: string) =>
  [...Array(s.length).keys()].map((i) => s.charCodeAt(i)).filter((c) => c < 0x20 || (c >= 0xd800 && c <= 0xdfff));

describe('compressText and expandText', () => {
  it.each(fixtures)('round-trips the fixture %s', (_path, raw) => {
    const stored = compressText(raw);
    expect(stored[0]).toBe(COMPRESSED_MARKER);
    expect(expandText(stored)).toBe(raw);
  });

  it('round-trips a large text, and text outside ASCII', () => {
    const big = largeText(30_000);
    expect(expandText(compressText(big))).toBe(big);
    const words = JSON.stringify({ name: '台北 Trading — 運河大排長龍 😀', empty: '' });
    expect(expandText(compressText(words))).toBe(words);
    expect(expandText(compressText(''))).toBe('');
  });

  it('stores no control character and no surrogate, even where the text has them', () => {
    const text = largeText(5_000) + '\u0000\u0001😀';
    const stored = compressText(text);
    expect(unsafeChars(stored)).toEqual([]);
    expect(expandText(stored)).toBe(text);
  });

  it('a marked text never starts JSON or an older save', () => {
    expect(() => JSON.parse(COMPRESSED_MARKER)).toThrow();
    for (const [path, raw] of fixtures) expect(raw[0], path).not.toBe(COMPRESSED_MARKER);
    expect(COMPRESSED_MARKER.trim()).toBe(COMPRESSED_MARKER);
  });

  it('a large save takes a small share of the characters', () => {
    // A 10-year save is rows of the same shape: on the owner-scale saves measured for #50 the stored text was 1/15 to
    // 1/16 of the plain one (3,337,840 → 208,369 characters), and 1/12 for the v6 late-game fixture. Asserted: 1/8.
    const big = largeText(30_000);
    expect(compressText(big).length).toBeLessThan(big.length / 8);
    // The largest frozen fixture, a real save.
    const [path, raw] = fixtures.reduce((a, b) => (b[1].length > a[1].length ? b : a));
    expect(compressText(raw).length, path).toBeLessThan(raw.length / 8);
  });

  describe('expandText returns null, without throwing, for anything not a whole compressed text', () => {
    const stored = compressText(largeText(2_000));
    const at = (i: number, c: string) => stored.slice(0, i) + c + stored.slice(i + 1);

    it.each<[string, string]>([
      ['plain JSON', '{"version":6}'],
      ['an empty string', ''],
      ['the marker alone', COMPRESSED_MARKER],
      ['the marker and part of the length', stored.slice(0, 2)],
      ['the header alone', stored.slice(0, 3)],
      ['a truncated text', stored.slice(0, -1)],
      ['a text cut in half', stored.slice(0, stored.length >> 1)],
      ['a text with one character more', `${stored}A`],
      ['a text with a character changed in its middle', at(stored.length >> 1, stored[stored.length >> 1] === 'A' ? 'B' : 'A')],
      ['a text with its last character changed', at(stored.length - 1, stored.at(-1) === 'A' ? 'B' : 'A')],
      ['a text with its length changed', at(1, stored[1] === 'A' ? 'B' : 'A')],
      ['a text with a character out of the packing range', at(10, '\u0001')],
      ['a text with a surrogate in it', at(10, '\ud800')],
      ['the wrong marker', at(0, '{')],
    ])('%s', (_name, text) => {
      expect(expandText(text)).toBeNull();
    });
  });
});
