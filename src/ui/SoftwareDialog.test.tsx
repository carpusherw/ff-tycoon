import { fireEvent, render, screen, within } from '@testing-library/react';
import { createGameStore, type GameStore } from '../app/store';
import { I18nProvider } from '../i18n/I18nProvider';
import type { Lang } from '../i18n';
import { B } from '../rules/balance';
import { nextDayEffects } from '../rules/effects';
import { cashFlowPerMonth } from '../rules/money';
import { createGame } from '../rules/newGame';
import { openSubscription, subscribe } from '../rules/software';
import type { GameState } from '../rules/types';
import { PORTS } from '../rules/world';
import { SoftwareDialog } from './SoftwareDialog';

/** Seed 1 (Normal): GoFreight FMS launches on day 735, RMS on 1062 and AI on 1745. */
function game(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.cash = 100_000;
  return s;
}

function addOffice(s: GameState) {
  s.offices.push({ id: 'o90', portId: 'SIN', regionId: PORTS.SIN.regionId, rent: 3000 });
}

/** Subscribes to `id` on day `day`, leaving the game on that day. */
function boughtOn(s: GameState, day: number, id: Parameters<typeof subscribe>[1]) {
  s.day = day;
  const r = subscribe(s, id);
  if (!r.ok) throw new Error(r.reason);
}

function mount(store: GameStore, lang: Lang = 'en') {
  const onClose = vi.fn();
  render(
    <I18nProvider lang={lang}>
      <SoftwareDialog store={store} open onClose={onClose} />
    </I18nProvider>,
  );
  return { onClose };
}

const list = () => screen.getByRole('dialog', { name: 'Software' });
const item = (name: string) => within(list()).getByRole('listitem', { name });
const row = (dialog: HTMLElement, label: string) => within(dialog).getByText(label).closest('.money-row')!;
const net = (s: GameState) => cashFlowPerMonth(s, nextDayEffects(s)).net;
/** A monthly figure as the screen shows it: "+$1,000 / mo" or "−$1,000 / mo". */
const perMonth = (n: number) => `${n < 0 ? '−' : '+'}$${Math.abs(n).toLocaleString('en-US')} / mo`;

describe('SoftwareDialog', () => {
  it('before GoFreight launches only the three rival products show', () => {
    const s = game();
    s.day = 734;
    mount(createGameStore(s));
    expect(within(list()).getAllByRole('listitem')).toEqual([
      item('Kludgeport 2003'),
      item('Gravalith Suite'),
      item('Mothbinder'),
    ]);
    expect(within(list()).getByRole('heading', { name: 'FMS · one at a time' })).toBeInTheDocument();
    expect(within(list()).getByRole('heading', { name: 'RMS · one at a time' })).toBeInTheDocument();
    expect(within(list()).queryByRole('heading', { name: 'AI' })).not.toBeInTheDocument();
    expect(within(list()).getByText('No software yet: every office runs on spreadsheets.')).toBeInTheDocument();
    // Each product in plain words, with its price per office.
    const kludgeport = item('Kludgeport 2003');
    expect(kludgeport).toHaveTextContent('Cheap and clunky. Around since 2003.');
    expect(kludgeport).toHaveTextContent(`Ops: +${B.software.products.legacyFms.capacityAdd} open tasks per person`);
    expect(kludgeport).toHaveTextContent('Ops 5% slower. From year 4 it goes down now and then.');
    expect(kludgeport).toHaveTextContent('$300 / office / mo');
    expect(kludgeport).toHaveTextContent('Available');
    expect(within(kludgeport).getByRole('button', { name: 'Subscribe' })).toBeEnabled();
  });

  it('GoFreight FMS joins the list on its launch day; GoFreight AI needs a GoFreight parent', () => {
    const s = game();
    s.day = 735;
    const { unmount } = render(
      <I18nProvider lang="en">
        <SoftwareDialog store={createGameStore(s)} open onClose={() => {}} />
      </I18nProvider>,
    );
    expect(item('GoFreight FMS')).toHaveTextContent('$600 / office / mo');
    expect(screen.queryByRole('listitem', { name: 'GoFreight RMS' })).not.toBeInTheDocument();
    unmount();

    const late = game();
    late.day = 1745;
    mount(createGameStore(late));
    const ai = item('GoFreight AI');
    expect(ai).toHaveTextContent('Needs GoFreight FMS or RMS');
    expect(within(ai).getByRole('button', { name: 'Subscribe' })).toBeDisabled();
  });

  it("subscribing to a first FMS shows the monthly bill and the cut-over, and charges nothing up front", () => {
    const s = game();
    addOffice(s);
    s.day = 100;
    const store = createGameStore(s);
    const before = net(s);
    mount(store);
    fireEvent.click(within(item('Gravalith Suite')).getByRole('button', { name: 'Subscribe' }));

    const dialog = screen.getByRole('dialog', { name: 'Subscribe to Gravalith Suite?' });
    expect(row(dialog, 'Every month (2 offices × $900)')).toHaveTextContent('−$1,800 / mo');
    expect(row(dialog, 'Net cash flow')).toHaveTextContent(`${perMonth(before)} → ${perMonth(before - 1800)}`);
    expect(dialog).toHaveTextContent('Cut-over: Operations and Accounting in every office work 20% slower for 14 days.');
    expect(dialog).toHaveTextContent('Spreadsheet overhead ends in every office.');
    expect(dialog).toHaveTextContent('One-year contract, first bill at the month end. Renews on its own on day 460.');
    expect(within(dialog).queryByText('You pay now')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Subscribe' }));
    expect(store.getState().cash).toBe(100_000);
    expect(openSubscription(store.getState(), 'fms')?.productId).toBe('monolithFms');
    expect(net(store.getState())).toBe(before - 1800);
    expect(item('Gravalith Suite')).toHaveTextContent('Cut-over · 14 d left');
    expect(list()).toHaveTextContent('Software: $1,800 / mo for 2 offices ($900 per office)');
  });

  it("the switch confirm lists migration, early exit, this month's double payment, the cut-over and the monthly change, and confirming charges exactly the upfront cost", () => {
    // Review Focus 1: Kludgeport from day 30, switching on day 760 with two offices.
    const s = game();
    addOffice(s);
    boughtOn(s, 30, 'legacyFms');
    s.day = 760;
    const store = createGameStore(s);
    const before = net(s);
    mount(store);
    expect(item('Kludgeport 2003')).toHaveTextContent('Subscribed');
    fireEvent.click(within(item('GoFreight FMS')).getByRole('button', { name: 'Switch' }));

    const dialog = screen.getByRole('dialog', { name: 'Switch to GoFreight FMS?' });
    expect(row(dialog, 'Migration fee (2 offices × $3,000)')).toHaveTextContent('−$6,000');
    expect(row(dialog, 'Early-exit fee for Kludgeport 2003 (half of the fees until day 1110)')).toHaveTextContent('−$3,600');
    expect(row(dialog, 'You pay now')).toHaveTextContent('−$9,600');
    expect(row(dialog, 'Every month (2 offices × $600)')).toHaveTextContent('−$1,200 / mo');
    expect(row(dialog, 'Net cash flow')).toHaveTextContent(`${perMonth(before)} → ${perMonth(before - 600)}`);
    expect(dialog).toHaveTextContent('This month you also pay $600 for Kludgeport 2003.');
    expect(dialog).toHaveTextContent('Cut-over: Operations and Accounting in every office work 20% slower for 21 days.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Switch · $9,600' }));
    const after = store.getState();
    expect(after.cash).toBe(100_000 - 9_600);
    expect(openSubscription(after, 'fms')?.productId).toBe('gofreightFms');
    expect(net(after)).toBe(before - 600);
    // Back on the list, with the new product in its cut-over.
    expect(item('GoFreight FMS')).toHaveTextContent('Cut-over · 21 d left');
    expect(within(item('Kludgeport 2003')).getByRole('button', { name: 'Switch' })).toBeInTheDocument();
  });

  it('an unaffordable switch is disabled and shows the cash on hand', () => {
    const s = game();
    addOffice(s);
    boughtOn(s, 30, 'legacyFms');
    s.day = 760;
    s.cash = 9_599;
    const store = createGameStore(s);
    const before = structuredClone(s);
    mount(store);
    fireEvent.click(within(item('GoFreight FMS')).getByRole('button', { name: 'Switch' }));

    const dialog = screen.getByRole('dialog', { name: 'Switch to GoFreight FMS?' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Not enough cash: you have $9,599.');
    const confirm = within(dialog).getByRole('button', { name: 'Switch · $9,600' });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(store.getState()).toEqual(before);
  });

  it('cancelling GoFreight FMS warns that it ends GoFreight AI', () => {
    const s = game();
    boughtOn(s, 1750, 'gofreightFms');
    boughtOn(s, 1750, 'gofreightAi');
    const store = createGameStore(s);
    const before = net(s);
    mount(store);
    expect(item('GoFreight AI')).toHaveTextContent('Working on: Operations and Accounting');
    fireEvent.click(within(item('GoFreight FMS')).getByRole('button', { name: 'Cancel' }));

    const dialog = screen.getByRole('dialog', { name: 'Cancel GoFreight FMS?' });
    expect(row(dialog, 'Early-exit fee for GoFreight FMS (half of the fees until day 2110)')).toHaveTextContent('−$3,600');
    expect(dialog).toHaveTextContent('Ends GoFreight AI the same day, with no fee of its own.');
    expect(dialog).toHaveTextContent('Back to spreadsheets: spreadsheet overhead returns in every office.');
    expect(dialog).toHaveTextContent('Leaving at the anniversary is free: turn renewal off and it ends on day 2110.');
    expect(row(dialog, 'Net cash flow')).toHaveTextContent(`${perMonth(before)} → ${perMonth(before + 1200)}`);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel it · $3,600' }));
    const after = store.getState();
    expect(after.cash).toBe(100_000 - 3_600);
    expect(openSubscription(after, 'fms')).toBeNull();
    expect(openSubscription(after, 'ai')).toBeNull();
    expect(net(after)).toBe(before + 1200);
  });

  it('cancelling GoFreight FMS with GoFreight RMS kept leaves AI on Sales only, and stops the combo', () => {
    const s = game();
    boughtOn(s, 1750, 'gofreightFms');
    boughtOn(s, 1750, 'gofreightRms');
    boughtOn(s, 1750, 'gofreightAi');
    mount(createGameStore(s));
    expect(list()).toHaveTextContent('GoFreight FMS + RMS together: each shipment earns 6% more, and invoices need 30% less work.');
    fireEvent.click(within(item('GoFreight FMS')).getByRole('button', { name: 'Cancel' }));

    const dialog = screen.getByRole('dialog', { name: 'Cancel GoFreight FMS?' });
    expect(dialog).toHaveTextContent('GoFreight AI keeps working, on Sales only.');
    expect(dialog).toHaveTextContent('The FMS + RMS combo stops.');
    expect(dialog).not.toHaveTextContent('Ends GoFreight AI');
    // Keep it goes back to the list without a change.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(list()).toBeInTheDocument();
  });

  it('renewal off shows the free end day', () => {
    const s = game();
    boughtOn(s, 30, 'legacyFms');
    s.day = 100;
    const store = createGameStore(s);
    mount(store);
    const kludgeport = () => item('Kludgeport 2003');
    expect(kludgeport()).toHaveTextContent('Contract anniversary: day 390. Renews on its own.');
    fireEvent.click(within(kludgeport()).getByRole('switch', { name: 'Renews' }));

    const dialog = screen.getByRole('dialog', { name: 'Turn off renewal for Kludgeport 2003?' });
    expect(dialog).toHaveTextContent('Kludgeport 2003 keeps working and billing until day 390, its contract anniversary, then ends free.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn off' }));
    expect(openSubscription(store.getState(), 'fms')?.endDay).toBe(390);
    expect(store.getState().cash).toBe(100_000);
    expect(kludgeport()).toHaveTextContent('Renewal off: ends free on day 390.');
    expect(within(kludgeport()).getByRole('switch', { name: 'Renews' })).toHaveAttribute('aria-checked', 'false');

    // Turning it back on needs no confirm.
    fireEvent.click(within(kludgeport()).getByRole('switch', { name: 'Renews' }));
    expect(openSubscription(store.getState(), 'fms')?.endDay).toBeNull();
    expect(kludgeport()).toHaveTextContent('Contract anniversary: day 390. Renews on its own.');
  });

  it('Escape in a confirm step goes back to the list; Escape on the list closes', () => {
    const s = game();
    s.day = 100;
    const { onClose } = mount(createGameStore(s));
    fireEvent.click(within(item('Mothbinder')).getByRole('button', { name: 'Subscribe' }));
    const dialog = screen.getByRole('dialog', { name: 'Subscribe to Mothbinder?' });
    expect(dialog).toHaveTextContent('Cut-over: Sales in every office works 20% slower for 14 days.');
    expect(dialog).not.toHaveTextContent('Spreadsheet overhead');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(list()).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it.each<[Lang, string, string]>([
    ['zh-Hant', '軟體', '每間辦公室 $300 / 月'],
    ['zh-Hans', '软件', '每个办公室每月 $300'],
  ])('speaks %s', (lang, title, price) => {
    const s = game();
    s.day = 100;
    mount(createGameStore(s), lang);
    const dialog = screen.getByRole('dialog', { name: title });
    expect(within(dialog).getByRole('listitem', { name: 'Kludgeport 2003' })).toHaveTextContent(price);
  });
});
