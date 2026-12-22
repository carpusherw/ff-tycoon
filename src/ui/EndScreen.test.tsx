import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Lang } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import { newId } from '../rules/ids';
import { createGame } from '../rules/newGame';
import type { GameState, YearReport } from '../rules/types';
import logoUrl from './brand/gofreight-logo.svg';
import logoWhiteUrl from './brand/gofreight-logo-white.svg';
import { EndScreen } from './EndScreen';

const REPORT: YearReport = {
  year: 10,
  revenue: 52_000,
  salaries: 18_000,
  rent: 12_000,
  software: 0,
  fees: 1_500,
  hiring: 1_200,
  expansion: 0,
  upgrades: 0,
  profit: 19_300,
  cashStart: 190_700,
  cashEnd: 210_000,
  quotesWon: 30,
  quotesLost: 10,
  shipmentsDelivered: 25,
  staffEnd: 4,
  raises: null,
};

/** A new game (1 office + 2 agents = $60,000 network) that ended on `day`, with one active customer who paid $45,000. */
function endedGame(reason: 'completed' | 'bankrupt', day: number, cash: number): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.day = day;
  s.cash = cash;
  s.customers.push({
    id: newId(s, 'c'),
    name: 'Test Co',
    officeId: s.offices[0].id,
    status: 'active',
  });
  s.stats.revenue.push({ day: day - 10, invoices: 45_000, charges: 0 });
  s.ended = { reason, day };
  return s;
}

function mount(state: GameState, lang: Lang = 'en') {
  const onPlayAgain = vi.fn();
  render(
    <I18nProvider lang={lang}>
      <EndScreen state={state} onPlayAgain={onPlayAgain} />
    </I18nProvider>,
  );
  return { onPlayAgain };
}

/** The text of the <dd> paired with the <dt> labelled `label`. */
function valueOf(label: string): string | null | undefined {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
}

describe('EndScreen', () => {
  it('completed run shows the value breakdown and the demo link', async () => {
    const { onPlayAgain } = mount(endedGame('completed', 3600, 210_000));

    expect(screen.getByRole('heading', { level: 1, name: 'Ten years in business!' })).toBeInTheDocument();
    expect(valueOf('Cash')).toBe('$210,000');
    expect(valueOf('Network')).toBe('$60,000');
    expect(valueOf('Customer book')).toBe('$45,000');
    expect(valueOf('Company value')).toBe('$315,000');
    expect(screen.getByText('Normal')).toBeInTheDocument();
    expect(screen.queryByText(/fell in year/)).not.toBeInTheDocument();

    expect(screen.getByText('Real forwarders run on GoFreight. See it for real.')).toBeInTheDocument();
    expect(screen.queryByText('See what would have kept you afloat.')).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Book a demo with GoFreight' });
    expect(link).toHaveAttribute('href', 'https://gofreight.com/get-demo?utm_campaign=62635067-ff-tycoon-launch&utm_source=ff-tycoon&utm_medium=game&utm_content=end-screen');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('rel')).toContain('noreferrer');

    await userEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(onPlayAgain).toHaveBeenCalledOnce();
  });

  it.each<[Lang, string]>([
    ['zh-Hant', '版圖'],
    ['zh-Hans', '版图'],
  ])('the network line of the company value reads %s', (lang, label) => {
    mount(endedGame('completed', 3600, 210_000), lang);
    expect(valueOf(label)).toBe('$60,000');
  });

  it('bankrupt run shows the bankrupt line and year', () => {
    // Day 420 is the last day of month 14, inside year 2.
    mount(endedGame('bankrupt', 420, -1_500));

    expect(screen.getByRole('heading', { level: 1, name: 'Your company went bankrupt' })).toBeInTheDocument();
    expect(screen.getByText('The company fell in year 2.')).toBeInTheDocument();
    expect(screen.getByText('See what would have kept you afloat.')).toBeInTheDocument();
    expect(screen.queryByText('Real forwarders run on GoFreight. See it for real.')).not.toBeInTheDocument();
    expect(valueOf('Cash')).toBe('-$1,500');
    expect(valueOf('Company value')).toBe('$103,500');
    expect(screen.getByRole('link', { name: 'Book a demo with GoFreight' })).toHaveAttribute(
      'href',
      'https://gofreight.com/get-demo?utm_campaign=62635067-ff-tycoon-launch&utm_source=ff-tycoon&utm_medium=game&utm_content=end-screen',
    );
  });

  it.each<['completed' | 'bankrupt', number, string]>([
    ['completed', 3600, 'Real forwarders run on GoFreight. See it for real.'],
    ['bankrupt', 420, 'See what would have kept you afloat.'],
  ])("the demo box shows GoFreight's logo above its line (%s)", (reason, day, line) => {
    mount(endedGame(reason, day, 1_000));
    const demo = screen.getByRole('link', { name: 'Book a demo with GoFreight' }).closest('.demo') as HTMLElement;
    const logo = within(demo).getByRole('img', { name: 'GoFreight' });
    expect(logo.compareDocumentPosition(within(demo).getByText(line)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The colour file for the light theme's panel, the white one for the dark theme's.
    expect([...logo.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([logoUrl, logoWhiteUrl]);
  });

  it("a completed run shows its final year's report", () => {
    const s = endedGame('completed', 3600, 210_000);
    s.yearReports.push({ ...REPORT, year: 9, profit: 1 }, REPORT);
    mount(s);

    const section = screen.getByRole('region', { name: 'Your final year (year 10)' });
    const row = (label: string) => within(section).getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(row('Payments received')).toBe('+$52,000');
    expect(row('Costs')).toBe('−$32,700');
    expect(row('Profit')).toBe('+$19,300');
    expect(within(section).getByText('Profit', { selector: 'dt' }).parentElement).toHaveClass('is-good');
    expect(row('Cash (start → end)')).toBe('$190,700 → $210,000');
    expect(row('Quotes won / lost')).toBe('30 / 10');
    expect(row('Shipments delivered')).toBe('25');
    expect(row('Staff at year end')).toBe('4');
  });

  it("the final year's report shows what expanding cost, apart from the other costs", () => {
    const s = endedGame('completed', 3600, 210_000);
    s.yearReports.push({ ...REPORT, expansion: 55_000, profit: -35_700 });
    mount(s);
    const section = screen.getByRole('region', { name: 'Your final year (year 10)' });
    const row = (label: string) => within(section).getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(row('Expansion (agents and offices)')).toBe('−$55,000');
    expect(row('Costs')).toBe('−$32,700');
    expect(row('Profit')).toBe('−$35,700');
  });

  it("the final year's report shows Software and Upgrades, and its money rows still add up to the profit", () => {
    const s = endedGame('completed', 3600, 210_000);
    s.yearReports.push({ ...REPORT, software: 7_200, upgrades: 4_800, profit: 7_300 });
    mount(s);
    const section = screen.getByRole('region', { name: 'Your final year (year 10)' });
    const rows = [...section.querySelectorAll('.money-row')].map((r) => [r.querySelector('dt')!.textContent, r.querySelector('dd')!.textContent]);
    const money = rows.slice(0, rows.findIndex(([label]) => label === 'Profit') + 1);
    expect(money).toEqual([
      ['Payments received', '+$52,000'],
      ['Costs', '−$32,700'],
      ['Expansion (agents and offices)', '−$0'],
      ['Software (subscriptions)', '−$7,200'],
      ['Upgrades (purchases, monthly costs, migration and early-exit fees)', '−$4,800'],
      ['Profit', '+$7,300'],
    ]);
    const figure = (v: string | null) => (v!.startsWith('−') ? -1 : 1) * Number(v!.replace(/[^\d]/g, ''));
    const figures = money.map(([, v]) => figure(v));
    expect(figures.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(figures.at(-1));
  });

  it('a loss in the final year is marked bad', () => {
    const s = endedGame('bankrupt', 360, -1);
    s.yearReports.push({ ...REPORT, year: 1, profit: -2_500 });
    mount(s);
    const section = screen.getByRole('region', { name: 'Your final year (year 1)' });
    const profit = within(section).getByText('Profit', { selector: 'dt' });
    expect(profit.nextElementSibling?.textContent).toBe('−$2,500');
    expect(profit.parentElement).toHaveClass('is-bad');
  });

  it("no final-year section without that year's report", () => {
    mount(endedGame('completed', 3600, 210_000));
    expect(screen.queryByRole('region', { name: /year \(year/ })).not.toBeInTheDocument();
  });

  it('a bankruptcy mid-year shows the last full year instead', () => {
    // Day 420 is inside year 2; the last report is year 1's.
    const s = endedGame('bankrupt', 420, -1_500);
    s.yearReports.push({ ...REPORT, year: 1, cashStart: 60_000, cashEnd: 79_300 });
    mount(s);

    expect(screen.queryByRole('region', { name: /final year/ })).not.toBeInTheDocument();
    const section = screen.getByRole('region', { name: 'Your last full year (year 1)' });
    const row = (label: string) => within(section).getByText(label, { selector: 'dt' }).nextElementSibling?.textContent;
    expect(row('Payments received')).toBe('+$52,000');
    expect(row('Costs')).toBe('−$32,700');
    expect(row('Profit')).toBe('+$19,300');
    expect(row('Cash (start → end)')).toBe('$60,000 → $79,300');
    expect(row('Quotes won / lost')).toBe('30 / 10');
    expect(row('Shipments delivered')).toBe('25');
    expect(row('Staff at year end')).toBe('4');
  });

  it('a bankruptcy with no year reported shows no recap', () => {
    mount(endedGame('bankrupt', 120, -1_500));
    expect(screen.queryByRole('region', { name: /year \(year/ })).not.toBeInTheDocument();
  });

  it('a bankruptcy on the last day of a year counts in that year', () => {
    mount(endedGame('bankrupt', 360, -1));
    expect(screen.getByText('The company fell in year 1.')).toBeInTheDocument();
  });
});
