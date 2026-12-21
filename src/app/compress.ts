import { deflateSync, inflateSync } from 'fflate';

/**
 * How the save is stored: its JSON text, deflated and written as characters. A save stored this way starts with
 * `COMPRESSED_MARKER`, which can't start JSON, so a plain JSON save (every save from before #50, the frozen fixtures,
 * a test's seeded save) is told apart by its first character and still loads.
 *
 * After the marker: two characters holding the payload's byte count (15 bits each), then the payload packed 15 bits to
 * a character. The payload is the Adler-32 checksum of the text's UTF-8 bytes (4 bytes, big-endian) followed by those
 * bytes deflated. Each character is a 15-bit value plus 0x20, so every stored character lies in U+0020–U+801F: no
 * control characters and no surrogates, which some browsers would change or refuse. The last character's unused bits
 * are zero.
 */
export const COMPRESSED_MARKER = '~';

const OFFSET = 0x20;
const BITS = 15;
const MASK = (1 << BITS) - 1;
/** The checksum's bytes at the payload's start. */
const SUM_BYTES = 4;
/** `String.fromCharCode` takes its characters as arguments: this many at a time. */
const CHUNK = 0x2000;

function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; ) {
    // 5552 bytes is the most that can be summed before `b` could pass 2^32.
    const end = Math.min(i + 5552, bytes.length);
    for (; i < end; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Characters for 15-bit values. */
function charsOf(values: Uint16Array): string {
  let out = '';
  for (let i = 0; i < values.length; i += CHUNK) {
    out += String.fromCharCode(...values.subarray(i, i + CHUNK));
  }
  return out;
}

/** `bytes` 15 bits to a character, the last character's unused bits zero. */
function pack(bytes: Uint8Array): string {
  const values = new Uint16Array(Math.ceil((bytes.length * 8) / BITS));
  let acc = 0;
  let bits = 0;
  let j = 0;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    if (bits >= BITS) {
      bits -= BITS;
      values[j++] = ((acc >>> bits) & MASK) + OFFSET;
      acc &= (1 << bits) - 1;
    }
  }
  if (bits > 0) values[j] = ((acc << (BITS - bits)) & MASK) + OFFSET;
  return charsOf(values);
}

/** The 15-bit value of `text`'s character at `i`, or -1 when it's outside the packing's range. */
function valueAt(text: string, i: number): number {
  const v = text.charCodeAt(i) - OFFSET;
  return v >= 0 && v <= MASK ? v : -1;
}

/**
 * The `n` bytes packed in `text` from character `from` to its end, or null when that isn't exactly how `pack` writes
 * `n` bytes: another number of characters, a character outside the range, or unused bits that aren't zero.
 */
function unpack(text: string, from: number, n: number): Uint8Array | null {
  if (text.length - from !== Math.ceil((n * 8) / BITS)) return null;
  const bytes = new Uint8Array(n);
  let acc = 0;
  let bits = 0;
  let j = 0;
  for (let i = from; i < text.length; i++) {
    const v = valueAt(text, i);
    if (v < 0) return null;
    acc = (acc << BITS) | v;
    bits += BITS;
    while (bits >= 8 && j < n) {
      bits -= 8;
      bytes[j++] = (acc >>> bits) & 0xff;
    }
    acc &= (1 << bits) - 1;
  }
  return acc === 0 ? bytes : null;
}

/** `text` as it's stored: deflated and packed behind `COMPRESSED_MARKER` (see there). */
export function compressText(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const deflated = deflateSync(bytes);
  const payload = new Uint8Array(SUM_BYTES + deflated.length);
  new DataView(payload.buffer).setUint32(0, adler32(bytes));
  payload.set(deflated, SUM_BYTES);
  const n = payload.length;
  if (n > MASK * (MASK + 1) + MASK) throw new RangeError('text too large to store');
  return COMPRESSED_MARKER + String.fromCharCode((n >>> BITS) + OFFSET, (n & MASK) + OFFSET) + pack(payload);
}

/**
 * The text `compressText` stored as `stored`, or null when `stored` isn't one whole: no marker (plain JSON, an empty
 * string), cut short or added to, a character out of range, or bytes that don't inflate or don't match the checksum.
 * Never throws.
 */
export function expandText(stored: string): string | null {
  if (stored.length < 3 || stored[0] !== COMPRESSED_MARKER) return null;
  const hi = valueAt(stored, 1);
  const lo = valueAt(stored, 2);
  if (hi < 0 || lo < 0) return null;
  const n = hi * (MASK + 1) + lo;
  if (n <= SUM_BYTES) return null;
  const payload = unpack(stored, 3, n);
  if (!payload) return null;
  try {
    const bytes = inflateSync(payload.subarray(SUM_BYTES));
    if (adler32(bytes) !== new DataView(payload.buffer).getUint32(0)) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
