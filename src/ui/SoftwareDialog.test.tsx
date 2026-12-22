import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createGameStore, type GameStore } from '../app/store';
import { I18nProvider } from '../i18n/I18nProvider';
import type { Lang } from '../i18n';
import { B } from '../rules/balance';
import { recordDelivery } from '../rules/chain';
import { nextDayEffects } from '../rules/effects';
import { cashFlowPerMonth } from '../rules/money';
import { createGame } from '../rules/newGame';
import { openSubscription, subscribe } from '../rules/software';
import type { GameState } from '../rules/types';
import { PORTS } from '../rules/world';
import markUrl from './brand/gofreight-mark.svg';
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

/** Records `sold` of the company's own shipments and `handled` agents' shipments as delivered on day `day`. */
function deliver(s: GameState, day: number, sold: number, handled = 0) {
  const today = s.day;
  s.day = day;
  for (let i = 0; i < sold; i++) recordDelivery(s, 'sale');
  for (let i = 0; i < handled; i++) recordDelivery(s, 'handling');
  s.day = today;
}

/** `n` won shipments at sea sold by `officeId`: `n` active shipments there for spreadsheet overhead. */
function busy(s: GameState, officeId: string, n: number) {
  for (let i = 0; i < n; i++) {
    s.shipments.push({
      id: `s8${officeId}${i}`,
      kind: 'sale',
      customerId: null,
      sellingOfficeId: officeId,
      direction: 'export',
      fromPortId: 'TPE',
      toPortId: 'LAX',
      origin: { kind: 'office', officeId },
      destination: { kind: 'agent', agentId: s.agents[0].id },
      status: 'atSea',
      margin: 1000,
      agentShare: 250,
      localCharges: 0,
      chargesPaid: false,
      departDay: null,
      arriveDay: null,
      agentReadyDay: null,
      arrived: false,
      paid: false,
      arrivalDone: false, voyage: null, readyDay: null,
    });
  }
}
/** Active shipments for +15% overhead (half of the full), and for the full +30%. */
const HALF = B.overhead.free + (B.overhead.full - B.overhead.free) / 2;
const FULL = B.overhead.full;

const P = B.software.products;
const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
/** Half of `months` months of `monthly`, rounded: the early-exit fee. */
const exitOf = (months: number, monthly: number) => Math.round(B.software.earlyExitShare * months * monthly);
const BILL_NOTE =
  'Billed at each month end on the shipments delivered that month. An RMS counts only the shipments you sold.';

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
    expect(within(list()).getByText(BILL_NOTE)).toBeInTheDocument();
    // Each product in plain words, with its price per shipment; nothing delivered yet, so no monthly figure.
    const kludgeport = item('Kludgeport 2003');
    expect(kludgeport).toHaveTextContent('Cheap and clunky. Around since 2003.');
    expect(kludgeport).toHaveTextContent(`Ops: +${P.legacyFms.capacityAdd} open tasks per person`);
    expect(kludgeport).toHaveTextContent('Ops 5% slower. From year 4 it goes down now and then.');
    expect(kludgeport).toHaveTextContent(`${usd(P.legacyFms.price)} / shipment`);
    expect(kludgeport).not.toHaveTextContent('/ mo now');
    expect(kludgeport).toHaveTextContent('Available');
    expect(within(kludgeport).getByRole('button', { name: 'Subscribe' })).toBeEnabled();
  });

  it("once shipments were delivered, each product shows what it would cost a month now; an RMS counts only the sold", () => {
    const s = game();
    deliver(s, 90, 6, 4);
    s.day = 100;
    mount(createGameStore(s));
    expect(item('Kludgeport 2003')).toHaveTextContent(
      `${usd(P.legacyFms.price)} / shipment · about ${usd(P.legacyFms.price * 10)} / mo now`,
    );
    expect(item('Mothbinder')).toHaveTextContent(
      `${usd(P.rateBinderRms.price)} / shipment · about ${usd(P.rateBinderRms.price * 6)} / mo now`,
    );
  });

  it('GoFreight FMS joins the list on its launch day; GoFreight AI needs a GoFreight parent', () => {
    const s = game();
    s.day = 735;
    const { unmount } = render(
      <I18nProvider lang="en">
        <SoftwareDialog store={createGameStore(s)} open onClose={() => {}} />
      </I18nProvider>,
    );
    expect(item('GoFreight FMS')).toHaveTextContent(`${usd(P.gofreightFms.price)} / shipment`);
    expect(screen.queryByRole('listitem', { name: 'GoFreight RMS' })).not.toBeInTheDocument();
    unmount();

    const late = game();
    late.day = 1745;
    mount(createGameStore(late));
    const ai = item('GoFreight AI');
    expect(ai).toHaveTextContent('Needs GoFreight FMS or RMS');
    expect(within(ai).getByRole('button', { name: 'Subscribe' })).toBeDisabled();
  });

  it("GoFreight's products carry its mark beside the name; rivals carry none", () => {
    const s = game();
    s.day = 1745;
    mount(createGameStore(s));
    for (const name of ['GoFreight FMS', 'GoFreight RMS', 'GoFreight AI']) {
      const heading = within(item(name)).getByRole('heading', { level: 4 });
      const mark = heading.querySelector('img') as HTMLImageElement;
      expect(mark.getAttribute('src')).toBe(markUrl);
      // The name beside it already says GoFreight, so the mark is decorative.
      expect(mark).toHaveAttribute('alt', '');
      expect(item(name)).toBe(screen.getByRole('listitem', { name }));
    }
    for (const name of ['Kludgeport 2003', 'Gravalith Suite', 'Mothbinder']) {
      expect(item(name).querySelector('img')).toBeNull();
    }
  });

  it.each<[Lang, string]>([
    ['en', 'Ops tasks need {w}% less work. Ops and Accounting: +{n} open tasks per person (invoices come from shipment data)'],
    ['zh-Hant', 'OP 任務的工作量少 {w}%。OP 與會計：每人容量 +{n}（帳單直接從貨件資料產生）'],
    ['zh-Hans', '操作任务的工作量少 {w}%。操作与财务：每人容量 +{n}（账单直接从货件数据生成）'],
  ])("GoFreight FMS's card says how much less work Ops tasks need (%s)", (lang, good) => {
    const s = game();
    s.day = 735;
    mount(createGameStore(s), lang);
    const w = Math.round((1 - P.gofreightFms.opsWorkloadMul) * 100);
    expect(screen.getByRole('listitem', { name: 'GoFreight FMS' }))
      .toHaveTextContent(good.replace('{w}', String(w)).replace('{n}', String(P.gofreightFms.capacityAdd)));
  });

  it("subscribing to a first FMS shows the monthly bill and the cut-over, and charges nothing up front", () => {
    const s = game();
    addOffice(s);
    deliver(s, 90, 6, 4);
    s.day = 100;
    const store = createGameStore(s);
    const before = net(s);
    const monthly = P.monolithFms.price * 10;
    mount(store);
    fireEvent.click(within(item('Gravalith Suite')).getByRole('button', { name: 'Subscribe' }));

    const dialog = screen.getByRole('dialog', { name: 'Subscribe to Gravalith Suite?' });
    // The last 30 days' shipments × the price, whatever the number of offices.
    expect(row(dialog, `Every month (about 10 shipments × ${usd(P.monolithFms.price)})`))
      .toHaveTextContent(`−${usd(monthly)} / mo`);
    expect(row(dialog, 'Net cash flow')).toHaveTextContent(`${perMonth(before)} → ${perMonth(before - monthly)}`);
    expect(dialog).toHaveTextContent('Cut-over: Operations and Accounting in every office work 20% slower for 14 days.');
    expect(dialog).toHaveTextContent('Spreadsheet overhead ends in every office.');
    expect(dialog).toHaveTextContent('One-year contract, first bill at the month end. Renews on its own on day 460.');
    expect(within(dialog).queryByText('You pay now')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Subscribe' }));
    expect(store.getState().cash).toBe(100_000);
    expect(openSubscription(store.getState(), 'fms')?.productId).toBe('monolithFms');
    expect(net(store.getState())).toBe(before - monthly);
    expect(item('Gravalith Suite')).toHaveTextContent('Cut-over · 14 d left');
    expect(within(list()).getByText(`Software: about ${usd(monthly)} / mo at the last 30 days' shipments`))
      .toHaveClass('sw-total');
    expect(within(list()).getByText(BILL_NOTE)).toBeInTheDocument();
  });

  it('with one shipment in the last 30 days the monthly row says shipment', () => {
    const s = game();
    deliver(s, 90, 1);
    s.day = 100;
    mount(createGameStore(s));
    fireEvent.click(within(item('Mothbinder')).getByRole('button', { name: 'Subscribe' }));
    const dialog = screen.getByRole('dialog', { name: 'Subscribe to Mothbinder?' });
    expect(row(dialog, `Every month (about 1 shipment × ${usd(P.rateBinderRms.price)})`))
      .toHaveTextContent(`−${usd(P.rateBinderRms.price)} / mo`);
  });

  it("the switch confirm lists migration, early exit, this month's double payment, the cut-over and the monthly change, and confirming charges exactly the upfront cost", () => {
    // Review Focus 1: Kludgeport from day 30, switching on day 760 with two offices.
    const s = game();
    addOffice(s);
    boughtOn(s, 30, 'legacyFms');
    deliver(s, 755, 10, 4);
    s.day = 760;
    const store = createGameStore(s);
    const before = net(s);
    mount(store);
    expect(item('Kludgeport 2003')).toHaveTextContent('Subscribed');
    fireEvent.click(within(item('GoFreight FMS')).getByRole('button', { name: 'Switch' }));

    // 14 shipments in the last 30 days; 12 months left in Kludgeport's year; the migration fee is per office.
    const migration = 2 * B.software.migrationFeePerOffice;
    const exit = exitOf(12, P.legacyFms.price * 14);
    const change = (P.gofreightFms.price - P.legacyFms.price) * 14;
    const dialog = screen.getByRole('dialog', { name: 'Switch to GoFreight FMS?' });
    expect(row(dialog, `Migration fee (2 offices × ${usd(B.software.migrationFeePerOffice)})`))
      .toHaveTextContent(`−${usd(migration)}`);
    expect(row(dialog,
      "Early-exit fee for Kludgeport 2003 (half of its bills until day 1110, at the last 30 days' shipments)"))
      .toHaveTextContent(`−${usd(exit)}`);
    expect(row(dialog, 'You pay now')).toHaveTextContent(`−${usd(migration + exit)}`);
    expect(row(dialog, `Every month (about 14 shipments × ${usd(P.gofreightFms.price)})`))
      .toHaveTextContent(`−${usd(P.gofreightFms.price * 14)} / mo`);
    expect(row(dialog, 'Net cash flow')).toHaveTextContent(`${perMonth(before)} → ${perMonth(before - change)}`);
    expect(dialog).toHaveTextContent(`This month end also bills Kludgeport 2003: about ${usd(P.legacyFms.price * 14)}.`);
    expect(dialog).toHaveTextContent('Cut-over: Operations and Accounting in every office work 20% slower for 21 days.');

    fireEvent.click(within(dialog).getByRole('button', { name: `Switch · ${usd(migration + exit)}` }));
    const after = store.getState();
    expect(after.cash).toBe(100_000 - migration - exit);
    expect(openSubscription(after, 'fms')?.productId).toBe('gofreightFms');
    expect(net(after)).toBe(before - change);
    // Back on the list, with the new product in its cut-over.
    expect(item('GoFreight FMS')).toHaveTextContent('Cut-over · 21 d left');
    expect(within(item('Kludgeport 2003')).getByRole('button', { name: 'Switch' })).toBeInTheDocument();
  });

  it('an unaffordable switch is disabled and shows the cash on hand', () => {
    const s = game();
    addOffice(s);
    boughtOn(s, 30, 'legacyFms');
    deliver(s, 755, 10, 4);
    s.day = 760;
    const upfront = 2 * B.software.migrationFeePerOffice + exitOf(12, P.legacyFms.price * 14);
    s.cash = upfront - 1;
    const store = createGameStore(s);
    const before = structuredClone(s);
    mount(store);
    fireEvent.click(within(item('GoFreight FMS')).getByRole('button', { name: 'Switch' }));

    const dialog = screen.getByRole('dialog', { name: 'Switch to GoFreight FMS?' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(`Not enough cash: you have ${usd(upfront - 1)}.`);
    const confirm = within(dialog).getByRole('button', { name: `Switch · ${usd(upfront)}` });
    expect(confirm).toBeDisabled();
    fireEvent.click(confirm);
    expect(store.getState()).toEqual(before);
  });

  it('cancelling GoFreight FMS warns that it ends GoFreight AI', () => {
    const s = game();
    boughtOn(s, 1750, 'gofreightFms');
    boughtOn(s, 1750, 'gofreightAi');
    deliver(s, 1745, 6, 4);
    const store = createGameStore(s);
    const before = net(s);
    mount(store);
    expect(item('GoFreight AI')).toHaveTextContent('Working on: Operations and Accounting');
    fireEvent.click(within(item('GoFreight FMS')).getByRole('button', { name: 'Cancel' }));

    // A whole contract year left, at the last 30 days' 10 shipments; AI's bill goes with it.
    const exit = exitOf(12, P.gofreightFms.price * 10);
    const freed = (P.gofreightFms.price + P.gofreightAi.price) * 10;
    const dialog = screen.getByRole('dialog', { name: 'Cancel GoFreight FMS?' });
    expect(row(dialog,
      "Early-exit fee for GoFreight FMS (half of its bills until day 2110, at the last 30 days' shipments)"))
      .toHaveTextContent(`−${usd(exit)}`);
    expect(dialog).toHaveTextContent('Ends GoFreight AI the same day, with no fee of its own.');
    expect(dialog).toHaveTextContent('Back to spreadsheets: spreadsheet overhead returns in every office.');
    expect(dialog).toHaveTextContent('Leaving at the anniversary is free: turn renewal off and it ends on day 2110.');
    expect(row(dialog, 'Net cash flow')).toHaveTextContent(`${perMonth(before)} → ${perMonth(before + freed)}`);

    fireEvent.click(within(dialog).getByRole('button', { name: `Cancel it · ${usd(exit)}` }));
    const after = store.getState();
    expect(after.cash).toBe(100_000 - exit);
    expect(openSubscription(after, 'fms')).toBeNull();
    expect(openSubscription(after, 'ai')).toBeNull();
    expect(net(after)).toBe(before + freed);
  });

  it('cancelling GoFreight FMS with GoFreight RMS kept leaves AI on Sales only, and stops the combo', () => {
    const s = game();
    boughtOn(s, 1750, 'gofreightFms');
    boughtOn(s, 1750, 'gofreightRms');
    boughtOn(s, 1750, 'gofreightAi');
    mount(createGameStore(s));
    const { marginMul, invoiceWorkloadMul } = B.software.combo;
    expect(list()).toHaveTextContent(
      `GoFreight FMS + RMS together: each shipment earns ${Math.round((marginMul - 1) * 100)}% more, and invoices ` +
        `need ${Math.round((1 - invoiceWorkloadMul) * 100)}% less work.`,
    );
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

  describe('the spreadsheet overhead line', () => {
    const hint = () => within(list()).queryByText(/^Any FMS ends spreadsheet overhead/);

    it('without an FMS it names the office with the most overhead, above the FMS section', () => {
      const s = game();
      s.day = 100;
      addOffice(s);
      busy(s, 'o1', HALF);
      busy(s, 'o90', FULL);
      mount(createGameStore(s));
      expect(hint()).toHaveTextContent('Any FMS ends spreadsheet overhead (now +30% in Singapore).');
      // Near the top: directly above the FMS section.
      const fms = within(list()).getByRole('heading', { name: 'FMS · one at a time' }).closest('section')!;
      expect(hint()!.nextElementSibling).toBe(fms);
    });

    it.each([
      ['the same overhead', HALF],
      ['a little more that shows as the same percentage', HALF + 1],
    ])('a tie names the first office: Singapore with %s', (_, singapore) => {
      const s = game();
      s.day = 100;
      addOffice(s);
      busy(s, 'o1', HALF);
      busy(s, 'o90', singapore);
      mount(createGameStore(s));
      expect(hint()).toHaveTextContent('Any FMS ends spreadsheet overhead (now +15% in Taipei).');
    });

    it('shows with an RMS but no FMS', () => {
      const s = game();
      boughtOn(s, 10, 'rateBinderRms');
      s.day = 100;
      busy(s, 'o1', HALF);
      mount(createGameStore(s));
      expect(hint()).toHaveTextContent('Any FMS ends spreadsheet overhead (now +15% in Taipei).');
    });

    it('is gone once an FMS acts, from the day it is bought, with the tag', () => {
      const s = game();
      boughtOn(s, 10, 'legacyFms');
      s.day = 100;
      busy(s, 'o1', FULL);
      mount(createGameStore(s));
      expect(hint()).not.toBeInTheDocument();
      cleanup();

      // Bought today: it acts from the next played day, the day the tag already reads.
      const today = game();
      busy(today, 'o1', FULL);
      boughtOn(today, 100, 'legacyFms');
      mount(createGameStore(today));
      expect(hint()).not.toBeInTheDocument();
    });

    it('is absent while no office reaches the overhead the tag shows', () => {
      const s = game();
      s.day = 100;
      addOffice(s);
      busy(s, 'o1', B.overhead.free + 1);
      mount(createGameStore(s));
      expect(within(list()).getByText('No software yet: every office runs on spreadsheets.')).toBeInTheDocument();
      expect(hint()).not.toBeInTheDocument();
    });

    it.each<[Lang, string, string]>([
      ['zh-Hant', '軟體', '導入任何一套 FMS 都能消除維護試算表的隱形成本（目前台北 +15%）。'],
      ['zh-Hans', '软件', '用上任何一套 FMS 都能消除维护电子表格的隐性成本（目前台北 +15%）。'],
    ])('speaks %s', (lang, title, text) => {
      const s = game();
      s.day = 100;
      busy(s, 'o1', HALF);
      mount(createGameStore(s), lang);
      expect(screen.getByRole('dialog', { name: title })).toHaveTextContent(text);
    });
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

  it.each<[Lang, string, string, string, string]>([
    ['zh-Hant', '軟體', '每票 {price} · 目前約每月 {amount}', '軟體：依近 30 天的票數，約每月 {amount}',
      '每月底依當月送達的票數計費。RMS 只算自己接的貨，不算指定貨。'],
    ['zh-Hans', '软件', '每票 {price} · 目前约每月 {amount}', '软件：按近 30 天的票数，约每月 {amount}',
      '每月底按当月送达的票数计费。RMS 只算自己接的货，不算指定货。'],
  ])('speaks %s', (lang, title, price, total, note) => {
    const s = game();
    boughtOn(s, 10, 'legacyFms');
    deliver(s, 90, 6, 4);
    s.day = 100;
    mount(createGameStore(s), lang);
    const amount = usd(P.legacyFms.price * 10);
    const dialog = screen.getByRole('dialog', { name: title });
    expect(within(dialog).getByRole('listitem', { name: 'Kludgeport 2003' }))
      .toHaveTextContent(price.replace('{price}', usd(P.legacyFms.price)).replace('{amount}', amount));
    expect(dialog).toHaveTextContent(total.replace('{amount}', amount));
    expect(dialog).toHaveTextContent(note);
  });
});
