import { B } from './balance';
import {
  AI_PARENTS,
  CATEGORY_OF,
  COMBO_EFFECTS,
  CUTOVER_EFFECT,
  PRODUCTS,
  UPGRADES,
  type ProductId,
  type UpgradeId,
} from './catalog';
import {
  DEPT_OF,
  DEPTS,
  type DeptKey,
  type Employee,
  type GameState,
  type Office,
  type Shipment,
  type Task,
  type TaskKind,
} from './types';

/**
 * The one shared effects list (§11). Every product, upgrade, policy and temporary state is an effect on one lever;
 * each played day the rules fold what is active into a table, and every rule reads its numbers through the readers
 * below, never by checking what the player owns.
 */

/** What an effect changes (§11's levers). */
export type Lever =
  | 'speed'
  | 'capacity'
  | 'workload'
  | 'minDuration'
  | 'winChance'
  | 'newRequests'
  | 'repeatRequests'
  | 'margin'
  | 'deadline'
  | 'lateFee'
  | 'rent'
  | 'salary'
  | 'candidatesPerRoll'
  | 'rerollCost'
  | 'handlingRate';

/**
 * One effect. `depts` missing means every department; `'covered'` is GoFreight AI's: the departments its acting
 * GoFreight parents cover. `kinds` limits it to those tasks, `ownerOnly` to the owner, `bothEndsOwn` to tasks whose
 * shipment has both ends at the player's offices.
 */
export interface Effect { lever: Lever; op: 'add' | 'mul'; amount: number; depts?: readonly DeptKey[] | 'covered';
  kinds?: readonly TaskKind[]; ownerOnly?: true; bothEndsOwn?: true }

/** Where an active effect comes from. `ramp` never appears in the table; it only scales overhead. */
export type EffectSource =
  | { kind: 'software'; productId: ProductId }
  | { kind: 'combo' }
  | { kind: 'cutover'; productId: ProductId }
  | { kind: 'overhead' }
  | { kind: 'outage' }
  | { kind: 'upgrade'; upgradeId: UpgradeId; level: number }
  | { kind: 'ramp' };

/**
 * An effect acting on the table's day. `officeId` null is company-wide; `depts` is resolved; `untilDay` is the last
 * played day it acts, null while it's owned with no end.
 */
export interface ActiveEffect extends Effect { source: EffectSource; officeId: string | null;
  depts: readonly DeptKey[]; untilDay: number | null }

/** Where a lever is read: an office's department, and optionally one task kind, the owner, or a shipment's ends. */
export interface EffectContext { officeId: string; dept: DeptKey; kind?: TaskKind; isOwner?: boolean;
  bothEndsOwn?: boolean }

/**
 * The effects acting on played day `day`. `mod` nets one lever at one place: adds sum and multipliers multiply,
 * applied as `(base + add) × mul`, then the lever's floor from `B.effects`. The order of the effects never matters.
 */
export interface EffectTable { day: number; effects: readonly ActiveEffect[];
  mod(lever: Lever, ctx: EffectContext): { add: number; mul: number } }

function matches(e: ActiveEffect, ctx: EffectContext): boolean {
  return (
    (e.officeId === null || e.officeId === ctx.officeId) &&
    e.depts.includes(ctx.dept) &&
    (e.kinds === undefined || (ctx.kind !== undefined && e.kinds.includes(ctx.kind))) &&
    (e.ownerOnly === undefined || ctx.isOwner === true) &&
    (e.bothEndsOwn === undefined || ctx.bothEndsOwn === true)
  );
}

function net(effects: readonly ActiveEffect[], lever: Lever, match: (e: ActiveEffect) => boolean) {
  let add = 0;
  let mul = 1;
  for (const e of effects) {
    if (e.lever !== lever || !match(e)) continue;
    if (e.op === 'add') add += e.amount;
    else mul *= e.amount;
  }
  return { add, mul };
}

/** A table over a list of active effects. `foldEffects` builds the real one; tests may build their own. */
export function effectTable(day: number, effects: readonly ActiveEffect[]): EffectTable {
  return { day, effects, mod: (lever, ctx) => net(effects, lever, (e) => matches(e, ctx)) };
}

/** Whether something bought (or switched on) on `startDay` and ended on `endDay` acts on played day `day`. */
function actsOn(startDay: number, endDay: number | null, day: number): boolean {
  return startDay < day && (endDay === null || day <= endDay);
}

/** The earlier of two last days, where null is no end. */
function earlier(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/**
 * Spreadsheet overhead's extra share of work in an office on `day` (0.3 is +30%). Task 5 (growing without an FMS)
 * fills it in with `overheadAdd`; the fold turns it into a workload multiplier of `1 + overheadAdd`.
 */
function overheadAt(_s: GameState, _officeId: string, _day: number): number {
  return 0;
}

/**
 * Collects every effect acting on played day `day`: software, the GoFreight combo, cut-overs, spreadsheet overhead,
 * an outage (`today.outage`) and upgrades. Folding draws no random numbers.
 */
export function foldEffects(s: GameState, day: number, today: { outage?: boolean } = {}): EffectTable {
  const out: ActiveEffect[] = [];
  const acting = s.subscriptions.filter((sub) => actsOn(sub.startDay, sub.endDay, day));
  const actingId = new Map(acting.map((sub) => [sub.productId, sub]));
  const covered = DEPTS.filter((d) => AI_PARENTS.some((p) => actingId.has(p) && PRODUCTS[p].covers.includes(d)));
  const resolve = (depts: Effect['depts']): readonly DeptKey[] =>
    depts === undefined ? DEPTS : depts === 'covered' ? covered : depts;
  const add = (effect: Effect, source: EffectSource, officeId: string | null, untilDay: number | null,
    depts: readonly DeptKey[] = resolve(effect.depts)) => {
    out.push({ ...effect, depts, source, officeId, untilDay });
  };

  for (const sub of acting) {
    const product = PRODUCTS[sub.productId];
    for (const effect of product.effects) add(effect, { kind: 'software', productId: sub.productId }, null, sub.endDay);
    const { switchDays, firstDays } = B.software.cutover;
    const lastCutoverDay = sub.startDay + (sub.replaces ? switchDays : firstDays);
    if (day <= lastCutoverDay) {
      const depts = product.category === 'ai' ? covered : product.covers;
      add(CUTOVER_EFFECT, { kind: 'cutover', productId: sub.productId }, null, earlier(lastCutoverDay, sub.endDay),
        depts);
    }
  }

  const fms = actingId.get('gofreightFms');
  const rms = actingId.get('gofreightRms');
  if (fms && rms) {
    for (const effect of COMBO_EFFECTS) add(effect, { kind: 'combo' }, null, earlier(fms.endDay, rms.endDay));
  }

  if (!acting.some((sub) => CATEGORY_OF[sub.productId] === 'fms')) {
    for (const office of s.offices) {
      const extra = overheadAt(s, office.id, day);
      if (extra !== 0) add({ lever: 'workload', op: 'mul', amount: 1 + extra }, { kind: 'overhead' }, office.id, day);
    }
  }

  if (today.outage) {
    add({ lever: 'speed', op: 'mul', amount: B.software.outage.speedMul, depts: ['ops'] }, { kind: 'outage' }, null,
      day);
  }

  // A track acts at the highest level owned in each place, not the sum of its levels.
  const tracks = new Map<string, { id: UpgradeId; level: number; officeId: string | null; untilDay: number | null }>();
  for (const owned of s.upgrades) {
    const upgrade = UPGRADES[owned.upgradeId];
    const untilDay = upgrade.days === undefined ? owned.endDay : earlier(owned.startDay + upgrade.days, owned.endDay);
    if (!actsOn(owned.startDay, untilDay, day)) continue;
    if (upgrade.shape === 'track') {
      const key = `${owned.upgradeId}|${owned.officeId}`;
      const best = tracks.get(key);
      if (!best || owned.level > best.level) {
        tracks.set(key, { id: owned.upgradeId, level: owned.level, officeId: owned.officeId, untilDay });
      }
      continue;
    }
    addUpgrade(owned.upgradeId, owned.level, owned.officeId, untilDay);
  }
  for (const best of tracks.values()) addUpgrade(best.id, best.level, best.officeId, best.untilDay);

  function addUpgrade(id: UpgradeId, level: number, officeId: string | null, untilDay: number | null): void {
    const upgrade = UPGRADES[id];
    for (const effect of upgrade.effects[level - 1] ?? []) {
      const depts = upgrade.where === 'dept' && upgrade.dept ? [upgrade.dept] : resolve(effect.depts);
      add(effect, { kind: 'upgrade', upgradeId: id, level }, officeId, untilDay, depts);
    }
  }

  return effectTable(day, out);
}

/** What the next played day uses: the UI shows this, so a purchase made today shows at once. */
export function nextDayEffects(s: GameState): EffectTable {
  return foldEffects(s, s.day + 1);
}

/** The effects behind one lever at one place, for the screen's breakdown. */
export function effectsOn(fx: EffectTable, lever: Lever, ctx: EffectContext): ActiveEffect[] {
  return fx.effects.filter((e) => e.lever === lever && matches(e, ctx));
}

const apply = (base: number, m: { add: number; mul: number }) => (base + m.add) * m.mul;

/** A company-wide lever: only effects for the whole company count. */
const companyMod = (fx: EffectTable, lever: Lever) => net(fx.effects, lever, (e) => e.officeId === null);

const staffCtx = (e: Employee): EffectContext => ({ officeId: e.officeId, dept: e.dept, isOwner: e.isOwner });

/** An employee's effective speed: work they get through a day. */
export function speedOf(fx: EffectTable, e: Employee): number {
  return Math.max(0, apply(e.speed, fx.mod('speed', staffCtx(e))));
}

/** How many tasks an employee can keep open. */
export function capacityOf(fx: EffectTable, e: Employee): number {
  return Math.max(B.effects.minCapacity, apply(e.capacity, fx.mod('capacity', staffCtx(e))));
}

function taskCtx(task: Task, shipment?: Shipment): EffectContext {
  const bothEndsOwn = shipment !== undefined && shipment.origin.kind === 'office' &&
    shipment.destination.kind === 'office';
  return { officeId: task.officeId, dept: task.dept, kind: task.kind, bothEndsOwn };
}

/** A task's effective workload, read each day against its stored base. */
export function workloadOf(fx: EffectTable, task: Task, shipment: Shipment | undefined): number {
  return Math.max(0, apply(task.workload, fx.mod('workload', taskCtx(task, shipment))));
}

/** A task's effective minimum duration in days, read each day against its stored base. */
export function minDurationOf(fx: EffectTable, task: Task): number {
  return Math.max(B.effects.minDurationFloor, apply(task.minDuration, fx.mod('minDuration', taskCtx(task))));
}

/** The deadline window in days of a new task of `kind` at `officeId`. */
export function deadlineDaysOf(fx: EffectTable, officeId: string, kind: TaskKind): number {
  const m = fx.mod('deadline', { officeId, dept: DEPT_OF[kind], kind });
  return Math.max(B.effects.minDeadlineDays, Math.round(apply(B.tasks[kind].deadlineDays, m)));
}

/** The fee a late task costs: the invoice late fee for billing tasks, the Ops fee otherwise. */
export function lateFeeOf(fx: EffectTable, task: Task): number {
  const billing = task.kind === 'invoice' || task.kind === 'charges';
  const base = billing ? B.penalties.invoiceLateFee : B.penalties.opsMissFee;
  return Math.max(B.effects.minLateFee, Math.round(apply(base, fx.mod('lateFee', taskCtx(task)))));
}

/**
 * What an office's new prospect rate or repeat chance is multiplied by. Request effects are multipliers only (a
 * catalog test holds every one to `op: 'mul'`), so this is the lever's `mul`.
 */
export function requestMul(fx: EffectTable, officeId: string, lever: 'newRequests' | 'repeatRequests'): number {
  return Math.max(0, fx.mod(lever, { officeId, dept: 'sales' }).mul);
}

/** A new shipment's margin at `officeId` from its jittered `base`, before rounding. */
export function marginOf(fx: EffectTable, officeId: string, base: number): number {
  return apply(base, fx.mod('margin', { officeId, dept: 'sales' }));
}

/** Points added to a salesperson's win chance at `officeId`. Win-chance effects are adds only (a catalog test). */
export function winBonus(fx: EffectTable, officeId: string): number {
  return fx.mod('winChance', { officeId, dept: 'sales' }).add;
}

/** An office's monthly rent. */
export function rentOf(fx: EffectTable, office: Office): number {
  return Math.round(apply(office.rent, net(fx.effects, 'rent', (e) => e.officeId === null || e.officeId === office.id)));
}

/** An employee's monthly salary; the owner's 0 stays 0. */
export function salaryOf(fx: EffectTable, e: Employee): number {
  return Math.round(apply(e.salary, fx.mod('salary', staffCtx(e))));
}

/** How many candidates a hiring roll has. */
export function rollSizeOf(fx: EffectTable): number {
  return Math.round(apply(B.hiring.candidatesPerRoll, companyMod(fx, 'candidatesPerRoll')));
}

/** What a re-roll costs. */
export function rerollCostOf(fx: EffectTable): number {
  return Math.round(apply(B.hiring.rerollCost, companyMod(fx, 'rerollCost')));
}

/** What every agent's daily chance of sending a handling task is multiplied by; like requests, multipliers only. */
export function handlingMul(fx: EffectTable): number {
  return Math.max(0, companyMod(fx, 'handlingRate').mul);
}
