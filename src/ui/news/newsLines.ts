import { listOf } from '../../i18n';
import type { I18n } from '../../i18n/I18nProvider';
import { B } from '../../rules/balance';
import { daysLeft } from '../../rules/eventStep';
import type { EventId, MarketEvent, NewsLine } from '../../rules/marketEvents';
import type { GameState } from '../../rules/types';
import { lateDays } from '../../rules/voyage';
import { PORTS, type PortId } from '../../rules/world';
import { renderMsg } from '../format';

/**
 * What the news ticker and the news list say (§12, What the player sees). The ticker reads the run's news lines; the
 * list reads the live events. A tariff's end is never shown: its lines and row say `news.unknownEnd` once the tariffs
 * take effect, and nothing here reads its `endDay` or `twist`.
 */

/** One line of the ticker: what happened, and when it starts or how long it has left (null for none). */
export interface TickerLine {
  id: string;
  text: string;
  when: string | null;
}

/** One row of the news list: the event and where, then its start day or its effect, then its timing. */
export interface NewsRow {
  id: string;
  title: string;
  detail: string | null;
  when: string | null;
}

const E = B.events;
/** Events that hold one ship: their timing is how late it is. */
const SHIP_EVENTS: readonly EventId[] = ['accident', 'duck', 'ghost', 'pirates'];

/** "+30%" or "−50%" (a true minus sign) for a multiplier. */
function pct(mul: number): string {
  const n = Math.round((mul - 1) * 100);
  return n < 0 ? `−${-n}%` : `+${n}%`;
}

/** How late an event's ship is, or null when the ship is gone or on time. */
function shipLate(s: GameState, ev: MarketEvent): number | null {
  const sh = s.shipments.find((x) => x.id === ev.shipmentIds[0]);
  const late = sh ? lateDays(sh) : 0;
  return late > 0 ? late : null;
}

/**
 * The timing of an event that has started: how late a ship event's ship is; for a tariff, when it takes effect (the
 * ticker reads "in n days" under its headline, the list "takes effect in n days"), then `news.unknownEnd`; and
 * otherwise the days left of what it is doing now, as its card gives them (a pandemic's crash, then its boom).
 */
function runningWhen({ t, tn }: I18n, s: GameState, ev: MarketEvent, ticker: boolean): string {
  const day = s.day;
  if (ev.event === 'tariff') {
    if (day >= ev.turnDay!) return t('news.unknownEnd');
    return tn(ticker ? 'news.inDays' : 'news.takesEffect', ev.turnDay! - day);
  }
  if (SHIP_EVENTS.includes(ev.event)) {
    const late = shipLate(s, ev);
    if (late !== null) return tn('news.lateBy', late);
  }
  if (ev.event === 'pandemic' && day < ev.turnDay!) return tn('news.daysLeft', ev.turnDay! - day);
  return tn('news.daysLeft', daysLeft(ev, day));
}

/** The news lines showing today, newest first. */
function showing(s: GameState): NewsLine[] {
  return (s.events?.news ?? []).filter((line) => line.day <= s.day && s.day <= line.untilDay);
}

/**
 * The ticker's lines, newest first: announcements until the event starts, running events until they end, an end for
 * a few days, and GoFreight's launches. Empty with events off or nothing to say.
 */
export function tickerLines(i18n: I18n, s: GameState): TickerLine[] {
  const events = s.events;
  if (!events) return [];
  return showing(s).map((line, i) => {
    const ev = line.eventId === null ? undefined : events.live.find((e) => e.id === line.eventId);
    let when: string | null = null;
    if (ev) when = s.day < ev.startDay ? i18n.tn('news.inDays', ev.startDay - s.day) : runningWhen(i18n, s, ev, true);
    return { id: `${line.eventId ?? 'launch'}:${line.day}:${i}`, text: renderMsg(i18n, line.msg), when };
  });
}

/** An event's ports as cities, joined the way the language writes a list. */
function cities({ t, lang }: I18n, ev: MarketEvent): string {
  return listOf(lang, ev.portIds.filter((id): id is PortId => id in PORTS).map((id) => t(PORTS[id].cityKey)));
}

/** Where an event acts, in words: its canal or strait, its ports, its ship or its carrier; null for none. */
function whereOf(i18n: I18n, ev: MarketEvent): string | null {
  if (ev.gate) return i18n.t(`place.${ev.gate}`);
  if (ev.portIds.length > 0) return cities(i18n, ev);
  return ev.ship ?? ev.carrier;
}

/** What an event is doing now, in a few words, or null for an event whose effect is its timing alone. */
function detailOf(i18n: I18n, s: GameState, ev: MarketEvent): string | null {
  const { t, lang } = i18n;
  const effects = (pairs: [lever: 'requests' | 'newRequests' | 'margin', mul: number][]) => {
    const text = listOf(lang, pairs.map(([lever, mul]) => t(`news.fx.${lever}`, { pct: pct(mul) })));
    // A detail opens the English line; in Chinese a percentage is spaced from the connector after it ("+30% 和").
    if (lang === 'en') return text.charAt(0).toUpperCase() + text.slice(1);
    return text.replace(/%(?=[㐀-鿿])/g, '% ');
  };
  const [min, max] = E.queueDays;
  switch (ev.event) {
    case 'stuck':
    case 'conflict':
    case 'monster':
      return t('news.fx.closed', { place: t(`place.${ev.gate!}`) });
    case 'drought':
      return t('news.fx.queue', { min, max, place: t(`place.${ev.gate!}`) });
    case 'congestion':
      return t('news.fx.queue', { min, max, place: cities(i18n, ev) });
    case 'strike':
      return renderMsg(i18n, { key: 'news.fx.strike', params: { port: ev.portIds.join(',') } });
    case 'typhoon':
    case 'gulls':
      return t('news.fx.closed', { place: cities(i18n, ev) });
    case 'peak':
      return effects([['requests', E.peak.requests], ['margin', E.peak.margin]]);
    case 'ecom':
      return effects([['requests', E.ecom.requests]]);
    case 'toy':
      return effects([['requests', E.toy.requests]]);
    case 'cover':
      return effects([['newRequests', E.cover.newRequests]]);
    case 'fuel':
      return effects([['margin', E.fuel.margin]]);
    case 'rateWar':
      return effects([['margin', E.rateWar.margin]]);
    case 'tariff':
      return effects([['requests', s.day < ev.turnDay! ? E.tariff.rushRequests : E.tariff.slumpRequests]]);
    case 'pandemic':
      return s.day < ev.turnDay!
        ? effects([['requests', E.pandemic.crashRequests]])
        : effects([['requests', E.pandemic.boomRequests], ['margin', E.pandemic.boomMargin]]);
    default:
      return null;
  }
}

/**
 * The news list: what is coming, soonest first, with its first day and the days until then; and what is happening
 * now, newest first, with what it does and its timing, then the ticker's other lines (endings, GoFreight's launches)
 * with neither.
 */
export function newsGroups(i18n: I18n, s: GameState): { coming: NewsRow[]; now: NewsRow[] } {
  const events = s.events;
  if (!events) return { coming: [], now: [] };
  const title = (ev: MarketEvent) => {
    const where = whereOf(i18n, ev);
    const name = i18n.t(`ev.${ev.event}.name`);
    return where ? `${name} · ${where}` : name;
  };
  const coming = events.live
    .filter((ev) => s.day < ev.startDay)
    .sort((a, b) => a.startDay - b.startDay)
    .map((ev) => ({
      id: ev.id,
      title: title(ev),
      detail: i18n.t('game.day', { day: ev.startDay }),
      when: i18n.tn('news.inDays', ev.startDay - s.day),
    }));
  const now: NewsRow[] = events.live
    .filter((ev) => ev.startDay <= s.day)
    .reverse()
    .map((ev) => ({ id: ev.id, title: title(ev), detail: detailOf(i18n, s, ev), when: runningWhen(i18n, s, ev, false) }));
  // The ticker's lines with no live event behind them: endings and GoFreight's launches.
  const liveIds = new Set(events.live.map((ev) => ev.id));
  const lines = showing(s);
  const others = tickerLines(i18n, s)
    .filter((_, i) => lines[i].eventId === null || !liveIds.has(lines[i].eventId!))
    .map((l) => ({ id: l.id, title: l.text, detail: null, when: null }));
  return { coming, now: [...now, ...others] };
}
