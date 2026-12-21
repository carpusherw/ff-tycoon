import { render, screen, within } from '@testing-library/react';
import { type Lang } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import type { YearReport } from '../rules/types';
import { YearReportDialog } from './YearReportDialog';

const REPORT: YearReport = {
  year: 2,
  revenue: 120_000,
  salaries: 40_000,
  rent: 24_000,
  software: 0,
  fees: 500,
  hiring: 1_600,
  expansion: 55_000,
  upgrades: 0,
  profit: -1_100,
  cashStart: 80_000,
  cashEnd: 78_900,
  quotesWon: 12,
  quotesLost: 4,
  shipmentsDelivered: 30,
  staffEnd: 6,
  raises: null,
};

function mount(lang: Lang = 'en', report: YearReport = REPORT, nameLang?: string) {
  render(
    <I18nProvider lang={lang}>
      <YearReportDialog report={report} nameLang={nameLang} onContinue={() => {}} />
    </I18nProvider>,
  );
  return screen.getByRole('dialog');
}

const row = (dialog: HTMLElement, label: string) =>
  within(dialog).getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;

describe('YearReportDialog', () => {
  it('shows the Expansion row', () => {
    const dialog = mount();
    expect(row(dialog, 'Expansion (agents and offices)')).toBe('−$55,000');
    // It sits with the other costs, after hiring and before the profit.
    const labels = [...dialog.querySelectorAll('dt')].map((dt) => dt.textContent);
    expect(labels.indexOf('Expansion (agents and offices)')).toBe(labels.indexOf('Hiring (job ads and re-rolls)') + 1);
    // Software and Upgrades follow it, then the profit (M3).
    expect(labels.indexOf('Software (subscriptions)')).toBe(labels.indexOf('Expansion (agents and offices)') + 1);
    expect(labels.indexOf('Profit')).toBe(labels.indexOf('Software (subscriptions)') + 2);
  });

  it.each<[Lang, string]>([
    ['zh-Hant', '拓展（國外代理與辦公室）'],
    ['zh-Hans', '拓展（国外代理与办公室）'],
  ])('names the Expansion row in %s', (lang, label) => {
    expect(row(mount(lang), label)).toBe('−$55,000');
  });

  describe('the raises note', () => {
    const raised = (topName: string): YearReport => ({
      ...REPORT,
      raises: { total: 4_200, topName, topOfficeId: 'o1', topAmount: 600 },
    });
    const note = (dialog: HTMLElement) => dialog.querySelector<HTMLElement>('.report-note');

    it('sits under Salaries as a note, with nothing in the figures column', () => {
      const dialog = mount('en', raised('Nora'), 'en');
      const salaries = within(dialog).getByText('Salaries', { selector: 'dt' }).closest('.money-row')!;
      expect(note(dialog)).toHaveTextContent('Raises from this month: +$4,200 / mo · biggest: Nora +$600 / mo');
      expect(salaries.contains(note(dialog))).toBe(true);
      // The Salaries figure is the year's alone: the raises start next month, so they aren't in the profit's sum.
      expect(row(dialog, 'Salaries')).toBe('−$40,000');
      // The name is drawn as a name, in its own language.
      const name = note(dialog)!.querySelector('bdi')!;
      expect(name).toHaveTextContent('Nora');
      expect(name).toHaveAttribute('lang', 'en');
    });

    it("an Arabic name keeps its writing's language and is isolated from the amount after it", () => {
      const dialog = mount('en', raised('محمد'), 'ar');
      const name = note(dialog)!.querySelector('bdi')!;
      expect(name).toHaveTextContent('محمد');
      expect(name).toHaveAttribute('lang', 'ar');
      expect(note(dialog)).toHaveTextContent('biggest: محمد +$600 / mo');
    });

    it.each<[Lang, string, string]>([
      ['zh-Hant', '本月起調薪：每月 +$4,200 · 加最多的是怡君：每月 +$600', '怡君'],
      ['zh-Hans', '本月起调薪：每月 +$4,200 · 加得最多的是怡君：每月 +$600', '怡君'],
      // A Latin name gets Chinese typesetting's space against the Chinese before it.
      ['zh-Hant', '本月起調薪：每月 +$4,200 · 加最多的是 Nora：每月 +$600', 'Nora'],
    ])('reads in %s: %s', (lang, text, name) => {
      expect(note(mount(lang, raised(name), undefined))!.textContent).toBe(text);
    });

    it('a year without raises shows no note', () => {
      const dialog = mount();
      expect(note(dialog)).toBeNull();
      expect(dialog).not.toHaveTextContent('Raises');
    });
  });
});
