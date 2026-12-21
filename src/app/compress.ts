import { deflateSync, Inflate } from 'fflate';

/**
 * How the save is stored: its JSON text, deflated and written as characters. A save stored this way starts with
 * `COMPRESSED_MARKER`, which can't start JSON, so a plain JSON save (every save from before #50, the frozen fixtures,
 * a test's seeded save) is told apart by its first character and still loads.
 *
 * After the marker, a header of four characters: two holding the payload's byte count, then two holding the text's
 * UTF-8 byte count, each a 30-bit number, high 15 bits first. Two characters each because one holds only 15 bits
 * (32,767), and two (about a billion) cover `MAX_TEXT_BYTES`. Then the payload, packed 15 bits to a character: the
 * Adler-32 checksum of the text's UTF-8 bytes (4 bytes, big-endian) followed by those bytes deflated. Each character
 * is a 15-bit value plus 0x20, so every stored character lies in U+0020–U+801F: no control characters and no
 * surrogates, which some browsers would change or refuse. The last character's unused bits are zero.
 *
 * Reading inflates at most the stated text length: a damaged or hand-made value that would inflate further is
 * refused as soon as it passes it, so it can't take the tab's memory on load.
 */
export const COMPRESSED_MARKER = '~';

/**
 * The most UTF-8 bytes a stored text may hold: 64 MiB, about 7 times the largest state measured unpruned (9.5 million
 * characters, #50). `compressText` throws above it and `expandText` refuses a header that states more.
 */
export const MAX_TEXT_BYTES = 64 * 1024 * 1024;

const OFFSET = 0x20;
const BITS = 15;
const MASK = (1 << BITS) - 1;
/** The checksum's bytes at the payload's start. */
const SUM_BYTES = 4;
/** The marker and the header's four characters. */
const HEAD = 5;
/** Deflated bytes inflated at a time: each can grow to at most about 1,032 bytes, so a step stays near 1 MB. */
const INFLATE_STEP = 1024;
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

/** A 30-bit number as two characters, high 15 bits first. */
const twoChars = (n: number) => String.fromCharCode((n >>> BITS) + OFFSET, (n & MASK) + OFFSET);

/** The 30-bit number in `text`'s characters at `i` and `i + 1`, or -1 when either is out of range. */
function numberAt(text: string, i: number): number {
  const hi = valueAt(text, i);
  const lo = valueAt(text, i + 1);
  return hi < 0 || lo < 0 ? -1 : hi * (MASK + 1) + lo;
}

/**
 * The `n` bytes `deflated` inflates to, or null when it inflates to more or fewer, or isn't a whole deflate stream. It
 * is fed a step at a time and dropped as soon as it passes `n` bytes, so no more than about `n` plus one step's output
 * is ever made.
 */
function inflateExactly(deflated: Uint8Array, n: number): Uint8Array | null {
  const out = new Uint8Array(n);
  let at = 0;
  let over = false;
  const inflate = new Inflate((chunk) => {
    if (over || chunk.length > n - at) {
      over = true;
      return;
    }
    out.set(chunk, at);
    at += chunk.length;
  });
  for (let i = 0; i < deflated.length && !over; i += INFLATE_STEP) {
    // The last push says the stream must end there: fflate throws if it doesn't.
    inflate.push(deflated.subarray(i, i + INFLATE_STEP), i + INFLATE_STEP >= deflated.length);
  }
  return !over && at === n && deflated.length > 0 ? out : null;
}

/** `text` as it's stored: deflated and packed behind `COMPRESSED_MARKER` (see there). Throws over `MAX_TEXT_BYTES`. */
export function compressText(text: string): string {
  // A UTF-8 text has at least as many bytes as UTF-16 characters, so a longer text is refused before encoding it.
  if (text.length > MAX_TEXT_BYTES) throw new RangeError('text too large to store');
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_TEXT_BYTES) throw new RangeError('text too large to store');
  const deflated = deflateSync(bytes);
  const payload = new Uint8Array(SUM_BYTES + deflated.length);
  new DataView(payload.buffer).setUint32(0, adler32(bytes));
  payload.set(deflated, SUM_BYTES);
  return COMPRESSED_MARKER + twoChars(payload.length) + twoChars(bytes.length) + pack(payload);
}

/**
 * The text `compressText` stored as `stored`, or null when `stored` isn't one whole: no marker (plain JSON, an empty
 * string), cut short or added to, a character out of range, a stated text length over `MAX_TEXT_BYTES`, or bytes that
 * don't inflate to exactly the stated length or don't match the checksum. Never throws.
 */
export function expandText(stored: string): string | null {
  if (stored.length < HEAD || stored[0] !== COMPRESSED_MARKER) return null;
  const n = numberAt(stored, 1);
  const textBytes = numberAt(stored, 3);
  if (n <= SUM_BYTES || textBytes < 0 || textBytes > MAX_TEXT_BYTES) return null;
  const payload = unpack(stored, HEAD, n);
  if (!payload) return null;
  try {
    const bytes = inflateExactly(payload.subarray(SUM_BYTES), textBytes);
    if (!bytes || adler32(bytes) !== new DataView(payload.buffer).getUint32(0)) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
