/**
 * What `simulate-events.mjs` needs to trust a saved check: the files a run is played and measured by, and how many of
 * a check's runs a saved file still lacks. Kept apart from `simulate-events.ts` so it has nothing to do with the rules.
 */

/** Joins a relative import to the folder of the file it is in, as a path from the repository's root. */
function resolve(from: string, spec: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const part of spec.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/** Relative imports and re-exports, type-only ones too, static or dynamic. */
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/g;

/**
 * Every file `entry` reaches through relative imports, `entry` first, each once, as paths from the repository's root.
 * `read` gives a file's text, or undefined where there is none. An import without an extension may name a `.ts` or
 * `.tsx` file or a folder's `index.ts`. Packages are left out: their versions are pinned.
 */
export function sourcesOf(entry: string, read: (path: string) => string | undefined): string[] {
  const seen: string[] = [];
  const visit = (path: string) => {
    if (seen.includes(path)) return;
    const text = read(path);
    if (text === undefined) throw new Error(`can't read ${path}`);
    seen.push(path);
    if (!/\.[cm]?[jt]sx?$/.test(path)) return;
    for (const [, spec] of text.matchAll(IMPORT)) {
      const base = resolve(path, spec);
      const found = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => read(p) !== undefined);
      if (!found) throw new Error(`${path} imports ${spec}, which isn't there`);
      visit(found);
    }
  };
  visit(entry);
  return seen;
}

/** How many of the `expected` runs `saved` lacks, a run saved twice counting once. */
export function missingRuns<T>(expected: readonly T[], saved: readonly T[], key: (run: T) => string): number {
  const have = new Set(saved.map(key));
  return expected.filter((run) => !have.has(key(run))).length;
}
