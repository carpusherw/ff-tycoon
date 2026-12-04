import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import type { MsgKey } from '../i18n';
import { UPGRADE_IDS, UPGRADES, type UpgradeId } from '../rules/catalog';
import type { DeptKey, GameState, Result } from '../rules/types';
import { canBuyUpgrade, nextLevel, upgradeCost, upgradeParams } from '../rules/upgrades';
import { DEPT_KEYS, upgradeEffectKey, upgradeNameKey } from './format';
import { Tooltip } from './Tooltip';
import { useBackdropDismiss } from './useBackdropDismiss';
import { useHoldHotkeys } from './useHotkeys';
import { useModalKeys } from './useModalKeys';

/** Buys the next level of an item for an office (null for the company or the hiring dialog). */
export type BuyUpgrade = (id: UpgradeId, officeId: string | null) => Result;
/** Switches a policy on or off. */
export type SetPolicy = (id: UpgradeId, on: boolean) => Result;

/** The key that opens the company upgrades and policies. */
export const UPGRADES_HOTKEY = 'U';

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
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const MONEY_PARAMS = new Set(['from', 'to']);
const DAYS_PER_MONTH = 30;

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

  let shape: string;
  let done: MsgKey = 'upgrades.bought';
  // A note that only shows in some states (the level owned, the months left) keeps its line in the others as an
  // invisible stand-in with the text buying would bring, so buying never changes the row's height.
  const notes: { text: string; shown: boolean }[] = [];
  if (upgrade.shape === 'track') {
    shape = t('upgrades.levelOf', { level: ROMAN[shown - 1], levels: ROMAN[upgrade.levels - 1] });
    done = 'upgrades.maxed';
    const owns = next === null ? upgrade.levels - 1 : Math.max(1, next - 1);
    notes.push({
      text: t('upgrades.nowLevel', { level: ROMAN[owns - 1], effect: text(upgradeEffectKey(id), id, owns) }),
      shown: next !== null && next > 1,
    });
  } else if (upgrade.shape === 'timed') {
    const days = upgrade.days!;
    shape = tn('upgrades.timed', Math.round(days / DAYS_PER_MONTH));
    done = 'upgrades.running';
    const running = owned.find((u) => state.day < u.startDay + days);
    const end = (running?.startDay ?? state.day) + days;
    notes.push({ text: tn('upgrades.left', Math.ceil((end - state.day) / DAYS_PER_MONTH), { day: end }), shown: !!running });
  } else {
    shape = price > 0 ? t('upgrades.oneTime') : t('upgrades.monthly');
  }
  if (locked) notes.push({ text: t('upgrades.locked', { n: unlock }), shown: true });

  const cost =
    price > 0 && monthly > 0 ? t('upgrades.priceMonthly', { price: money(price), monthly: money(monthly) })
    : price > 0 ? money(price)
    : monthly > 0 ? t('upgrades.monthlyOnly', { monthly: money(monthly) })
    : '';

  return (
    <li className={locked ? 'up-item is-locked' : 'up-item'}>
      <div className="up-main">
        <p className="up-name">
          <span className="up-title">{name}</span>
          <span className="up-shape">{shape}</span>
        </p>
        <p className="up-effect">{text(upgradeEffectKey(id), id, shown)}</p>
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
        <span className="up-cost num">{cost}</span>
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

export interface UpgradesDialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Called after the dialog closes when the element focused before it is gone. */
  onClosed?: () => void;
  children: ReactNode;
}

/**
 * A modal list of upgrades with the M1 dialog's ribbon (the company's, or an office's). It says the clock is
 * held; the screen holds it while the dialog is open. Renders nothing while closed.
 */
export function UpgradesDialog({ open, title, onClose, onClosed, children }: UpgradesDialogProps) {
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
      if (back?.isConnected) back.focus();
      else onClosed?.();
    }
  }, [open, onClosed]);

  useModalKeys(open, dialogRef, onClose);
  const backdrop = useBackdropDismiss(onClose);

  if (!open) return null;
  return (
    <div className="dialog-backdrop" {...backdrop}>
      <div ref={dialogRef} className="card up-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="ribbon">
          <div className="ribbon-text">
            <h2 id={titleId}>{title}</h2>
            <p>{t('upgrades.held')}</p>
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

/** The top bar's Upgrades button: company items and policies, key U. */
export function UpgradesButton({ onClick }: { onClick: () => void }) {
  const { t } = useT();
  return (
    <Tooltip text={t('upgrades.buttonTip')} keys={[UPGRADES_HOTKEY]} className="top-btn">
      <button type="button" className="btn btn-soft btn-small" aria-keyshortcuts={UPGRADES_HOTKEY} onClick={onClick}>
        {t('upgrades.button')}
      </button>
    </Tooltip>
  );
}

export interface DeptUpgradesProps {
  state: GameState;
  officeId: string;
  dept: DeptKey;
  /** A popover under the button (the laptop), or a bottom sheet (the phone). */
  variant: 'popover' | 'sheet';
  onBuy: BuyUpgrade;
}

/**
 * A department header's Upgrades button and its list: a popover on the laptop, a bottom sheet on the phone.
 * Renders nothing for a department with no header items.
 */
export function DeptUpgrades({ state, officeId, dept, variant, onBuy }: DeptUpgradesProps) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const ids = deptUpgrades(dept);
  const title = t('upgrades.deptTitle', { dept: t(DEPT_KEYS[dept]) });
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  // The list holds the game's keys while it's open, as the "+N" staff list does.
  useHoldHotkeys(open);
  const sheet = variant === 'sheet';
  useModalKeys(open && sheet, popRef, close);
  const backdrop = useBackdropDismiss(close);

  useEffect(() => {
    if (open) popRef.current?.focus({ preventScroll: true });
  }, [open]);
  // A click anywhere else closes the popover.
  useEffect(() => {
    if (!open || sheet) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, sheet]);

  if (ids.length === 0) return null;
  const list = <UpgradeList state={state} ids={ids} officeId={officeId} onBuy={onBuy} />;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    close();
  };
  const deptStyle = { '--dept': `var(--${dept})`, '--dept-soft': `var(--${dept}-soft)` } as CSSProperties;

  return (
    <span ref={wrapRef} className="dept-ups">
      <Tooltip text={title}>
        <button
          ref={buttonRef}
          type="button"
          className="btn btn-soft btn-small"
          aria-label={title}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {t('upgrades.button')}
        </button>
      </Tooltip>
      {open &&
        (sheet ? (
          <div className="dialog-backdrop sheet-backdrop" {...backdrop}>
            <div
              ref={popRef}
              className="card sheet"
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              tabIndex={-1}
              style={deptStyle}
            >
              <div className="sheet-head">
                <h2 id={titleId}>{title}</h2>
                <Tooltip text={t('upgrades.close')} keys={['Esc']}>
                  <button type="button" className="close" aria-label={t('upgrades.close')} aria-keyshortcuts="Escape" onClick={close}>
                    <span aria-hidden="true">✕</span>
                  </button>
                </Tooltip>
              </div>
              {list}
            </div>
          </div>
        ) : (
          // Clicks inside stay here: a double-click on the popover is no double-click on the column under it.
          <div
            ref={popRef}
            className="ups-pop"
            role="dialog"
            aria-labelledby={titleId}
            tabIndex={-1}
            onKeyDown={onKeyDown}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id={titleId}>{title}</h3>
            {list}
          </div>
        ))}
    </span>
  );
}
