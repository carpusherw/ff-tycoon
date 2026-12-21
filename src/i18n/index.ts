import { en, type MsgKey } from './en';
import { zhHans } from './zhHans';
import { zhHant } from './zhHant';

export type { MsgKey } from './en';

export type Lang = 'en' | 'zh-Hant' | 'zh-Hans';

const dicts: Record<Lang, Record<MsgKey, string>> = { en, 'zh-Hant': zhHant, 'zh-Hans': zhHans };

const TRADITIONAL_REGIONS = ['tw', 'hk', 'mo'];

/** The game language a browser language tag asks for, or null when the game doesn't offer it. */
function langOf(tag: string): Lang | null {
  const parts = tag.toLowerCase().split(/[-_]/);
  if (parts[0] === 'en') return 'en';
  if (parts[0] !== 'zh') return null;
  if (parts.includes('hant')) return 'zh-Hant';
  if (parts.includes('hans')) return 'zh-Hans';
  return parts.some((p) => TRADITIONAL_REGIONS.includes(p)) ? 'zh-Hant' : 'zh-Hans';
}

/** Picks the game language from the browser's preferred languages: the first one the game offers wins. */
export function detectLang(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const lang = langOf(tag);
    if (lang) return lang;
  }
  return 'en';
}

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/** Chinese and Japanese letters, which sit against Chinese text with no space. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u30fc]/u;

/** Whether Chinese typesetting spaces this letter from Chinese text: any letter but a Chinese or Japanese one. */
const spacedLetter = (ch: string | undefined) => ch !== undefined && /\p{L}/u.test(ch) && !CJK.test(ch);

/**
 * Chinese typesetting puts a space between Chinese characters and a word in another writing ("招募 OP", "錄用 Mia："),
 * but none before a Chinese or Japanese name ("錄用宏仁："). The copy has those spaces where it can see the word; a
 * param dropped in ("OP", a name) gets them here. The value's own first and last letters decide, looked at inside the
 * isolates of a right-to-left value (however many there are), and the space goes outside them.
 */
function spaced(value: string, before: string | undefined, after: string | undefined): string {
  const inner = value.replace(/^[\u2066-\u2068]+|\u2069+$/g, '');
  let out = value;
  if (before && HAN.test(before) && spacedLetter(inner.match(/^\p{L}/u)?.[0])) out = ` ${out}`;
  if (after && HAN.test(after) && spacedLetter(inner.match(/(\p{L})\p{M}*$/u)?.[1])) out = `${out} `;
  return out;
}

const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * A param in right-to-left letters (an Arabic name) goes in between U+2068 and U+2069, as a run of its own: otherwise
 * it would pull the number or punctuation that follows it to its side ("Hiring ⁨محمد⁩: −$3,200 / mo"). A
 * left-to-right param can't be pulled out of place in the game's left-to-right sentences, so it goes in as it is.
 */
export function isolated(value: string): string {
  return RIGHT_TO_LEFT.test(value) && !isOneIsolate(value) ? `\u2068${value}\u2069` : value;
}

/** Whether the value is a single isolate from its first character to its last ("⁨محمد⁩", not "⁨a⁩ b ⁨c⁩"). */
function isOneIsolate(value: string): boolean {
  if (!/^[\u2066-\u2068]/.test(value) || !value.endsWith('\u2069')) return false;
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch >= '\u2066' && ch <= '\u2068') depth++;
    else if (ch === '\u2069' && depth > 0 && --depth === 0) return i === value.length - 1;
  }
  return false;
}

export function t(lang: Lang, key: MsgKey, params?: Record<string, string | number>): string {
  const template = dicts[lang][key] || en[key] || key;
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string, offset: number) => {
    if (!Object.hasOwn(params, name)) return match;
    const value = isolated(String(params[name]));
    return lang === 'en' ? value : spaced(value, template[offset - 1], template[offset + match.length]);
  });
}

/**
 * The spaces `t` would put around `value` standing for `{param}` in `key`'s copy (Chinese typesetting's, see
 * `spaced`), as [before, after]: for a param drawn as an element of its own with `tx`, such as a person's name in its
 * own `lang`.
 */
export function spacesAround(lang: Lang, key: MsgKey, param: string, value: string): [string, string] {
  if (lang === 'en') return ['', ''];
  const template = dicts[lang][key] || en[key] || key;
  const match = `{${param}}`;
  const at = template.indexOf(match);
  if (at < 0) return ['', ''];
  const out = spaced(value, template[at - 1], template[at + match.length]);
  const start = out.indexOf(value);
  return [out.slice(0, start), out.slice(start + value.length)];
}

/**
 * A list joined the way the language writes it ("FMS, RMS, and AI", "FMS、RMS 和 AI"), with Chinese's space between
 * a Latin word and the Chinese connector.
 */
export function listOf(lang: Lang, items: readonly string[]): string {
  const joined = new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(items);
  if (lang === 'en') return joined;
  return joined
    .replace(new RegExp(`([A-Za-z0-9])(?=${HAN.source})`, 'g'), '$1 ')
    .replace(new RegExp(`(${HAN.source})(?=[A-Za-z0-9])`, 'g'), '$1 ');
}

export function formatMoney(lang: Lang, n: number): string {
  return new Intl.NumberFormat(lang, {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(n);
}

/** The base of every key that comes in plural forms: `<base>.one` and `<base>.other` both exist. */
export type PluralKey = {
  [K in MsgKey]: K extends `${infer Base}.other` ? (`${Base}.one` extends MsgKey ? Base : never) : never;
}[MsgKey];

const pluralRules = new Map<Lang, Intl.PluralRules>();

/**
 * A count string in the right plural form for `n` ("1 task", "2 tasks"). `n` is also passed as the `{n}`
 * param. English has `one` and `other`; Chinese has no plural, so its forms are the same text.
 */
export function tn(lang: Lang, base: PluralKey, n: number, params?: Record<string, string | number>): string {
  let rules = pluralRules.get(lang);
  if (!rules) {
    rules = new Intl.PluralRules(lang);
    pluralRules.set(lang, rules);
  }
  const key: MsgKey = rules.select(n) === 'one' ? `${base}.one` : `${base}.other`;
  return t(lang, key, { n, ...params });
}
