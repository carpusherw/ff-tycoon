import { render, screen, within } from '@testing-library/react';
import type { Lang } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import { B } from '../rules/balance';
import { createGame } from '../rules/newGame';
import type { GameState, YearReport } from '../rules/types';
import { MoneySection } from './SidePanel';
import css from './styles.css?raw';
import { YearReportDialog } from './YearReportDialog';

/** Taipei ($4,000 rent) with one employee on $2,400 and $50,000 received this month. */
function company(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.day = 40;
  s.offices[0].rent = 4000;
  s.employees.push({ ...s.employees[0], id: 'e9', name: 'Mei', dept: 'ops', isOwner: false, salary: 2400 });
  s.stats.revenue.push({ day: 40, invoices: 50_000, charges: 0 });
  return s;
}

/** A money figure as shown: "−$2,640" → −2640, "+$43,510 / mo" → 43510. */
const amount = (text: string | null | undefined) => {
  const n = Number(text!.replace(/[^\d]/g, ''));
  return /^[−-]/.test(text!) ? -n : n;
};

function mountMoney(s: GameState, lang: Lang = 'en') {
  render(
    <I18nProvider lang={lang}>
      <MoneySection state={s} />
    </I18nProvider>,
  );
  return screen.getByRole('region', { name: lang === 'en' ? 'Money this month' : /財務|财务/ });
}

const rows = (card: HTMLElement) =>
  [...card.querySelectorAll('.money-row')].map((row) => [row.querySelector('dt')!.textContent, row.querySelector('dd')!.textContent]);

describe('Money panel', () => {
  it('the Money panel and year report show Software and Upgrades and still add up', () => {
    const s = company();
    // GoFreight FMS (10 shipments in the last 30 days at its price), an espresso machine ($100 / mo), Overtime (+10%
    // pay) and a cheaper building (rent −25%).
    s.subscriptions.push({ productId: 'gofreightFms', startDay: 10, endDay: null, replaces: null });
    s.stats.delivered.push({ day: 35, count: 10, sold: 6 });
    const softwareBill = B.software.products.gofreightFms.price * 10;
    s.upgrades.push(
      { upgradeId: 'espresso', officeId: 'o1', level: 1, startDay: 10, endDay: null },
      { upgradeId: 'overtime', officeId: null, level: 1, startDay: 10, endDay: null },
      { upgradeId: 'cheaperBuilding', officeId: 'o1', level: 1, startDay: 10, endDay: null },
    );
    const card = mountMoney(s);
    expect(rows(card)).toEqual([
      ['Payments received (last 30 days)', '+$50,000'],
      ['Salaries (+10% overtime)', '−$2,640'],
      ['Office rent (1 office)', '−$3,000'],
      ['Software (per shipment)', `−$${softwareBill.toLocaleString('en-US')}`],
      ['Upgrades (monthly costs)', '−$100'],
      ['Net cash flow', `+$${(50_000 - 2_640 - 3_000 - softwareBill - 100).toLocaleString('en-US')} / mo`],
      ['Cash on hand', `$${B.startCash.toLocaleString('en-US')}`],
    ]);
    // The lines add up to the net.
    const [received, salaries, rent, software, upgrades, net] = rows(card).map(([, v]) => amount(v));
    expect(received + salaries + rent + software + upgrades).toBe(net);

    // The year report lists Software and Upgrades with the other costs, and they still add up to the profit.
    const report: YearReport = {
      year: 3, revenue: 600_000, salaries: 120_000, rent: 40_000, software: 7_200, fees: 1_500, hiring: 1_600,
      expansion: 50_000, upgrades: 9_350, profit: 370_350, cashStart: 100_000, cashEnd: 470_350, quotesWon: 40,
      quotesLost: 10, shipmentsDelivered: 35, staffEnd: 8, raises: null,
    };
    render(
      <I18nProvider lang="en">
        <YearReportDialog report={report} onContinue={() => {}} />
      </I18nProvider>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Year 3 report' });
    const value = (label: string) => within(dialog).getByText(label, { selector: 'dt' }).nextElementSibling!.textContent;
    expect(value('Software (subscriptions)')).toBe('−$7,200');
    expect(value('Upgrades (purchases, monthly costs, migration and early-exit fees)')).toBe('−$9,350');
    const money = rows(dialog).slice(0, rows(dialog).findIndex(([label]) => label === 'Profit') + 1);
    expect(money.map(([label]) => label)).toEqual([
      'Payments received',
      'Salaries',
      'Office rent',
      'Late fees',
      'Hiring (job ads and re-rolls)',
      'Expansion (agents and offices)',
      'Software (subscriptions)',
      'Upgrades (purchases, monthly costs, migration and early-exit fees)',
      'Profit',
    ]);
    const figures = money.map(([, v]) => amount(v));
    expect(figures.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(figures.at(-1));
  });

  it('with no software or upgrades, their lines read $0 and the panel keeps its rows', () => {
    const s = company();
    s.offices.push({ ...s.offices[0], id: 'o2', portId: 'SIN', rent: 2000 });
    const card = mountMoney(s);
    expect(rows(card).slice(1, 5)).toEqual([
      ['Salaries', '−$2,400'],
      ['Office rent (2 offices)', '−$6,000'],
      ['Software (per shipment)', '$0'],
      ['Upgrades (monthly costs)', '$0'],
    ]);
  });

  // jsdom can't lay out, so this checks the structure that keeps each row one line; e2e/layout.spec.ts measures it.
  it('with a huge fortune each figure stays whole on one line with fixed-width digits, and the label gives way', () => {
    const s = company();
    s.stats.revenue = [{ day: 40, invoices: 999_999_999, charges: 0 }];
    s.cash = 999_999_999;
    const card = mountMoney(s);
    expect(rows(card)[0]).toEqual(['Payments received (last 30 days)', '+$999,999,999']);
    expect(rows(card).at(-1)).toEqual(['Cash on hand', '$999,999,999']);
    // Only this panel's labels give way; the dialogs' rows may still wrap.
    expect(card).toHaveClass('money-panel');
    for (const row of card.querySelectorAll('.money-row')) {
      // `.num`: the body font's digits, all one width (styles.css, `.game .num`).
      expect(row.querySelector('dd')).toHaveClass('num');
    }
    const rule = (selector: string) => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? '';
    const label = rule('.money-panel .money-row dt');
    for (const decl of ['min-width: 0;', 'overflow: hidden;', 'text-overflow: ellipsis;', 'white-space: nowrap;']) {
      expect(label).toContain(decl);
    }
    const figure = rule('.money-panel .money-row dd');
    expect(figure).toContain('flex: none;');
    expect(rule('.money-row dd')).toContain('white-space: nowrap;');
  });

  it.each<[Lang, string[]]>([
    ['zh-Hant', ['薪資（含加班 +10%）', '辦公室房租（1 間）', '軟體（按票計費）', '升級（每月費用）']],
    ['zh-Hans', ['工资（含加班 +10%）', '办公室房租（1 个）', '软件（按票计费）', '升级（每月费用）']],
  ])('names the cost lines in %s', (lang, labels) => {
    const s = company();
    s.upgrades.push({ upgradeId: 'overtime', officeId: null, level: 1, startDay: 10, endDay: null });
    const card = mountMoney(s, lang);
    expect(rows(card).slice(1, 5).map(([label]) => label)).toEqual(labels);
  });
});
