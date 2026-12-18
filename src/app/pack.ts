import { isRecord } from './saveGuards';

/**
 * The save's longest lists. Stored, each is one header of keys and a row of values per record, so the keys aren't
 * repeated for every record. Only the top level of a record becomes a row; nested values are kept as they are.
 */
const LISTS = ['shipments', 'tasks', 'customers'] as const;

interface Packed {
  keys: string[];
  rows: unknown[][];
}

/** `list` as rows under its first record's keys, or `list` itself when it's empty or its records' keys differ. */
function packList(list: unknown): unknown {
  if (!Array.isArray(list) || list.length === 0 || !isRecord(list[0])) return list;
  const keys = Object.keys(list[0]);
  const rows: unknown[][] = [];
  for (const record of list) {
    if (!isRecord(record) || Object.keys(record).length !== keys.length) return list;
    const row: unknown[] = [];
    for (const key of keys) {
      // A value JSON would leave out would come back as null from a row.
      if (!Object.hasOwn(record, key) || record[key] === undefined) return list;
      row.push(record[key]);
    }
    rows.push(row);
  }
  return { keys, rows } satisfies Packed;
}

/**
 * Whether `v` has exactly the shape `packList` writes: only `keys` and `rows`, at least one of each, no key named
 * twice and every row as long as the keys. Anything else is left for validation to reject, since unpacking it could
 * lose data (a key named twice keeps only its last value).
 */
function isPacked(v: unknown): v is Packed {
  if (!isRecord(v) || Object.keys(v).length !== 2 || !Array.isArray(v.keys) || !Array.isArray(v.rows)) return false;
  const keys = v.keys as unknown[];
  return (
    keys.length > 0 &&
    v.rows.length > 0 &&
    keys.every((k) => typeof k === 'string') &&
    new Set(keys).size === keys.length &&
    v.rows.every((r) => Array.isArray(r) && r.length === keys.length)
  );
}

function unpackList({ keys, rows }: Packed): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, row[i]])));
}

/** The save to store: its long lists as rows. `state` itself isn't changed. */
export function packSave(state: unknown): unknown {
  if (!isRecord(state)) return state;
  const packed = { ...state };
  for (const key of LISTS) if (Object.hasOwn(state, key)) packed[key] = packList(state[key]);
  return packed;
}

/**
 * A parsed save with its lists back as records. A plain save, of any version, comes back as it is, and so does a
 * list that only looks packed, for validation to reject.
 */
export function unpackSave(raw: unknown): unknown {
  if (!isRecord(raw) || !LISTS.some((key) => isPacked(raw[key]))) return raw;
  const unpacked = { ...raw };
  for (const key of LISTS) {
    const list = raw[key];
    if (isPacked(list)) unpacked[key] = unpackList(list);
  }
  return unpacked;
}
