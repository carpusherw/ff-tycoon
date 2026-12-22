import type { I18n } from '../i18n/I18nProvider';
import { listOf, type MsgKey } from '../i18n';
import { B } from '../rules/balance';
import { UPGRADES, type UpgradeId } from '../rules/catalog';
import { EVENT_IDS, type EventId, type GateId, type WatersId } from '../rules/marketEvents';
import { NAME_LANG, PERSON_NAMES } from '../rules/personNames';
import { PORTS, REGIONS, type PortId } from '../rules/world';
import type { DeptKey, GameState, Msg, TaskKind } from '../rules/types';

export const DEPT_KEYS: Record<DeptKey, MsgKey> = {
  sales: 'dept.sales',
  ops: 'dept.ops',
  accounting: 'dept.accounting',
};

/** The year a day falls in: day 360 is the last day of year 1, and day 0 (before the first step) is year 1 too. */
export function yearOfDay(day: number): number {
  return Math.max(1, Math.floor((day - 1) / B.daysPerYear) + 1);
}

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** The first two written characters of a text, each whole: a letter with its accents or vowel marks is one. */
function firstTwo(text: string): string[] {
  if (!graphemes) return text.match(/\P{M}\p{M}*/gu)?.slice(0, 2) ?? [];
  const out: string[] = [];
  for (const { segment } of graphemes.segment(text)) {
    out.push(segment);
    if (out.length === 2) break;
  }
  return out;
}

/** Thai vowels written before the consonant they are said after (เ แ โ ใ ไ). */
const THAI_LEADING_VOWEL = /^[\u0e40-\u0e44]$/;

/**
 * The letter a person's avatar shows: the first whole written character of their name, never half of one (an accented
 * letter, a Thai consonant with its vowel mark). A Thai vowel written before its consonant is skipped, as Thai initials
 * take the consonant.
 */
export function firstLetter(name: string): string {
  const [first = '', second] = firstTwo(name);
  return THAI_LEADING_VOWEL.test(first) && second ? second : first;
}

const NAME_SETS = new Map<string, ReadonlySet<string>>();

/**
 * The language tag of a person's name (`NAME_LANG` of their office's country), for an element that holds the name on
 * its own. Undefined when the name isn't on that country's list, as in a save from before the lists, so an English
 * name in Tokyo isn't marked Japanese; and for an office that isn't there.
 */
export function nameLangOf(s: GameState, officeId: string, name: string): string | undefined {
  const office = s.offices.find((o) => o.id === officeId);
  if (!office) return undefined;
  const country = REGIONS[office.regionId].country;
  let names = NAME_SETS.get(country);
  if (!names) {
    names = new Set(PERSON_NAMES[country]);
    NAME_SETS.set(country, names);
  }
  return names.has(name) ? NAME_LANG[country] : undefined;
}

/** "+$1,100" or "−$500" (a true minus sign), for cash-flow figures. */
export function signedMoney(money: I18n['money'], n: number): string {
  return n < 0 ? `−${money(-n)}` : `+${money(n)}`;
}

/** Exactly one decimal: 1.5 → "1.5", 3 → "3.0", so a live figure keeps its number of characters. */
export function fixedOne(lang: I18n['lang'], n: number): string {
  return new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n);
}

/** At most one decimal: 1.5 → "1.5", 3 → "3". */
export function oneDecimal(lang: I18n['lang'], n: number): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n);
}

const MONEY_PARAMS = new Set(['amount', 'fee', 'rent', 'total']);

const PORT_PARAMS = new Set(['city', 'from', 'to']);

/** Params that name one or more ports, joined by commas (a typhoon may close two): their cities as a list. */
const PORT_LIST_PARAMS = new Set(['port', 'ports']);

/** Params that name a canal, strait or pirates' waters: `place.<id>`. */
const PLACE_PARAMS = new Set(['place', 'canal', 'waters']);
const PLACES: Record<GateId | WatersId, true> = {
  suez: true, panama: true, redSea: true, malacca: true, aden: true, guinea: true, caribbean: true,
};

/** The levers a card's `effects` param lists, each a `news.fx.<lever>` phrase. */
const FX_KEYS: Record<string, MsgKey> = {
  requests: 'news.fx.requests',
  newRequests: 'news.fx.newRequests',
  margin: 'news.fx.margin',
};

const TASK_NAMES: Record<TaskKind, MsgKey> = {
  quote: 'taskName.quote',
  booking: 'taskName.booking',
  arrival: 'taskName.arrival',
  invoice: 'taskName.invoice',
  charges: 'taskName.charges',
  incident: 'taskName.incident',
};

/** An upgrade's name and effect keys; the types check every upgrade has both. */
export const upgradeNameKey = (id: UpgradeId) => `upgrade.${id}.name` as const satisfies MsgKey;
export const upgradeEffectKey = (id: UpgradeId) => `upgrade.${id}.effect` as const satisfies MsgKey;

/** A card's `effects` param, `lever:pct` pairs joined by commas, as a list of `news.fx.*` phrases. */
function effectsText({ lang, t }: I18n, value: string): string {
  const phrases = value.split(',').map((pair) => {
    const [lever, pct] = pair.split(':');
    return t(FX_KEYS[lever], { pct });
  });
  const text = listOf(lang, phrases);
  // It opens the English sentence ("Margin −20% in every office."). In Chinese a percentage is spaced from the
  // connector after it, as a number is ("+30% 和").
  if (lang === 'en') return text.charAt(0).toUpperCase() + text.slice(1);
  return text.replace(/%(?=[\u3400-\u9fff])/g, '% ');
}

/**
 * Renders a log message in the current language: money-like params as money, port-id params as their cities (a
 * `port` or `ports` param may hold several, joined by commas), a task-kind `task` param as the task's name, an
 * upgrade-id `upgrade` param as the upgrade's name, a gate or waters id (`place`, `canal`, `waters`) as the place's
 * name, an event id `event` as the event's name, a card's `effects` as a list of effect phrases, and an event's
 * `where` as the news list names it.
 */
export function renderMsg(i18n: I18n, msg: Msg): string {
  const { t, money } = i18n;
  if (!msg.params) return t(msg.key);
  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(msg.params)) {
    if (MONEY_PARAMS.has(name) && typeof value === 'number') params[name] = money(value);
    else if (PORT_PARAMS.has(name) && value in PORTS) params[name] = t(PORTS[value as PortId].cityKey);
    else if (name === 'task' && Object.hasOwn(TASK_NAMES, value)) params[name] = t(TASK_NAMES[value as TaskKind]);
    else if (name === 'upgrade' && Object.hasOwn(UPGRADES, value)) params[name] = t(upgradeNameKey(value as UpgradeId));
    else if (PORT_LIST_PARAMS.has(name) && typeof value === 'string') params[name] = portList(i18n, value);
    else if (PLACE_PARAMS.has(name) && Object.hasOwn(PLACES, value)) params[name] = t(`place.${value as GateId | WatersId}`);
    else if (name === 'event' && EVENT_IDS.includes(value as EventId)) params[name] = t(`ev.${value as EventId}.name`);
    else if (name === 'effects' && typeof value === 'string') params[name] = effectsText(i18n, value);
    else if (name === 'where' && typeof value === 'string') params[name] = whereText(i18n, value);
    else params[name] = value;
  }
  return t(msg.key, params);
}

/**
 * Where an event acts, as `whereOf` gives it, in words: a gate's name, port ids as their cities, or a ship's or
 * carrier's name as it is.
 */
export function whereText(i18n: I18n, value: string): string {
  if (Object.hasOwn(PLACES, value)) return i18n.t(`place.${value as GateId | WatersId}`);
  return portList(i18n, value);
}

/** Port ids joined by commas as their cities, joined the way the language writes a list. */
function portList({ lang, t }: I18n, value: string): string {
  const ids = value.split(',');
  if (!ids.every((id) => id in PORTS)) return value;
  return listOf(lang, ids.map((id) => t(PORTS[id as PortId].cityKey)));
}
