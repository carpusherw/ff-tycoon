import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Lang } from '../../i18n';
import { I18nProvider } from '../../i18n/I18nProvider';
import type { NewsCard } from '../../rules/types';
import { EventCardDialog } from './EventCardDialog';

type EventCard = Extract<NewsCard, { kind: 'event' }>;

const STRIKE: EventCard = {
  kind: 'event',
  event: 'strike',
  head: { key: 'ev.strike.head', params: { port: 'RTM' } },
  body: { key: 'card.strike', params: { port: 'RTM', n: 10, days: 8 } },
  you: { key: 'news.you.heading.other', params: { n: 3, port: 'RTM' } },
  tip: false,
};
const FUEL: EventCard = {
  kind: 'event',
  event: 'fuel',
  head: { key: 'ev.fuel.head' },
  body: { key: 'card.fuel', params: { n: 7, days: 60 } },
  you: { key: 'news.you.effects', params: { effects: 'margin:−15%' } },
  tip: true,
};

function mount(card: EventCard | null, { autoPause = true, lang = 'en' as Lang } = {}) {
  const onGotIt = vi.fn();
  render(
    <I18nProvider lang={lang}>
      <EventCardDialog card={card} autoPause={autoPause} onGotIt={onGotIt} />
    </I18nProvider>,
  );
  return onGotIt;
}

describe('EventCardDialog', () => {
  it('draws the headline, the picture, what happens, For you and one Got it', () => {
    const onGotIt = mount(STRIKE);
    const card = screen.getByRole('dialog', { name: 'Dock workers at Rotterdam threaten to strike' });
    expect(card).toHaveAttribute('aria-modal', 'true');
    expect(card.querySelector('svg.event-pic')).toHaveAttribute('aria-hidden', 'true');
    expect(card).toHaveTextContent('News');
    expect(card).toHaveTextContent('Rotterdam');
    expect(card).toHaveTextContent('For you3 of your ships are heading for Rotterdam.');
    expect(card).not.toHaveTextContent('You can let staff go');
    expect(card.querySelector('.launch-clock')).toBeNull();
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['Got it']);
    expect(document.activeElement).toBe(card);
    fireEvent.click(within(card).getByRole('button', { name: 'Got it' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onGotIt).toHaveBeenCalledTimes(2);
  });

  it('the first downturn says where to let staff go, and a running game says it runs', () => {
    mount(FUEL, { autoPause: false });
    const card = screen.getByRole('dialog', { name: 'Fuel prices jump: carriers add a surcharge' });
    expect(card).toHaveTextContent('Margin −15% in every office.');
    expect(card).toHaveTextContent('You can let staff go from their card.');
    expect(card).toHaveTextContent('“Pause for big moments” is off, so the game keeps running.');
  });

  it('speaks the language of the screen', () => {
    mount(FUEL, { lang: 'zh-Hant' });
    const card = screen.getByRole('dialog', { name: '油價飆漲，船公司加收燃油附加費' });
    expect(within(card).getByRole('button', { name: '知道了' })).toBeInTheDocument();
    expect(card).toHaveTextContent('點一下員工，就能在他的資料卡上資遣。');
  });

  it('renders nothing without a card', () => {
    mount(null);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
