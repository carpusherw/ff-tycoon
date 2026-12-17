import { fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { I18nProvider } from '../../i18n/I18nProvider';
import { createGame } from '../../rules/newGame';
import type { GameState } from '../../rules/types';
import { OpenPopoverContext } from '../openPopovers';
import { NewsList } from './NewsList';

/** Day 410 with a strike at Rotterdam coming on day 420 and peak season running since day 400. */
function newsDay(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
  s.day = 410;
  const base = { turnDay: null, twist: null, gate: null, waters: null, ship: null, carrier: null, form: 1, late: null } as const;
  const words = { head: { key: 'ev.peak.head' }, body: { key: 'ev.peak.head' }, you: { key: 'ev.peak.head' } } as const;
  s.events!.live = [
    { ...base, id: 'ev1', event: 'peak', announcedDay: 386, startDay: 400, endDay: 459, portIds: [], shipmentIds: [], card: words },
    { ...base, id: 'ev2', event: 'strike', announcedDay: 410, startDay: 420, endDay: 427, portIds: ['RTM'], shipmentIds: [], card: words },
  ];
  s.events!.news = [
    { day: 410, untilDay: 419, msg: { key: 'ev.strike.head', params: { port: 'RTM' } }, eventId: 'ev2' },
    { day: 400, untilDay: 459, msg: { key: 'news.started', params: { event: 'peak' } }, eventId: 'ev1' },
  ];
  return s;
}

function mount(state: GameState, variant: 'popover' | 'sheet', register = vi.fn(() => () => {})) {
  const onClose = vi.fn();
  const onOpen = vi.fn();
  const tickerRef = createRef<HTMLButtonElement>();
  render(
    <I18nProvider lang="en">
      <OpenPopoverContext.Provider value={register}>
        <button ref={tickerRef} type="button">
          Ticker
        </button>
        <p>Elsewhere</p>
        <NewsList state={state} open variant={variant} tickerRef={tickerRef} onClose={onClose} onOpen={onOpen} />
      </OpenPopoverContext.Provider>
    </I18nProvider>,
  );
  return { onClose, onOpen, register };
}

const rows = (list: HTMLElement) => within(list).getAllByRole('listitem').map((li) => li.textContent);

describe('NewsList', () => {
  it('lists what is coming with its day, and what is happening now with its effect and days left', () => {
    mount(newsDay(), 'popover');
    const list = screen.getByRole('dialog', { name: 'News' });
    expect(within(list).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Coming', 'Now']);
    expect(rows(list)).toEqual([
      'Port strike · RotterdamDay 420 · in 10 days',
      'Peak seasonRequests +30% and margin +15% · 50 days left',
    ]);
  });

  it("on the laptop it's a popover that counts as open and closes with Esc or a click elsewhere", () => {
    const { onClose, register } = mount(newsDay(), 'popover');
    const list = screen.getByRole('dialog', { name: 'News' });
    expect(list).not.toHaveAttribute('aria-modal');
    expect(register).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(list);
    fireEvent.pointerDown(list);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Ticker' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByText('Elsewhere'));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(list, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ticker' }));
  });

  it("on the phone it's a modal bottom sheet that N, Esc and its ✕ close", () => {
    const { onClose } = mount(newsDay(), 'sheet');
    const sheet = screen.getByRole('dialog', { name: 'News' });
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(sheet).toHaveClass('sheet');
    fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it.each(['popover', 'sheet'] as const)(
    "on the %s each row is a button, in the rows' order, that reports its event; a launch's row reports the launch",
    (variant) => {
      const s = newsDay();
      s.events!.news.unshift({ day: 405, untilDay: 414, msg: { key: 'card.news.gofreightFms' }, eventId: null });
      const { onOpen, onClose } = mount(s, variant);
      const list = screen.getByRole('dialog', { name: 'News' });
      expect(rows(list)).toEqual([
        'Port strike · RotterdamDay 420 · in 10 days',
        'Peak seasonRequests +30% and margin +15% · 50 days left',
        'Startup GoFreight launches a cloud FMS.',
      ]);
      const buttons = within(list).getAllByRole('listitem').map((li) => within(li).getByRole('button'));
      expect(buttons.map((b) => b.textContent)).toEqual(rows(list));
      for (const b of buttons) expect(b).toHaveAttribute('type', 'button');
      fireEvent.click(buttons[0]);
      fireEvent.click(buttons[1]);
      fireEvent.click(buttons[2]);
      expect(onOpen.mock.calls).toEqual([['ev2'], ['ev1'], [null]]);
      // Closing it is the screen's: it opens the card as the list goes.
      expect(onClose).not.toHaveBeenCalled();
    },
  );

  it('with nothing to say it reads the quiet line', () => {
    mount(createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true }), 'popover');
    expect(screen.getByRole('dialog', { name: 'News' })).toHaveTextContent('NewsNo news today.');
  });
});
