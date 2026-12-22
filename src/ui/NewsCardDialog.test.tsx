import { render, screen, within } from '@testing-library/react';
import { I18nProvider } from '../i18n/I18nProvider';
import { createGame } from '../rules/newGame';
import type { NewsCard } from '../rules/types';
import markUrl from './brand/gofreight-mark.svg';
import { NewsCardDialog } from './NewsCardDialog';

function mount(card: Extract<NewsCard, { kind: 'launch' | 'away' }>) {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.day = 1800;
  render(
    <I18nProvider lang="en">
      <NewsCardDialog state={s} card={card} autoPause onSee={() => {}} onLater={() => {}} />
    </I18nProvider>,
  );
  return screen.getByRole('dialog');
}

/** The mark in the card's green ribbon. */
const ribbonMark = (dialog: HTMLElement) => dialog.querySelector('.ribbon img') as HTMLImageElement | null;

describe('NewsCardDialog', () => {
  it.each<NewsCard & { kind: 'launch' }>([
    { kind: 'launch', productId: 'gofreightFms', form: 'news', params: {} },
    { kind: 'launch', productId: 'gofreightRms', form: 'agent', params: { agent: 'Quaybristle Cargo', city: 'HAM' } },
    { kind: 'launch', productId: 'gofreightAi', form: 'customer', params: { customer: 'Brightwell Trading' } },
    { kind: 'launch', productId: 'gofreightFms', form: 'tradeShow', params: { city: 'HAM' } },
  ])("a launch card ($form, $productId) shows GoFreight's mark in its ribbon, beside a title that names GoFreight", (card) => {
    const dialog = mount(card);
    const mark = ribbonMark(dialog);
    expect(mark?.getAttribute('src')).toBe(markUrl);
    expect(mark).toHaveAttribute('alt', '');
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent(/^New software: GoFreight /);
  });

  it("the While-you-were-away card shows the mark named GoFreight, as its title doesn't say it", () => {
    const dialog = mount({ kind: 'away', productIds: ['gofreightFms', 'gofreightRms'] });
    const mark = ribbonMark(dialog);
    expect(mark?.getAttribute('src')).toBe(markUrl);
    expect(within(dialog).getByRole('img', { name: 'GoFreight' })).toBe(mark);
  });
});
