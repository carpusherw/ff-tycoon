import { useId, type ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import { nextDayEffects, type EffectTable } from '../rules/effects';
import { cashFlowPerMonth, fixedMonthlyCosts } from '../rules/money';
import type { GameState } from '../rules/types';
import { renderMsg, signedMoney } from './format';

const LOG_LINES = 40;

function Card({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={`card side-card ${className ?? ''}`} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/**
 * This month's money: payments received, then each monthly cost as it will be charged (salaries with Overtime, rent
 * after a cheaper building, the software bill and the upgrades' monthly costs), and the net that adds them up.
 * `fx` is the next played day's effects; without it the panel works them out.
 */
export function MoneySection({ state, fx }: { state: GameState; fx?: EffectTable }) {
  const { t, tn, money } = useT();
  const table = fx ?? nextDayEffects(state);
  const flow = cashFlowPerMonth(state, table);
  const costs = fixedMonthlyCosts(state, table);
  const offices = state.offices.length;
  const overtime = table.effects.find((e) => e.lever === 'salary' && e.source.kind === 'upgrade');
  // A cost of nothing (no software yet) reads "$0", not "−$0".
  const cost = (n: number) => (n === 0 ? money(0) : `−${money(n)}`);
  return (
    <Card title={t('side.money')} className="money-panel">
      <dl className="money-rows">
        <div className="money-row">
          <dt>{t('money.revenue')}</dt>
          <dd className="num is-good">{signedMoney(money, flow.revenue)}</dd>
        </div>
        <div className="money-row">
          <dt>
            {overtime
              ? t('money.salariesOvertime', { pct: Math.round((overtime.amount - 1) * 100) })
              : t('money.salaries')}
          </dt>
          <dd className="num">{cost(costs.salaries)}</dd>
        </div>
        <div className="money-row">
          <dt>{tn('money.rentOffices', offices)}</dt>
          <dd className="num">{cost(costs.rent)}</dd>
        </div>
        <div className="money-row">
          <dt>{tn('money.software', offices)}</dt>
          <dd className="num">{cost(costs.software)}</dd>
        </div>
        <div className="money-row">
          <dt>{t('money.upgrades')}</dt>
          <dd className="num">{cost(costs.upgrades)}</dd>
        </div>
        <div className={flow.net < 0 ? 'money-row money-net is-bad' : 'money-row money-net is-good'}>
          <dt>{t('money.net')}</dt>
          <dd className="num">{t('money.perMonth', { amount: signedMoney(money, flow.net) })}</dd>
        </div>
        <div className="money-row money-sub">
          <dt>{t('money.cash')}</dt>
          <dd className="num">{money(state.cash)}</dd>
        </div>
      </dl>
    </Card>
  );
}

/** `scroll`: the lines scroll inside the card (the laptop side column); otherwise the page around it scrolls. */
export function LogSection({ state, scroll = false }: { state: GameState; scroll?: boolean }) {
  const i18n = useT();
  const lines = state.log.slice(0, LOG_LINES);
  return (
    <Card title={i18n.t('side.log')} className="log">
      {lines.length === 0 ? (
        <p className="side-hint">{i18n.t('side.logEmpty')}</p>
      ) : (
        <ol
          className={scroll ? 'log-lines scroll' : 'log-lines'}
          aria-label={i18n.t('side.log')}
          tabIndex={scroll ? 0 : undefined}
        >
          {lines.map((entry, i) => (
            <li key={`${entry.day}-${i}`} className={`log-line is-${entry.tone}`}>
              <span className="log-day">{i18n.t('game.day', { day: entry.day })}</span>
              <span className="log-msg">{renderMsg(i18n, entry.msg)}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

/** The laptop side column: money, then what happened. */
export function SidePanel({ state, fx }: { state: GameState; fx?: EffectTable }) {
  return (
    <aside className="side">
      <MoneySection state={state} fx={fx} />
      <LogSection state={state} scroll />
    </aside>
  );
}
