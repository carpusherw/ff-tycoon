import { useEffect, useId, useRef, type ReactNode } from 'react';
import { spacesAround } from '../i18n';
import { useT } from '../i18n/I18nProvider';
import type { YearReport } from '../rules/types';
import { signedMoney } from './format';
import { PersonName } from './PersonName';
import { useBackdropDismiss } from './useBackdropDismiss';
import { useModalKeys } from './useModalKeys';
import { Tooltip } from './Tooltip';

export interface YearReportDialogProps {
  /** The finished year to show; null keeps the dialog closed. */
  report: YearReport | null;
  /** The language the name of the year's biggest raise is written in (`nameLangOf` for its office). */
  nameLang?: string;
  /** Continue or Escape: the caller resumes the clock. */
  onContinue: () => void;
  /** Called after the dialog closes when the element focused before it is gone. */
  onClosed?: () => void;
}

/**
 * One label / figure row of a year report, also used by the end screen's final year. A `note` goes on a line of its
 * own under the row, with no figure.
 */
export function ReportRow({ label, className, note, children }: { label: string; className?: string; note?: ReactNode;
  children: ReactNode }) {
  return (
    <div className={['money-row', note && 'has-note', className].filter(Boolean).join(' ')}>
      <dt>{label}</dt>
      <dd>{children}</dd>
      {note && <dd className="report-note">{note}</dd>}
    </div>
  );
}

/** The raises that start with the new year, in words, the biggest one's name drawn as a name in its own language. */
function RaisesNote({ raises, nameLang }: { raises: NonNullable<YearReport['raises']>; nameLang: string | undefined }) {
  const { lang, tx, money } = useT();
  const [before, after] = spacesAround(lang, 'log.raises', 'name', raises.topName);
  return tx('log.raises', {
    total: money(raises.total),
    amount: money(raises.topAmount),
    name: (
      <>
        {before}
        <PersonName name={raises.topName} lang={nameLang} />
        {after}
      </>
    ),
  });
}

/** The modal year-end report: that year's money and work, and a Continue button. */
export function YearReportDialog({ report, nameLang, onContinue, onClosed }: YearReportDialogProps) {
  const { t, money } = useT();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const open = report !== null;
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
      if (back?.isConnected) back.focus({ preventScroll: true });
      if (document.activeElement !== back || !back) onClosed?.();
    }
  }, [open, onClosed]);

  useModalKeys(open, dialogRef, onContinue, { enter: onContinue, space: onContinue });
  const backdrop = useBackdropDismiss(onContinue);

  if (!report) return null;

  const quotes = report.quotesWon + report.quotesLost;
  const winRate = quotes === 0 ? '—' : t('hire.winRateValue', { pct: Math.round((100 * report.quotesWon) / quotes) });
  const good = report.profit >= 0;

  return (
    <div className="dialog-backdrop" {...backdrop}>
      <div ref={dialogRef} className="card small-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="ribbon">
          <div className="ribbon-text">
            <h2 id={titleId}>{t('report.title', { year: report.year })}</h2>
            <p>{t('report.hint')}</p>
          </div>
        </div>

        <dl className="money-rows">
          <ReportRow label={t('report.revenue')} className="is-income">
            {signedMoney(money, report.revenue)}
          </ReportRow>
          {/* The raises start next month: a note, not a figure of this year, so it isn't in the profit's sum. */}
          <ReportRow
            label={t('money.salaries')}
            note={report.raises && <RaisesNote raises={report.raises} nameLang={nameLang} />}
          >
            −{money(report.salaries)}
          </ReportRow>
          <ReportRow label={t('money.rent')}>−{money(report.rent)}</ReportRow>
          <ReportRow label={t('report.fees')}>−{money(report.fees)}</ReportRow>
          <ReportRow label={t('report.hiring')}>−{money(report.hiring)}</ReportRow>
          <ReportRow label={t('report.expansion')}>−{money(report.expansion)}</ReportRow>
          {/* The long Upgrades label leaves its figure little room, so the figures never break after the minus. */}
          <ReportRow label={t('report.software')}>
            <span className="amt">−{money(report.software)}</span>
          </ReportRow>
          <ReportRow label={t('report.upgrades')}>
            <span className="amt">−{money(report.upgrades)}</span>
          </ReportRow>
          <ReportRow label={t('report.profit')} className={good ? 'money-net is-good' : 'money-net is-bad'}>
            {signedMoney(money, report.profit)}
          </ReportRow>
          <ReportRow label={t('report.cash')}>
            {t('report.cashValue', { start: money(report.cashStart), end: money(report.cashEnd) })}
          </ReportRow>
          <ReportRow label={t('report.quotes')}>{t('report.quotesValue', { won: report.quotesWon, lost: report.quotesLost })}</ReportRow>
          <ReportRow label={t('hire.winRate')}>{winRate}</ReportRow>
          <ReportRow label={t('report.delivered')}>{report.shipmentsDelivered}</ReportRow>
          <ReportRow label={t('report.staff')}>{report.staffEnd}</ReportRow>
        </dl>

        <Tooltip text={t('report.continue')} keys={['Enter']} className="tip-block">
          <button type="button" className="btn btn-wide" aria-keyshortcuts="Enter Space Escape" onClick={onContinue}>
            {t('report.continue')}
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
