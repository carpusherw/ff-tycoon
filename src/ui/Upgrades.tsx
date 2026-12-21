import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useT } from '../i18n/I18nProvider';
import type { MsgKey } from '../i18n';
import { B } from '../rules/balance';
import { UPGRADE_IDS, UPGRADES, type UpgradeId } from '../rules/catalog';
import type { DeptKey, GameState, Result } from '../rules/types';
import { canBuyUpgrade, nextLevel, upgradeCost, upgradeParams } from '../rules/upgrades';
import { DEPT_KEYS, upgradeEffectKey, upgradeNameKey } from './format';
import { guideAttr } from './guide/GuideBubble';
import { NewDot } from './guide/NewDot';
import { OfficeArrow } from './OfficeSwitcher';
import { Tooltip } from './Tooltip';
import { useBackdropDismiss } from './useBackdropDismiss';
import { useOpenPopover } from './openPopovers';
import { useHoldHotkeys } from './useHotkeys';
import { useModalKeys } from './useModalKeys';
import { visibleBox, type Box } from './visibleBox';

/** Buys the next level of an item for an office (null for the company or the hiring dialog). */
export type BuyUpgrade = (id: UpgradeId, officeId: string | null) => Result;
/** Switches a policy on or off. */
export type SetPolicy = (id: UpgradeId, on: boolean) => Result;

/** The key that opens the company upgrades and policies. */
export const UPGRADES_HOTKEY = 'U';
/** The keys that open the office upgrades of the office on screen: Shift and the company upgrades' key. */
export const OFFICE_UPGRADES_HOTKEY = ['Shift', UPGRADES_HOTKEY] as const;

const where = (id: UpgradeId) => UPGRADES[id].where;
/** The items bought in an office, in catalog order. */
export const OFFICE_UPGRADES = UPGRADE_IDS.filter((id) => where(id) === 'office');
/** Company-wide items (not policies), in catalog order. */
export const COMPANY_ITEMS = UPGRADE_IDS.filter((id) => where(id) === 'company' && UPGRADES[id].shape !== 'policy');
export const POLICIES = UPGRADE_IDS.filter((id) => UPGRADES[id].shape === 'policy');
/** The items bought in the hiring dialog. */
export const HIRING_UPGRADES = UPGRADE_IDS.filter((id) => where(id) === 'hiring');
/** A department header's items. */
export const deptUpgrades = (dept: DeptKey) =>
  UPGRADE_IDS.filter((id) => where(id) === 'dept' && UPGRADES[id].dept === dept);

/** Track levels are shown as Roman numerals (第 I / II / III 級). */
export const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const MONEY_PARAMS = new Set(['from', 'to']);

/** An upgrade's effect (or a policy's cost) text at a level, its numbers from balance and money formatted. */
function useUpgradeText() {
  const { t, money } = useT();
  return (key: MsgKey, id: UpgradeId, level: number) => {
    const params: Record<string, string | number> = {};
    for (const [name, value] of Object.entries(upgradeParams(id, level))) {
      params[name] = MONEY_PARAMS.has(name) ? money(value) : value;
    }
    return t(key, params);
  };
}

export interface UpgradeListProps {
  state: GameState;
  ids: readonly UpgradeId[];
  /** The office the items are bought for; null for company and hiring items. */
  officeId: string | null;
  onBuy: BuyUpgrade;
  onPolicy?: SetPolicy;
}

/** One row per upgrade: its name and shape, the effect in plain words, the price and a Buy (or a switch). */
export function UpgradeList({ ids, ...props }: UpgradeListProps) {
  return (
    <ul className="up-list">
      {ids.map((id) => (
        <UpgradeRow key={id} id={id} {...props} />
      ))}
    </ul>
  );
}

function UpgradeRow({ id, state, officeId, onBuy, onPolicy }: Omit<UpgradeListProps, 'ids'> & { id: UpgradeId }) {
  const { t, tn, money } = useT();
  const text = useUpgradeText();
  const upgrade = UPGRADES[id];
  const name = t(upgradeNameKey(id));
  const [error, setError] = useState<MsgKey | null>(null);
  const doneRef = useRef<HTMLSpanElement>(null);
  const [justBought, setJustBought] = useState(false);
  const next = nextLevel(state, id, officeId);

  // The Buy just pressed turns into its "Bought ✓", so focus follows there instead of falling to the page.
  useEffect(() => {
    if (justBought && next === null) doneRef.current?.focus();
    setJustBought(false);
  }, [justBought, next]);

  const run = (r: Result) => setError(r.ok ? null : r.reason);

  if (upgrade.shape === 'policy') {
    const on = next === null;
    return (
      <li className="up-item">
        <div className="up-main">
          <p className="up-name">
            <span className="up-title">{name}</span>
            <span className="up-shape">{t('upgrades.policy')}</span>
          </p>
          <p className="up-effect">{text(upgradeEffectKey(id), id, 1)}</p>
          <p className="up-note">
            {t('upgrades.policyCost', { cost: text(`upgrade.${id}.cost` as MsgKey, id, 1) })}
          </p>
          {error && <p className="error up-error" role="alert">{t(error)}</p>}
        </div>
        <div className="up-side">
          <button
            type="button"
            className="switch"
            role="switch"
            aria-checked={on}
            aria-label={name}
            onClick={() => run(onPolicy ? onPolicy(id, !on) : { ok: true })}
          >
            <span className="switch-track" aria-hidden="true" />
            {on ? t('upgrades.on') : t('upgrades.off')}
          </button>
        </div>
      </li>
    );
  }

  const owned = state.upgrades.filter((u) => u.upgradeId === id && u.officeId === officeId);
  // The level on show: the next one, or the top one once everything is owned.
  const shown = next ?? (upgrade.shape === 'track' ? upgrade.levels : 1);
  const { price, monthly } = upgradeCost(id, shown);
  const unlock = upgrade.unlockOffices;
  const locked = unlock !== undefined && state.offices.length < unlock;
  const check = next === null ? null : canBuyUpgrade(state, id, officeId);
  const short = check !== null && !check.ok && check.reason === 'error.cannotAfford';

  let shape = '';
  let done: MsgKey = 'upgrades.bought';
  // A note that only shows in some states (the months left) keeps its line in the others as an invisible stand-in
  // with the text buying would bring, so buying never changes the row's height.
  const notes: { text: string; shown: boolean }[] = [];
  if (upgrade.shape === 'track') {
    done = 'upgrades.maxed';
  } else if (upgrade.shape === 'timed') {
    const days = upgrade.days!;
    shape = tn('upgrades.timed', Math.round(days / B.daysPerMonth));
    done = 'upgrades.running';
    const running = owned.find((u) => state.day < u.startDay + days);
    const end = (running?.startDay ?? state.day) + days;
    notes.push({ text: tn('upgrades.left', Math.ceil((end - state.day) / B.daysPerMonth), { day: end }), shown: !!running });
  } else {
    shape = price > 0 ? t('upgrades.oneTime') : t('upgrades.monthly');
  }
  if (locked) notes.push({ text: t('upgrades.locked', { n: unlock }), shown: true });

  const cost =
    price > 0 && monthly > 0 ? t('upgrades.priceMonthly', { price: money(price), monthly: money(monthly) })
    : price > 0 ? money(price)
    : monthly > 0 ? t('upgrades.monthlyOnly', { monthly: money(monthly) })
    : '';

  const track = upgrade.shape === 'track';
  // A whole track has no price left to pay; its last price stays as an invisible stand-in, keeping the row's width.
  const costShown = !(track && next === null);

  return (
    <li className={['up-item', locked && 'is-locked', track && 'is-track'].filter(Boolean).join(' ')}>
      <div className="up-main">
        <p className="up-name">
          <span className="up-title">{name}</span>
          {track ? <TrackPips levels={upgrade.levels} owned={(next ?? upgrade.levels + 1) - 1} />
            : <span className="up-shape">{shape}</span>}
        </p>
        {track ? (
          <TrackLevels id={id} levels={upgrade.levels} next={next} />
        ) : (
          <p className="up-effect">{text(upgradeEffectKey(id), id, shown)}</p>
        )}
        {notes.map((note) =>
          note.shown ? (
            <p key={note.text} className="up-note">
              {note.text}
            </p>
          ) : (
            <p key={note.text} className="up-note is-placeholder" aria-hidden="true">
              {note.text}
            </p>
          ),
        )}
        {error && <p className="error up-error" role="alert">{t(error)}</p>}
      </div>
      <div className="up-side">
        {costShown ? (
          <span className="up-cost num">{cost}</span>
        ) : (
          <span className="up-cost num is-placeholder" aria-hidden="true">{cost}</span>
        )}
        {next === null ? (
          // A same-size stand-in for the Buy button, so buying never moves or resizes anything.
          <span ref={doneRef} className="btn btn-small is-bought" aria-disabled="true" tabIndex={-1}>
            {t(done)}
          </span>
        ) : (
          <Tooltip text={short ? t('upgrades.cantAfford', { cash: money(state.cash) }) : null}>
            <button
              type="button"
              className="btn btn-small"
              disabled={locked || short}
              onClick={() => {
                const r = onBuy(id, officeId);
                run(r);
                if (r.ok) setJustBought(true);
              }}
            >
              {t('upgrades.buy')}
            </button>
          </Tooltip>
        )}
      </div>
    </li>
  );
}

/** A track's row of levels, "I ● II ○ III ○": the levels owned drawn filled. */
function TrackPips({ levels, owned }: { levels: number; owned: number }) {
  const { t } = useT();
  return (
    <span className="up-pips" role="img" aria-label={t('upgrades.levelsOwned', { owned, levels })}>
      {ROMAN.slice(0, levels).map((roman, i) => (
        <span key={roman} className={i < owned ? 'up-pip is-owned' : 'up-pip'}>
          {roman}
          <span className="up-pip-dot" />
        </span>
      ))}
    </span>
  );
}

/**
 * A track's levels, one line each: owned (the highest one acting "now"), the next one (its price and Buy sit beside
 * the row), and later ones locked "after level N". Each line keeps every tag it can show stacked in one cell, the
 * others invisible, so buying changes no line's width or wrapping and so never the row's height.
 */
function TrackLevels({ id, levels, next }: { id: UpgradeId; levels: number; next: number | null }) {
  const { t } = useT();
  const text = useUpgradeText();
  const owned = (next ?? levels + 1) - 1;
  return (
    <ol className="up-levels">
      {Array.from({ length: levels }, (_, i) => {
        const level = i + 1;
        const state = level <= owned ? 'is-owned' : level === next ? 'is-next' : 'is-locked';
        const tags = [{ text: t('upgrades.levelNow'), shown: level === owned }];
        if (level > 1) {
          tags.push({ text: t('upgrades.afterLevel', { level: ROMAN[level - 2] }), shown: state === 'is-locked' });
        }
        return (
          <li key={level} className={`up-level ${state}`} data-level={level}>
            <span className="up-level-num">{ROMAN[i]}</span>
            <span className="up-level-effect">{text(upgradeEffectKey(id), id, level)}</span>
            <span className="up-level-tag">
              {tags.map((tag) =>
                tag.shown ? (
                  <span key={tag.text}>{tag.text}</span>
                ) : (
                  <span key={tag.text} className="is-placeholder" aria-hidden="true">
                    {tag.text}
                  </span>
                ),
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export interface UpgradesDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Called after the dialog closes when the element focused before it is gone. */
  onClosed?: () => void;
  /** Whether the screen holds the clock while it is open ("Pause for big moments" on); the ribbon says which. */
  held: boolean;
  /**
   * The office upgrades with two or more offices: shows the previous / next office in place, from the arrows by the
   * title or with [ and ], as the office row does.
   */
  onStepOffice?: (step: 1 | -1) => void;
  children: ReactNode;
}

/**
 * A modal list of upgrades with the M1 dialog's ribbon (the company's, or an office's). It says whether the screen
 * holds the clock while it is open. Renders nothing while closed.
 */
export function UpgradesDialog({ open, title, onClose, onClosed, held, onStepOffice, children }: UpgradesDialogProps) {
  const { t } = useT();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const before = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      const active = document.activeElement;
      before.current = active instanceof HTMLElement && active !== document.body ? active : null;
      dialogRef.current?.focus();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      const back = before.current;
      before.current = null;
      // A dialog that opened as this one closed (the deferred year report) has already taken focus; leave it there.
      if (document.activeElement?.closest('[role="dialog"]')) return;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else onClosed?.();
    }
  }, [open, onClosed]);

  // [ and ] step like the arrows, and focus goes to that key's arrow, as a click on it leaves it there.
  const stepBy = (step: 1 | -1) => () => {
    if (!onStepOffice) return;
    onStepOffice(step);
    dialogRef.current?.querySelector<HTMLElement>(`[data-step="${step < 0 ? 'prev' : 'next'}"]`)?.focus();
  };
  useModalKeys(open, dialogRef, onClose, onStepOffice ? { '[': stepBy(-1), ']': stepBy(1) } : {});
  const backdrop = useBackdropDismiss(onClose);

  if (!open) return null;
  const heading = <h2 id={titleId}>{title}</h2>;
  return (
    <div className="dialog-backdrop" {...backdrop}>
      <div ref={dialogRef} className="card up-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="ribbon">
          <div className="ribbon-text">
            {onStepOffice ? (
              <div className="up-title-row">
                <OfficeArrow step={-1} onStep={onStepOffice} />
                {heading}
                <OfficeArrow step={1} onStep={onStepOffice} />
              </div>
            ) : (
              heading
            )}
            <p>{t(held ? 'dialog.clockHeld' : 'dialog.clockRuns')}</p>
          </div>
          <Tooltip text={t('upgrades.close')} keys={['Esc']}>
            <button type="button" className="close" aria-label={t('upgrades.close')} aria-keyshortcuts="Escape" onClick={onClose}>
              <span aria-hidden="true">✕</span>
            </button>
          </Tooltip>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The company-wide items, then the policies, as the Upgrades dialog lists them. */
export function CompanyUpgrades({ state, onBuy, onPolicy }: { state: GameState; onBuy: BuyUpgrade; onPolicy: SetPolicy }) {
  const { t } = useT();
  return (
    <>
      <h3 className="up-group">{t('upgrades.items')}</h3>
      <UpgradeList state={state} ids={COMPANY_ITEMS} officeId={null} onBuy={onBuy} />
      <h3 className="up-group">{t('upgrades.policies')}</h3>
      <UpgradeList state={state} ids={POLICIES} officeId={null} onBuy={onBuy} onPolicy={onPolicy} />
    </>
  );
}

/** The top bar's Upgrades button: company items and policies, key U. `fresh`: it has just appeared (the new dot). */
export function UpgradesButton({ onClick, fresh = false }: { onClick: () => void; fresh?: boolean }) {
  const { t } = useT();
  return (
    <Tooltip text={t('upgrades.buttonTip')} keys={[UPGRADES_HOTKEY]} className="top-btn">
      <button
        type="button"
        className={fresh ? 'btn btn-soft btn-small has-dot' : 'btn btn-soft btn-small'}
        aria-keyshortcuts={UPGRADES_HOTKEY}
        onClick={onClick}
        {...guideAttr('companyUpgrades')}
      >
        {t('upgrades.button')}
        {fresh && <NewDot />}
      </button>
    </Tooltip>
  );
}

export interface DeptUpgradesProps {
  state: GameState;
  officeId: string;
  dept: DeptKey;
  onBuy: BuyUpgrade;
  /**
   * On the phone: the button asks the screen to open this department's bottom sheet (`DeptUpgradesSheet`), which
   * the screen shows as a modal outside the board. Without it the button opens a popover under itself.
   */
  onOpenSheet?: (dept: DeptKey) => void;
  /** The button has just appeared: it carries the new dot. */
  fresh?: boolean;
  /** Called when its popover or sheet opens. */
  onSeen?: () => void;
  /** The one button the department upgrades note points at (`data-guide="deptUpgrades"`). */
  guided?: boolean;
}

/** Where a department's popover sits against its button, and the most it may be tall (it scrolls past that). */
export interface PopoverPlace {
  start: boolean;
  up: boolean;
  maxHeight?: number;
}
const UNDER: PopoverPlace = { start: false, up: false };
/** The room a popover keeps from the top and bottom edges of where it can show. */
export const POPOVER_EDGE = 8;
/** The space between the popover and its button (`.ups-pop`'s `calc(100% + 6px)`). */
export const POPOVER_GAP = 6;

/**
 * Where a department's popover goes, from the box it hangs from (its button), its own full size and `room`, the
 * part of the window where it can show (`visibleBox`): under the button's right end. In the leftmost column that
 * would start past the screen's left edge, so there it opens under the button's left end. That edge is the
 * screen's, not the window's: on a window wider than the screen, the screen sits in the middle and clips there.
 * The screen has a fixed height and clips at its bottom, so a list taller than the room under the button opens
 * above it where there is more room there; one that fits on neither side takes the roomier one and scrolls.
 */
export function popoverPlace(
  anchor: Pick<DOMRect, 'top' | 'bottom' | 'right'>,
  size: { width: number; height: number },
  room: Box,
  /** Keeps the side it already took: a popover whose content grows stays put and scrolls, instead of jumping. */
  keepUp?: boolean,
): PopoverPlace {
  const below = room.bottom - POPOVER_EDGE - (anchor.bottom + POPOVER_GAP);
  const above = anchor.top - POPOVER_GAP - POPOVER_EDGE - room.top;
  const up = keepUp ?? (size.height > below && above > below);
  const most = Math.floor(up ? above : below);
  return { start: anchor.right - size.width < room.left, up, maxHeight: size.height > most ? most : undefined };
}

const samePlace = (a: PopoverPlace, b: PopoverPlace) =>
  a.start === b.start && a.up === b.up && a.maxHeight === b.maxHeight;

/** The button a department's Upgrades sheet gives focus back to. */
export const deptUpgradesButton = (dept: DeptKey) => `[data-dept-ups="${dept}"]`;

const deptStyle = (dept: DeptKey) =>
  ({ '--dept': `var(--${dept})`, '--dept-soft': `var(--${dept}-soft)` }) as CSSProperties;

/**
 * A department header's Upgrades button: a popover with its items on the laptop, or (with `onOpenSheet`) the
 * phone's bottom sheet. Renders nothing for a department with no header items.
 */
export function DeptUpgrades({ state, officeId, dept, onBuy, onOpenSheet, fresh = false, onSeen, guided = false }: DeptUpgradesProps) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const dotId = useId();
  const wrapRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const ids = deptUpgrades(dept);
  const title = t('upgrades.deptTitle', { dept: t(DEPT_KEYS[dept]) });
  const popover = open && !onOpenSheet;
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  // The popover isn't modal; it holds the game's keys while it's open, as the "+N" staff list does.
  useHoldHotkeys(popover);
  useOpenPopover(popover, close);
  // Measured before it's drawn, so it never shows misplaced or cut off (see `popoverPlace`), and again while it's
  // open whenever the window is resized, something scrolls the button, or the button or the list changes size (the
  // web font arriving, say). Its full height counts the rows a capped list scrolls past, so a measure that changes
  // nothing sets nothing, and placing it never sets off another measure.
  const [place, setPlace] = useState<PopoverPlace>(UNDER);
  useLayoutEffect(() => {
    const pop = popRef.current;
    const anchor = wrapRef.current;
    const button = buttonRef.current;
    if (!popover || !pop || !anchor || !button) return;
    const measure = () => {
      const box = pop.getBoundingClientRect();
      const size = { width: box.width, height: pop.scrollHeight + box.height - pop.clientHeight };
      const next = popoverPlace(anchor.getBoundingClientRect(), size, visibleBox(pop));
      setPlace((prev) => (samePlace(prev, next) ? prev : next));
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    for (const el of [button, pop, ...pop.children]) ro?.observe(el);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      ro?.disconnect();
      setPlace(UNDER);
    };
  }, [popover]);

  useEffect(() => {
    if (popover) popRef.current?.focus({ preventScroll: true });
  }, [popover]);
  // A click anywhere else closes the popover.
  useEffect(() => {
    if (!popover) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [popover]);

  if (ids.length === 0) return null;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    close();
  };

  return (
    <span ref={wrapRef} className="dept-ups">
      <Tooltip text={title}>
        <button
          ref={buttonRef}
          type="button"
          className={fresh ? 'btn btn-soft btn-small has-dot' : 'btn btn-soft btn-small'}
          data-dept-ups={dept}
          aria-label={title}
          aria-describedby={fresh ? dotId : undefined}
          aria-expanded={onOpenSheet ? undefined : popover}
          aria-haspopup="dialog"
          onClick={() => {
            if (onOpenSheet || !open) onSeen?.();
            if (onOpenSheet) onOpenSheet(dept);
            else setOpen((v) => !v);
          }}
          {...(guided ? guideAttr('deptUpgrades') : {})}
        >
          {t('upgrades.button')}
          {fresh && <NewDot id={dotId} />}
        </button>
      </Tooltip>
      {popover && (
        // Clicks inside stay here: a double-click on the popover is no double-click on the column under it.
        <div
          ref={popRef}
          className={['ups-pop', place.start && 'is-start', place.up && 'is-up', place.maxHeight !== undefined && 'is-capped']
            .filter(Boolean)
            .join(' ')}
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          style={{ ...deptStyle(dept), maxHeight: place.maxHeight }}
          onKeyDown={onKeyDown}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <h3 id={titleId}>{title}</h3>
          <UpgradeList state={state} ids={ids} officeId={officeId} onBuy={onBuy} />
        </div>
      )}
    </span>
  );
}

export interface DeptUpgradesSheetProps {
  /** The department whose sheet is open, or null. */
  dept: DeptKey | null;
  state: GameState;
  officeId: string;
  onBuy: BuyUpgrade;
  onClose: () => void;
}

/**
 * The phone's bottom sheet with a department's header items: a modal the screen renders outside the board, which
 * goes inert behind it. Focus goes back to that department's Upgrades button. Renders nothing while closed.
 */
export function DeptUpgradesSheet({ dept, state, officeId, onBuy, onClose }: DeptUpgradesSheetProps) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const last = useRef<DeptKey | null>(null);
  useModalKeys(dept !== null, ref, onClose);
  const backdrop = useBackdropDismiss(onClose);

  useEffect(() => {
    if (dept) {
      last.current = dept;
      ref.current?.focus({ preventScroll: true });
    } else if (last.current) {
      const back = document.querySelector<HTMLElement>(deptUpgradesButton(last.current));
      last.current = null;
      back?.focus({ preventScroll: true });
    }
  }, [dept]);

  if (!dept) return null;
  const title = t('upgrades.deptTitle', { dept: t(DEPT_KEYS[dept]) });
  return (
    <div className="dialog-backdrop sheet-backdrop" {...backdrop}>
      <div
        ref={ref}
        className="card sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={deptStyle(dept)}
      >
        <div className="sheet-head">
          <h2 id={titleId}>{title}</h2>
          <Tooltip text={t('upgrades.close')} keys={['Esc']}>
            <button type="button" className="close" aria-label={t('upgrades.close')} aria-keyshortcuts="Escape" onClick={onClose}>
              <span aria-hidden="true">✕</span>
            </button>
          </Tooltip>
        </div>
        <UpgradeList state={state} ids={deptUpgrades(dept)} officeId={officeId} onBuy={onBuy} />
      </div>
    </div>
  );
}
