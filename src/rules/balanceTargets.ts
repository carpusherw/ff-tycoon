/**
 * The balance targets (design §14, Balance): what the game's numbers should come to in a typical game on Normal with
 * events on, as the balance check (`npm run balance`) measures them. A milestone that changes a rule or a tuning
 * number runs the check and puts its table in the pull request.
 */

/**
 * One target. `player` is the simulated player it is measured on (null for a figure read from the balance numbers
 * alone); `years` the years it holds in, each on its own (null for one figure over whole games). The value passes
 * within `min` … `max`; a null bound leaves that side unlimited.
 * A `must` that misses fails the check, an `aim` is tuned towards and a miss is recorded, a `report` is printed only.
 */
export interface Target {
  id: string;
  player: 'steady' | 'spreadsheets' | 'fast' | null;
  years: readonly [number, number] | null;
  min: number | null;
  max: number | null;
  kind: 'must' | 'aim' | 'report';
  /**
   * The bounds themselves miss: the value must be under `max` and above `min`, not at most and at least. Without it a
   * value equal to a bound passes.
   */
  strict?: boolean;
}

/**
 * The share of early bankruptcies the game had before balance round 1 (0.10, at 100 seeds). The round first brought
 * it down to 0.06; the owner then lowered the margin 10% to bring it back, so the first three years were as risky as
 * before the round.
 */
export const BALANCE_TODAY = { earlyBankrupt: 0.1 };

/** How far under that the share of early bankruptcies may go. */
const EARLY_ROOM = 0.02;
/**
 * The most it may come to with staff growth and raises (M5): the owner took a few points more risk in the first three
 * years, 5 points over the 0.114 the check read then.
 */
const EARLY_MAX = 0.17;

export const TARGETS: readonly Target[] = [
  /** Shipments per operator a month, for a player that never buys software. */
  { id: 'opsPlain', player: 'spreadsheets', years: [1, 10], min: 20, max: 50, kind: 'must' },
  /** The same for the steady player, in its months with GoFreight FMS and AI both acting. */
  { id: 'opsGoFreight', player: 'steady', years: [7, 10], min: 100, max: null, kind: 'must' },
  /** Cash in months of fixed costs. */
  { id: 'cashEarly', player: 'steady', years: [1, 4], min: 3, max: 9, kind: 'must' },
  /** Reported only since M5: the owner accepted that the late cash lines needn't be met. */
  { id: 'cashMiddle', player: 'steady', years: [5, 8], min: 6, max: 15, kind: 'report' },
  { id: 'cashEnd', player: 'steady', years: [10, 10], min: null, max: 24, kind: 'report' },
  /** The share of games bankrupt by day 1080: 8% to 17% (M5). */
  { id: 'earlyBankrupt', player: 'steady', years: null, min: BALANCE_TODAY.earlyBankrupt - EARLY_ROOM,
    max: EARLY_MAX, kind: 'must' },
  /** The share of games bankrupt after day 1080: under 12% with yearly raises (M5; it was 5%). */
  { id: 'lateBankrupt', player: 'steady', years: null, min: null, max: 0.12, kind: 'must', strict: true },
  /** The player that never buys software: under 30% with yearly raises (M5; it was 1 in 10). */
  { id: 'plainFinishes', player: 'spreadsheets', years: null, min: null, max: 0.3, kind: 'must', strict: true },
  /** The steady player's median company value on the last day, less the spreadsheets player's. */
  { id: 'valueLead', player: 'steady', years: null, min: 0, max: null, kind: 'must', strict: true },
  /** The software bill ÷ revenue, in the years all three GoFreight products acted every day. */
  { id: 'suiteBill', player: 'steady', years: null, min: null, max: 0.2, kind: 'aim' },
  /** The lowest handling fee less GoFreight FMS's and AI's prices: an agent's shipment still earns money. */
  { id: 'agentShipment', player: null, years: null, min: 0, max: null, kind: 'must', strict: true },
  /** The share of the fast player's games bankrupt after day 1080: about 1 in 4, caught by a slump (±0.05). */
  { id: 'fastLate', player: 'fast', years: null, min: 0.2, max: 0.3, kind: 'report' },
];
