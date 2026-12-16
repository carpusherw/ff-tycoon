import { missingRuns, sourcesOf } from './check-sources';

/** Every source file under the repository's src and scripts folders, as text, by its path from the root. */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob(['/src/**/*.{ts,tsx}', '/scripts/*.ts', '!**/*.test.{ts,tsx}', '!**/__fixtures__/**'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>,
  ).map(([path, text]) => [path.slice(1), text]),
);

describe("the survival check's saved runs", () => {
  it("its fingerprint covers every file a run imports, from simulate-events.ts on, and nothing else", () => {
    const files = sourcesOf('scripts/simulate-events.ts', (path) => SOURCES[path]);
    for (const path of [
      'scripts/simulate-events.ts',
      'scripts/save-fixtures.ts',
      'scripts/survival-players.ts',
      'src/rules/step.ts',
      'src/rules/eventStep.ts',
      'src/rules/balance.ts',
    ]) {
      expect(files, path).toContain(path);
    }
    // The rules' files a run never reaches (the screen's helpers) don't move it.
    expect(files).not.toContain('src/rules/overview.ts');
    expect(files.some((p) => p.startsWith('src/ui/') || p.endsWith('.test.ts'))).toBe(false);
    expect(new Set(files).size).toBe(files.length);
  });

  it('follows relative imports of every form and leaves packages alone', () => {
    const tree: Record<string, string> = {
      'a/main.ts': "import { x } from './x';\nimport type { T } from '../b/t';\nexport { y } from './y';\nimport 'react';\n",
      'a/x.ts': "import data from './data.json' with { type: 'json' };\nimport { z } from './z/index';",
      'a/y.ts': 'export const y = 1;',
      'a/data.json': '{}',
      'a/z/index.ts': "export * from '../x';",
      'b/t.ts': 'export type T = 1;',
    };
    expect(sourcesOf('a/main.ts', (p) => tree[p]).sort()).toEqual(Object.keys(tree).sort());
  });

  it('counts the runs a saved check still lacks', () => {
    const key = (r: { seed: number; events: boolean }) => `${r.seed} ${r.events}`;
    const expected = [1, 2, 3].flatMap((seed) => [false, true].map((events) => ({ seed, events })));
    expect(missingRuns(expected, expected, key)).toBe(0);
    expect(missingRuns(expected, expected.slice(3), key)).toBe(3);
    // A run saved twice is still one.
    expect(missingRuns(expected, [...expected.slice(1), expected[1]], key)).toBe(1);
  });
});
