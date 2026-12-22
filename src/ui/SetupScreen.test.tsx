import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Lang } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import { SetupScreen, type SetupScreenProps } from './SetupScreen';

function mount(opts: { hasSave?: boolean; lang?: Lang; tutorial?: boolean } = {}) {
  const onContinue = vi.fn();
  const onNewGame = vi.fn();
  const onTutorialChange = vi.fn();
  render(
    <I18nProvider lang={opts.lang ?? 'en'}>
      <SetupScreen
        hasSave={opts.hasSave ?? false}
        tutorial={opts.tutorial ?? false}
        onTutorialChange={onTutorialChange}
        onContinue={onContinue}
        onNewGame={onNewGame}
      />
    </I18nProvider>,
  );
  return { onContinue, onNewGame, onTutorialChange };
}

/** jsdom lets content inside `inert` take focus; a browser doesn't. Makes `focus()` a no-op there, as in a browser. */
function enforceInert() {
  const focus = HTMLElement.prototype.focus;
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
    if (!this.closest('[inert]')) focus.call(this, options);
  });
}

/** The tutorial checkbox's props, for tests about something else. */
const noTutorial = { tutorial: false, onTutorialChange: () => {} };

afterEach(() => vi.restoreAllMocks());

describe('SetupScreen', () => {
  it("starting a game from Taipei calls onNewGame('TPE')", async () => {
    const { onNewGame } = mount();
    expect(screen.getByRole('heading', { level: 1, name: 'Start your forwarding company' })).toBeInTheDocument();
    for (const city of ['Taipei', 'Shanghai', 'Singapore', 'Los Angeles', 'Rotterdam']) {
      expect(screen.getByRole('button', { name: city })).toBeInTheDocument();
    }

    await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
    expect(onNewGame).toHaveBeenCalledExactlyOnceWith('TPE');
  });

  it('the tutorial checkbox sits above the cities and reports changes', async () => {
    const { onTutorialChange } = mount({ tutorial: true });
    const box = screen.getByRole('checkbox', { name: 'Show me around (tutorial)' });
    expect(box).toBeChecked();
    const cities = screen.getByRole('heading', { level: 2, name: 'Pick the city for your first office.' });
    expect(box.compareDocumentPosition(cities) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(box.compareDocumentPosition(screen.getByRole('button', { name: 'Taipei' })) & Node.DOCUMENT_POSITION_FOLLOWING)
      .toBeTruthy();

    await userEvent.click(box);
    expect(onTutorialChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each<[Lang, string]>([
    ['zh-Hant', '帶我認識一下（新手教學）'],
    ['zh-Hans', '带我熟悉一下（新手教程）'],
  ])('the tutorial checkbox in %s', (lang, label) => {
    mount({ lang, tutorial: false });
    expect(screen.getByRole('checkbox', { name: label })).not.toBeChecked();
  });

  it('Continue only shows with a save', async () => {
    const { unmount } = render(
      <I18nProvider lang="en">
        <SetupScreen hasSave={false} tutorial={false} onTutorialChange={() => {}} onContinue={() => {}} onNewGame={() => {}} />
      </I18nProvider>,
    );
    expect(screen.queryByRole('button', { name: /continue/i })).not.toBeInTheDocument();
    unmount();

    const { onContinue, onNewGame } = mount({ hasSave: true });
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(onContinue).toHaveBeenCalledOnce();
    expect(onNewGame).not.toHaveBeenCalled();
  });

  it.each<[Lang, NonNullable<SetupScreenProps['loadFailed']>, string]>([
    ['en', 'backedUp', "We couldn't load your saved game, so we kept a backup and you can start fresh."],
    ['en', 'notBackedUp', "We couldn't load your saved game. You can start fresh."],
    ['zh-Hant', 'backedUp', '無法載入你的存檔，我們已保留一份備份，你可以重新開始。'],
    ['zh-Hant', 'notBackedUp', '無法載入你的存檔，你可以重新開始。'],
    ['zh-Hans', 'backedUp', '无法加载你的存档，我们已保留一份备份，你可以重新开始。'],
    ['zh-Hans', 'notBackedUp', '无法加载你的存档，你可以重新开始。'],
  ])('a save that could not be loaded shows a one-line notice (%s, %s)', (lang, loadFailed, text) => {
    render(
      <I18nProvider lang={lang}>
        <SetupScreen hasSave={false} loadFailed={loadFailed} {...noTutorial} onContinue={() => {}} onNewGame={() => {}} />
      </I18nProvider>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(text);
  });

  it.each<[Lang, string, string, string]>([
    ['en', "Your old save couldn't be read or backed up. Start a new game and discard it?", 'Cancel', 'Start new game'],
    ['zh-Hant', '你的舊存檔無法讀取，也無法備份。要開始新遊戲並捨棄它嗎？', '取消', '開始新遊戲'],
    ['zh-Hans', '你的旧存档无法读取，也无法备份。要开始新游戏并舍弃它吗？', '取消', '开始新游戏'],
  ])('with no backup kept, a city asks before starting over (%s)', async (lang, question, cancel, start) => {
    enforceInert();
    const onNewGame = vi.fn();
    render(
      <I18nProvider lang={lang}>
        <SetupScreen hasSave={false} loadFailed="notBackedUp" {...noTutorial} onContinue={() => {}} onNewGame={onNewGame} />
      </I18nProvider>,
    );
    const city = screen.getAllByRole('button')[1];
    await userEvent.click(city);
    const dialog = screen.getByRole('dialog', { name: question });
    expect(within(dialog).getByRole('button', { name: cancel })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(city).toHaveFocus();
    expect(onNewGame).not.toHaveBeenCalled();

    await userEvent.click(city);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(city).toHaveFocus();
    expect(onNewGame).not.toHaveBeenCalled();

    await userEvent.click(city);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: start }));
    expect(onNewGame).toHaveBeenCalledExactlyOnceWith('SHA');
  });

  it.each<[Lang, string, string, string]>([
    ['en', 'Start a new game? Your current run (Year 2, Day 400) will be replaced.', 'Cancel', 'Start new game'],
    ['zh-Hant', '要開始新遊戲嗎？目前的公司（第 2 年，第 400 天）會被取代。', '取消', '開始新遊戲'],
    ['zh-Hans', '要开始新游戏吗？当前的公司（第 2 年，第 400 天）会被替换。', '取消', '开始新游戏'],
  ])('with a save, a city asks before replacing the run (%s)', async (lang, question, cancel, start) => {
    enforceInert();
    const onNewGame = vi.fn();
    render(
      <I18nProvider lang={lang}>
        <SetupScreen hasSave savedDay={400} {...noTutorial} onContinue={() => {}} onNewGame={onNewGame} />
      </I18nProvider>,
    );
    const city = screen.getAllByRole('button')[2];
    await userEvent.click(city);
    const dialog = screen.getByRole('dialog', { name: question });
    expect(document.querySelector('.screen-card')).toHaveAttribute('inert');
    expect(within(dialog).getByRole('button', { name: cancel })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: cancel }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(city).toHaveFocus();
    expect(onNewGame).not.toHaveBeenCalled();

    await userEvent.click(city);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(city).toHaveFocus();
    expect(onNewGame).not.toHaveBeenCalled();

    await userEvent.click(city);
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: start }));
    expect(onNewGame).toHaveBeenCalledExactlyOnceWith('SHA');
  });

  it('day 0 of a save counts as year 1', async () => {
    render(
      <I18nProvider lang="en">
        <SetupScreen hasSave savedDay={0} {...noTutorial} onContinue={() => {}} onNewGame={() => {}} />
      </I18nProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
    expect(screen.getByRole('dialog', { name: 'Start a new game? Your current run (Year 1, Day 0) will be replaced.' })).toBeInTheDocument();
  });

  it('shows no notice when nothing failed to load', () => {
    mount();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each<[Lang, string, string, string]>([
    ['en', 'A game by GoFreight', 'A game by', ''],
    ['zh-Hant', '由 GoFreight 製作的遊戲', '由', '製作的遊戲'],
    ['zh-Hans', '由 GoFreight 制作的游戏', '由', '制作的游戏'],
  ])('ends with a quiet "A game by GoFreight" line, the logo standing for the name (%s)', (lang, label, before, after) => {
    mount({ lang });
    const card = screen.getByRole('heading', { level: 1 }).closest('section') as HTMLElement;
    const line = card.lastElementChild as HTMLElement;
    // A screen reader hears one sentence; the words and logo drawn on screen are hidden from it.
    expect(within(line).getByText(label)).toHaveClass('sr-only');
    const drawn = line.querySelector('[aria-hidden="true"]') as HTMLElement;
    const parts = [...drawn.children].map((el) => (el.classList.contains('gf-logo') ? 'logo' : el.textContent));
    expect(parts).toEqual([before, 'logo', after].filter(Boolean));
    expect(within(line).queryByRole('img')).not.toBeInTheDocument();
    expect(within(line).queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows Traditional Chinese title under zh-Hant', () => {
    mount({ lang: 'zh-Hant' });
    expect(screen.getByRole('heading', { level: 1, name: '創立你的貨代公司' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '台北' })).toBeInTheDocument();
  });
});
