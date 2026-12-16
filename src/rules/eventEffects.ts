import { B } from './balance';
import type { Effect } from './effects';
import type { EventId, MarketEvent } from './marketEvents';
import type { GameState } from './types';

/**
 * What the demand, price and cyberattack events do to the levers (§12): effects in the shared list (§11), for the
 * whole company. "Requests" is new customers' requests, repeat requests and agents' handling work together; the
 * magazine cover moves only the first. "Margin" is read when a quote is decided. A cyberattack stalls every booking.
 */

const E = B.events;

/** "Requests": the three sources of work, each by `mul`. */
const requests = (mul: number): Effect[] => [
  { lever: 'newRequests', op: 'mul', amount: mul },
  { lever: 'repeatRequests', op: 'mul', amount: mul },
  { lever: 'handlingRate', op: 'mul', amount: mul },
];
const margin = (mul: number): Effect => ({ lever: 'margin', op: 'mul', amount: mul });

/** An event's effects acting on `day`, which falls between its start and its end, and the last day they act. */
function effectsOf(ev: MarketEvent, day: number): { effects: Effect[]; untilDay: number | null } | null {
  const lasting = (effects: Effect[]) => ({ effects, untilDay: ev.endDay });
  switch (ev.event) {
    case 'peak':
      return lasting([...requests(E.peak.requests), margin(E.peak.margin)]);
    case 'ecom':
      return lasting(requests(E.ecom.requests));
    case 'toy':
      return lasting(requests(E.toy.requests));
    case 'cover':
      return lasting([{ lever: 'newRequests', op: 'mul', amount: E.cover.newRequests }]);
    case 'fuel':
      return lasting([margin(E.fuel.margin)]);
    case 'rateWar':
      return lasting([margin(E.rateWar.margin)]);
    case 'cyber':
      return lasting([{ lever: 'progress', op: 'mul', amount: 0, kinds: ['booking'] }]);
    case 'tariff':
      // Its end is never given away: a tariff may be paused or extended without warning.
      return {
        effects: requests(day < ev.turnDay! ? E.tariff.rushRequests : E.tariff.slumpRequests),
        untilDay: null,
      };
    case 'pandemic':
      return day < ev.turnDay!
        ? { effects: requests(E.pandemic.crashRequests), untilDay: ev.turnDay! - 1 }
        : lasting([...requests(E.pandemic.boomRequests), margin(E.pandemic.boomMargin)]);
    default:
      return null;
  }
}

/**
 * The effects of every live event acting on played day `day` (`startDay ≤ day ≤ endDay`), each with its event and
 * the last day it acts; `untilDay` is null for a tariff. Nothing with events off.
 */
export function eventEffects(s: GameState, day: number): { effect: Effect; event: EventId; untilDay: number | null }[] {
  const out: { effect: Effect; event: EventId; untilDay: number | null }[] = [];
  for (const ev of s.events?.live ?? []) {
    if (day < ev.startDay || day > ev.endDay) continue;
    const acting = effectsOf(ev, day);
    if (!acting) continue;
    for (const effect of acting.effects) out.push({ effect, event: ev.event, untilDay: acting.untilDay });
  }
  return out;
}
