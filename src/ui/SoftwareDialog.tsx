import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useGameState, type GameStore } from '../app/store';
import { listOf, type MsgKey } from '../i18n';
import { useT } from '../i18n/I18nProvider';
import { B } from '../rules/balance';
import { AI_PARENTS, CATEGORY_OF, PRODUCT_IDS, PRODUCTS, type Category, type ProductId } from '../rules/catalog';
import { deliveredSince } from '../rules/chain';
import { nextDayEffects, type EffectTable } from '../rules/effects';
import { cashFlowPerMonth } from '../rules/money';
import { overheadTag } from '../rules/overhead';
import {
  cancelCost,
  canCancel,
  canSubscribe,
  cancelSubscription,
  cutoverDays,
  isLaunched,
  monthlyEstimate,
  nextAnniversary,
  openSubscription,
  pricePerShipment,
  setRenewal,
  softwareMonthlyCost,
  subscribe,
  subscribeCost,
  usualShipments,
} from '../rules/software';
import { DEPTS, type DeptKey, type GameState, type Result, type Subscription } from '../rules/types';
import { PORTS, type PortId } from '../rules/world';
import { runAction } from './actions';
import { GoFreightMark } from './brand/GoFreightLogo';
import { DEPT_KEYS, signedMoney, yearOfDay } from './format';
import { Tooltip } from './Tooltip';
import { useBackdropDismiss } from './useBackdropDismiss';
import { useModalKeys } from './useModalKeys';

const CATEGORIES: { id: Category; key: MsgKey }[] = [
  { id: 'fms', key: 'software.cat.fms' },
  { id: 'rms', key: 'software.cat.rms' },
  { id: 'ai', key: 'software.cat.ai' },
];

const pct = (mul: number) => Math.round(Math.abs(mul - 1) * 100);

/** The numbers a product's `product.<id>.*` text shows, from `B`. */
export function productParams(id: ProductId): Record<string, number> {
  const P = B.software.products;
  switch (id) {
    case 'legacyFms':
      return { n: P.legacyFms.capacityAdd, p: pct(P.legacyFms.speedMul), year: yearOfDay(B.software.outage.fromDay) };
    case 'monolithFms':
      return { n: P.monolithFms.capacityAdd, p: pct(P.monolithFms.yearlyPriceMul) };
    case 'gofreightFms':
      return { n: P.gofreightFms.capacityAdd, w: Math.round((1 - P.gofreightFms.opsWorkloadMul) * 100) };
    case 'rateBinderRms':
      return { p: pct(P.rateBinderRms.speedMul) };
    case 'gofreightRms':
      return { p: pct(P.gofreightRms.speedMul), pts: Math.round(P.gofreightRms.winBonus * 100) };
    case 'gofreightAi':
      return { p: pct(P.gofreightAi.speedMul), d: pct(P.gofreightAi.minDurationMul) };
  }
}

export const productGoodKey = (id: ProductId) => `product.${id}.good` as const satisfies MsgKey;
const personaKey = (id: ProductId) => `product.${id}.persona` as const satisfies MsgKey;
/** A product's weak spot; GoFreight RMS has none. */
const WEAK_KEYS: Partial<Record<ProductId, MsgKey>> = {
  legacyFms: 'product.legacyFms.weak',
  monolithFms: 'product.monolithFms.weak',
  gofreightFms: 'product.gofreightFms.weak',
  rateBinderRms: 'product.rateBinderRms.weak',
  gofreightAi: 'product.gofreightAi.weak',
};

/** A product's price per shipment for the next month end's bill: what the company total and the previews use. */
export const priceNow = (s: GameState, id: ProductId) => pricePerShipment(id, s.day + 1);

/** The open subscription to exactly this product, if any. */
function mine(s: GameState, id: ProductId): Subscription | null {
  const sub = openSubscription(s, CATEGORY_OF[id]);
  return sub?.productId === id ? sub : null;
}

/** The departments GoFreight AI acts on: those its open GoFreight parents cover, leaving out `dropped`. */
function aiDepts(s: GameState, dropped: ProductId | null = null): DeptKey[] {
  const parents = AI_PARENTS.filter((p) => p !== dropped && mine(s, p));
  return DEPTS.filter((d) => parents.some((p) => PRODUCTS[p].covers.includes(d)));
}

/** The departments a new product's cut-over slows: what it covers, or for AI what its parents cover. */
function cutoverDepts(s: GameState, id: ProductId): DeptKey[] {
  return CATEGORY_OF[id] === 'ai' ? aiDepts(s) : [...PRODUCTS[id].covers];
}

const comboActs = (s: GameState) => mine(s, 'gofreightFms') !== null && mine(s, 'gofreightRms') !== null;

type Step = { kind: 'subscribe' | 'cancel' | 'renewal'; id: ProductId };

/**
 * The office with the most spreadsheet overhead, as the department headers show it in whole percent (the first in
 * office order when two show the same), or null while no office shows the tag, which is also while any FMS acts.
 */
function mostOverhead(s: GameState, fx: EffectTable): { portId: string; pct: number } | null {
  let most: { portId: string; pct: number } | null = null;
  for (const office of s.offices) {
    const share = overheadTag(fx, office.id);
    if (share === null) continue;
    const pct = Math.round(share * 100);
    if (most === null || pct > most.pct) most = { portId: office.portId, pct };
  }
  return most;
}

export interface SoftwareDialogProps {
  store: GameStore;
  open: boolean;
  /** Whether the clock is held while the dialog is open ("Pause for big moments" on), which its ribbon says. */
  holdsClock?: boolean;
  /** The effects acting on the next played day (`nextDayEffects`), as the department headers use them. */
  fx?: EffectTable;
  onClose: () => void;
  /** Called after the dialog closes when the element focused before it is gone. */
  onClosed?: () => void;
}

/**
 * The software screen (§11): the products by category with what each does, and Subscribe, Switch, Cancel and the
 * renewal switch, each through a confirm step that shows what the rules will charge. Renders nothing while closed.
 */
export function SoftwareDialog({ store, open, holdsClock = true, fx, onClose, onClosed }: SoftwareDialogProps) {
  const state = useGameState(store, (s) => s);
  const [step, setStep] = useState<Step | null>(null);
  const [refusal, setRefusal] = useState<MsgKey | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  // The product whose action button takes focus back once a confirm step is done.
  const [returnTo, setReturnTo] = useState<ProductId | null>(null);

  useEffect(() => {
    if (open) {
      if (!wasOpen.current) {
        const active = document.activeElement;
        before.current = active instanceof HTMLElement && active !== document.body ? active : null;
      }
      wasOpen.current = true;
      const target = !step && returnTo ? dialogRef.current?.querySelector<HTMLElement>(`[data-product="${returnTo}"] .sw-actions button:not(:disabled)`) : null;
      (target ?? dialogRef.current)?.focus();
    } else if (wasOpen.current) {
      wasOpen.current = false;
      setStep(null);
      setRefusal(null);
      setReturnTo(null);
      const back = before.current;
      before.current = null;
      // A dialog that opened as this one closed (the deferred year report) has already taken focus; leave it there.
      if (document.activeElement?.closest('[role="dialog"]')) return;
      if (back?.isConnected) back.focus({ preventScroll: true });
      else onClosed?.();
    }
  }, [open, step, returnTo, onClosed]);

  const back = () => {
    setStep(null);
    setRefusal(null);
  };
  const start = (next: Step) => {
    setRefusal(null);
    setReturnTo(next.id);
    setStep(next);
  };
  const act = (rule: (s: GameState) => Result) => {
    const r = runAction(store, rule);
    if (r.ok) back();
    else setRefusal(r.reason);
  };
  const escape = step ? back : onClose;
  useModalKeys(open, dialogRef, escape);
  const backdrop = useBackdropDismiss(escape);

  if (!open) return null;
  return (
    <div className="dialog-backdrop" {...backdrop}>
      {step ? (
        <ConfirmStep ref={dialogRef} state={state} step={step} refusal={refusal} onBack={back} onConfirm={act} />
      ) : (
        <ProductList
          ref={dialogRef}
          state={state}
          fx={fx}
          holdsClock={holdsClock}
          refusal={refusal}
          onClose={onClose}
          onStep={start}
          onRenewalOn={(id) => {
            setReturnTo(id);
            act((s) => setRenewal(s, id, true));
          }}
        />
      )}
    </div>
  );
}

interface ListProps {
  ref: Ref<HTMLDivElement>;
  state: GameState;
  fx?: EffectTable;
  holdsClock: boolean;
  refusal: MsgKey | null;
  onClose: () => void;
  onStep: (step: Step) => void;
  onRenewalOn: (id: ProductId) => void;
}

function ProductList({ ref, state, fx, holdsClock, refusal, onClose, onStep, onRenewalOn }: ListProps) {
  const { t, money } = useT();
  const titleId = useId();
  const owned = PRODUCT_IDS.some((id) => mine(state, id));
  const overhead = useMemo(() => mostOverhead(state, fx ?? nextDayEffects(state)), [state, fx]);
  const city = overhead && overhead.portId in PORTS ? t(PORTS[overhead.portId as PortId].cityKey) : '';
  return (
    <div ref={ref} className="card hire sw-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      <div className="ribbon">
        <div className="ribbon-text">
          <h2 id={titleId}>{t('software.title')}</h2>
          <p>{t(holdsClock ? 'dialog.clockHeld' : 'dialog.clockRuns')}</p>
        </div>
        <Tooltip text={t('software.close')} keys={['Esc']}>
          <button type="button" className="close" aria-label={t('software.close')} aria-keyshortcuts="Escape" onClick={onClose}>
            <span aria-hidden="true">✕</span>
          </button>
        </Tooltip>
      </div>
      {comboActs(state) && (
        <p className="sw-combo">
          {t('software.combo', {
            margin: pct(B.software.combo.marginMul),
            invoice: pct(B.software.combo.invoiceWorkloadMul),
          })}
        </p>
      )}
      {overhead && (
        <p className="sw-hint">{t('software.overheadHint', { pct: overhead.pct, city })}</p>
      )}
      {CATEGORIES.map(({ id: category, key }) => {
        const ids = PRODUCT_IDS.filter((id) => CATEGORY_OF[id] === category && isLaunched(state, id));
        if (ids.length === 0) return null;
        return (
          <section key={category}>
            <h3 className="sw-cat">{t(key)}</h3>
            <ul className="sw-list">
              {ids.map((id) => (
                <ProductItem key={id} state={state} id={id} onStep={onStep} onRenewalOn={onRenewalOn} />
              ))}
            </ul>
          </section>
        );
      })}
      <p className="sw-total">
        {owned ? t('software.total', { total: money(softwareMonthlyCost(state)) }) : t('software.none')}
      </p>
      <p className="sw-note">{t('software.billNote')}</p>
      {refusal && (
        <p className="error" role="alert">
          {t(refusal)}
        </p>
      )}
    </div>
  );
}

function ProductItem({ state, id, onStep, onRenewalOn }: { state: GameState; id: ProductId } & Pick<ListProps, 'onStep' | 'onRenewalOn'>) {
  const { t, money, lang } = useT();
  const nameId = useId();
  const badgeId = useId();
  const sub = mine(state, id);
  const blocked = !sub && CATEGORY_OF[id] === 'ai' && aiDepts(state).length === 0;
  const params = productParams(id);
  const weak = WEAK_KEYS[id];
  const cutoverLeft = sub ? sub.startDay + cutoverDays(sub.replaces) - state.day : 0;
  // What a product comes to a month shows once there are shipments in the last 30 days to count.
  const delivered = deliveredSince(state, state.day - B.daysPerMonth) > 0;

  let badge: ReactNode;
  if (sub && cutoverLeft > 0) badge = <span className="sw-badge is-cutover">{t('software.inCutover', { n: cutoverLeft })}</span>;
  else if (sub) badge = <span className="sw-badge is-owned">{t('software.owned')}</span>;
  else if (blocked) badge = <span id={badgeId} className="sw-badge is-blocked">{t('software.needsParent')}</span>;
  else badge = <span className="sw-badge is-avail">{t('software.available')}</span>;

  const deptNames = (depts: DeptKey[]) => listOf(lang, depts.map((d) => t(DEPT_KEYS[d])));
  let contract: ReactNode = <p className="sw-contract">{t('software.oneYear')}</p>;
  let actions: ReactNode;
  if (sub) {
    const day = sub.endDay ?? nextAnniversary(sub, state.day);
    contract = (
      <>
        <p className="sw-contract">{t(sub.endDay === null ? 'software.renewsOn' : 'software.endsFree', { day })}</p>
        {CATEGORY_OF[id] === 'ai' && <p className="sw-contract">{t('software.aiOn', { depts: deptNames(aiDepts(state)) })}</p>}
      </>
    );
    const renews = sub.endDay === null;
    actions = (
      <>
        <button
          type="button"
          className="switch"
          role="switch"
          aria-checked={renews}
          onClick={() => (renews ? onStep({ kind: 'renewal', id }) : onRenewalOn(id))}
        >
          <span className="switch-track" aria-hidden="true" />
          {t('software.renews')}
        </button>
        <button type="button" className="btn btn-soft btn-small" onClick={() => onStep({ kind: 'cancel', id })}>
          {t('software.cancel')}
        </button>
      </>
    );
  } else {
    const isSwitch = subscribeCost(state, id).replaces !== null;
    actions = (
      <>
        <span />
        <button
          type="button"
          className="btn btn-small"
          disabled={blocked}
          aria-describedby={blocked ? badgeId : undefined}
          onClick={() => onStep({ kind: 'subscribe', id })}
        >
          {t(isSwitch ? 'software.switch' : 'software.subscribe')}
        </button>
      </>
    );
  }

  const classes = ['sw-item', sub ? 'is-owned' : '', blocked ? 'is-blocked' : ''].filter(Boolean).join(' ');
  return (
    <li className={classes} aria-labelledby={nameId} data-product={id}>
      <h4 className="sw-name">
        {PRODUCTS[id].maker === 'gofreight' && <GoFreightMark decorative className="sw-mark" />}
        <span id={nameId}>{PRODUCTS[id].name}</span> {badge}
      </h4>
      <p className="sw-persona">{t(personaKey(id))}</p>
      <p className="sw-good">{t(productGoodKey(id), params)}</p>
      {weak && <p className="sw-weak">{t(weak, params)}</p>}
      <p className="sw-price">
        {t('software.perShipment', { price: money(priceNow(state, id)) })}
        {delivered && <> · {t('software.aboutMonthly', { amount: money(monthlyEstimate(state, id)) })}</>}
      </p>
      {contract}
      <div className="sw-actions">{actions}</div>
    </li>
  );
}

interface ConfirmProps {
  ref: Ref<HTMLDivElement>;
  state: GameState;
  step: Step;
  refusal: MsgKey | null;
  onBack: () => void;
  onConfirm: (rule: (s: GameState) => Result) => void;
}

function Row({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={`money-row ${className ?? ''}`}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * A confirm step: every non-zero cost the rules will charge, the change to net cash flow, and what else changes. The
 * numbers come from the same functions the actions charge with.
 */
function ConfirmStep({ ref, state: s, step, refusal, onBack, onConfirm }: ConfirmProps) {
  const { t, tn, money, lang } = useT();
  const titleId = useId();
  const { id } = step;
  const name = PRODUCTS[id].name;
  const offices = s.offices.length;
  const deptNames = (depts: DeptKey[]) => listOf(lang, depts.map((d) => t(DEPT_KEYS[d])));
  // Each amount keeps to one line; a long row wraps between them.
  const amount = (text: string) => <span className="amt">{text}</span>;
  const minus = (n: number) => amount(`−${money(n)}`);
  const flow = (n: number) => amount(t('money.perMonth', { amount: signedMoney(money, n) }));

  const ribbon = (title: string) => (
    <div className="ribbon">
      <div className="ribbon-text">
        <h2 id={titleId}>{title}</h2>
      </div>
    </div>
  );

  if (step.kind === 'renewal') {
    const sub = mine(s, id);
    const day = sub ? nextAnniversary(sub, s.day) : s.day;
    return (
      <div ref={ref} className="card small-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        {ribbon(t('software.confirmRenewal', { product: name }))}
        <p className="confirm-text">{t('software.renewalText', { product: name, day })}</p>
        {refusal && (
          <p className="error" role="alert">
            {t(refusal)}
          </p>
        )}
        <div className="confirm-actions">
          <button type="button" className="btn btn-soft" onClick={onBack}>
            {t('software.keepRenewing')}
          </button>
          <button type="button" className="btn" onClick={() => onConfirm((g) => setRenewal(g, id, false))}>
            {t('software.turnOff')}
          </button>
        </div>
      </div>
    );
  }

  const net = cashFlowPerMonth(s, nextDayEffects(s)).net;
  const rows: ReactNode[] = [];
  const notes: string[] = [];
  let title: string;
  let note: string | null = null;
  let netAfter: number;
  let check: Result;
  let action: string;
  let rule: (g: GameState) => Result;

  /** What dropping `dropped` does to GoFreight AI and the combo. */
  const dropNotes = (dropped: ProductId, endsAi: boolean): string[] => {
    const out: string[] = [];
    if (endsAi) out.push(t('software.endsAi'));
    else if (AI_PARENTS.includes(dropped) && mine(s, 'gofreightAi')) {
      out.push(t('software.aiKeeps', { depts: deptNames(aiDepts(s, dropped)) }));
    }
    if (AI_PARENTS.includes(dropped) && comboActs(s)) out.push(t('software.comboStops'));
    return out;
  };

  if (step.kind === 'subscribe') {
    const cost = subscribeCost(s, id);
    const old = cost.replaces ? mine(s, cost.replaces) : null;
    title = t(cost.replaces ? 'software.confirmSwitch' : 'software.confirmFirst', { product: name });
    if (cost.migrationFee > 0) {
      rows.push(
        <Row key="migration" label={tn('software.migration', offices, { fee: money(B.software.migrationFeePerOffice) })}>
          {minus(cost.migrationFee)}
        </Row>,
      );
    }
    if (cost.exitFee > 0 && old) {
      rows.push(
        <Row key="exit" label={t('software.exitFee', { product: PRODUCTS[old.productId].name, day: nextAnniversary(old, s.day) })}>
          {minus(cost.exitFee)}
        </Row>,
      );
    }
    if (cost.upfront > 0) {
      rows.push(
        <Row key="now" label={t('software.payNow')} className="is-total">
          {minus(cost.upfront)}
        </Row>,
      );
    }
    rows.push(
      <Row key="monthly" label={tn('software.monthly', usualShipments(s, id), { price: money(priceNow(s, id)) })}>
        {amount(t('money.perMonth', { amount: `−${money(cost.newMonthly)}` }))}
      </Row>,
    );
    if (cost.replaces && cost.oldBilledThisMonth > 0) {
      notes.push(t('software.alsoPay', { amount: money(cost.oldBilledThisMonth), product: PRODUCTS[cost.replaces].name }));
    }
    const depts = cutoverDepts(s, id);
    if (cost.cutoverDays > 0 && depts.length > 0) {
      notes.push(
        tn('software.cutover', depts.length, {
          depts: deptNames(depts),
          pct: pct(B.software.cutover.speedMul),
          days: cost.cutoverDays,
        }),
      );
    }
    if (CATEGORY_OF[id] === 'fms' && !openSubscription(s, 'fms')) notes.push(t('software.spreadsheetsGone'));
    if (old) notes.push(...dropNotes(old.productId, cost.endsAi));
    if (!cost.replaces) notes.push(t('software.firstBill', { day: s.day + B.software.contractDays }));
    netAfter = net - cost.monthlyChange;
    check = canSubscribe(s, id);
    action = cost.replaces ? t('software.doSwitch', { amount: money(cost.upfront) }) : t('software.doSubscribe');
    rule = (g) => subscribe(g, id);
  } else {
    const cost = cancelCost(s, id);
    const sub = mine(s, id);
    title = t('software.confirmCancel', { product: name });
    if (cost.exitFee > 0 && sub) {
      rows.push(
        <Row key="exit" label={t('software.exitFee', { product: name, day: nextAnniversary(sub, s.day) })}>
          {minus(cost.exitFee)}
        </Row>,
      );
    }
    notes.push(...dropNotes(id, cost.endsAi));
    if (cost.backToSpreadsheets) notes.push(t('software.backToSheets'));
    if (sub?.endDay === null) note = t('software.freeHint', { day: nextAnniversary(sub, s.day) });
    const freed = monthlyEstimate(s, id) + (cost.endsAi ? monthlyEstimate(s, 'gofreightAi') : 0);
    netAfter = net + freed;
    check = canCancel(s, id);
    action = cost.exitFee > 0 ? t('software.doCancel', { amount: money(cost.exitFee) }) : t('software.doCancelFree');
    rule = (g) => cancelSubscription(g, id);
  }
  rows.push(
    <Row key="flow" label={t('money.net')}>
      {flow(net)} → {flow(netAfter)}
    </Row>,
  );

  const reason = refusal ?? (check.ok ? null : check.reason);
  const errorText =
    reason === 'error.cannotAfford' ? t('software.notEnoughCash', { amount: money(s.cash) }) : reason ? t(reason) : null;
  return (
    <div ref={ref} className="card small-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
      {ribbon(title)}
      <dl className="money-rows">{rows}</dl>
      {notes.length > 0 && (
        <ul className="confirm-list">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {note && <p className="confirm-note">{note}</p>}
      {errorText && (
        <p className="error" role="alert">
          {errorText}
        </p>
      )}
      <div className="confirm-actions">
        <button type="button" className="btn btn-soft" onClick={onBack}>
          {t(step.kind === 'cancel' ? 'software.keep' : 'software.back')}
        </button>
        <button type="button" className="btn" disabled={!check.ok} onClick={() => onConfirm(rule)}>
          {action}
        </button>
      </div>
    </div>
  );
}
