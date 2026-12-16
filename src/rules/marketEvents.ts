/**
 * Market events (§12): the 22 events' ids and the places they act on. What an event's player-facing words say lives
 * in the i18n files under `ev.<id>.*` and `card.<id>`.
 */

/** The 22 events, in the order of §12's tables. */
export const EVENT_IDS = [
  'stuck',
  'drought',
  'conflict',
  'strike',
  'congestion',
  'typhoon',
  'accident',
  'pirates',
  'bankrupt',
  'cyber',
  'peak',
  'ecom',
  'tariff',
  'fuel',
  'rateWar',
  'pandemic',
  'duck',
  'toy',
  'gulls',
  'ghost',
  'monster',
  'cover',
] as const;
export type EventId = (typeof EVENT_IDS)[number];

/** The fun events, about one in ten of a run's events. */
export const FUN_EVENTS: readonly EventId[] = ['duck', 'toy', 'gulls', 'ghost', 'monster', 'cover'];

/** A canal or strait an event can close or slow: its words are `place.<id>`. */
export type GateId = 'suez' | 'panama' | 'redSea' | 'malacca';

/** Pirates' waters: their words are `place.<id>`. */
export type WatersId = 'aden' | 'malacca' | 'guinea' | 'caribbean';
