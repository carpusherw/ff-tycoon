import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { B } from '../rules/balance';
import { endTour } from '../rules/guidance';
import { createGame } from '../rules/newGame';
import type { GameState } from '../rules/types';
import { END_TIMING } from '../ui/EndTransition';
import { App } from './App';
import { CURRENT_SAVE_VERSION } from './migrations';
import {
  BACKUP_KEY,
  loadGame,
  loadSettings,
  plainSaveText,
  SAVE_KEY,
  saveGame,
  saveSettings,
  SETTINGS_KEY,
} from './persistence';

/** The top bar's date as read: its year and day sit in boxes of their own, so it spans several elements. */
const dateText = () => document.querySelector('.pill-date b')?.textContent;
/** The game board (everything under the dialogs), or null once it's gone. */
const board = () => document.querySelector('.game-body');

/** A `matchMedia` stand-in whose dark-mode answer the test can flip, firing `change` listeners. */
function mockColorScheme(dark: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    get matches() {
      return dark;
    },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal('matchMedia', () => query);
  return {
    set(next: boolean) {
      dark = next;
      act(() => listeners.forEach((fn) => fn()));
    },
    listenerCount: () => listeners.size,
  };
}

describe('App', () => {
  beforeEach(() => {
    localStorage.clear();
    // Tests start with the tutorial off; only the tests about it turn it on.
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ tutorial: false }));
    delete document.documentElement.dataset.theme;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('no save shows setup', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Start your forwarding company' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /continue/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
  });

  describe('a stored save that cannot be loaded', () => {
    const newer = () => JSON.stringify({ ...createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' }), version: CURRENT_SAVE_VERSION + 1 });

    it.each<[string, () => string]>([
      ['a corrupt save', () => '{"version":1,"day":'],
      ['a save made by a newer version', newer],
    ])('%s: setup says so, a backup is kept, and a new game still starts', async (_name, raw) => {
      const text = raw();
      localStorage.setItem(SAVE_KEY, text);
      render(<App />);
      expect(screen.getByRole('alert')).toHaveTextContent(
        "We couldn't load your saved game, so we kept a backup and you can start fresh.",
      );
      expect(screen.queryByRole('button', { name: /continue/i })).not.toBeInTheDocument();
      expect(localStorage.getItem(BACKUP_KEY)).toBe(text);

      await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
      expect(board()).not.toBeNull();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(loadGame(localStorage)?.offices[0].portId).toBe('TPE');
      expect(localStorage.getItem(BACKUP_KEY)).toBe(text);
    });

    it('an old-format hiring session with a null candidate is not loaded: setup says so and keeps a backup', () => {
      const text = JSON.stringify({
        ...createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' }),
        hiring: { officeId: 'o1', dept: 'ops', candidates: [null] },
      });
      localStorage.setItem(SAVE_KEY, text);
      render(<App />);
      expect(screen.getByRole('alert')).toHaveTextContent('we kept a backup');
      expect(screen.queryByRole('button', { name: /continue/i })).not.toBeInTheDocument();
      expect(localStorage.getItem(BACKUP_KEY)).toBe(text);
    });

    describe('when the backup could not be written but saving still works', () => {
      const raw = '{"version":1,"day":';
      beforeEach(() => {
        localStorage.setItem(SAVE_KEY, raw);
        const setItem = Storage.prototype.setItem;
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
          if (key === BACKUP_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
          setItem.call(this, key, value);
        });
      });

      it('starting a new game asks first, and Cancel leaves the old save exactly as it was', async () => {
        render(<App />);
        expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your saved game. You can start fresh.");
        await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
        const dialog = screen.getByRole('dialog', {
          name: "Your old save couldn't be read or backed up. Start a new game and discard it?",
        });
        expect(board()).toBeNull();
        await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(board()).toBeNull();
        expect(localStorage.getItem(SAVE_KEY)).toBe(raw);
        expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
        expect(screen.getByRole('alert')).toBeInTheDocument();
      });

      it('Escape cancels too', async () => {
        render(<App />);
        await userEvent.click(screen.getByRole('button', { name: 'Shanghai' }));
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(localStorage.getItem(SAVE_KEY)).toBe(raw);
      });

      it('confirming starts the game from the chosen city and overwrites the old save', async () => {
        render(<App />);
        await userEvent.click(screen.getByRole('button', { name: 'Singapore' }));
        await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start new game' }));
        expect(board()).not.toBeNull();
        expect(loadGame(localStorage)?.offices[0].portId).toBe('SIN');
      });
    });

    it('needs no confirmation when the backup was kept', async () => {
      localStorage.setItem(SAVE_KEY, '{not json');
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(board()).not.toBeNull();
    });

    it('says no backup was kept when it could not be written', () => {
      localStorage.setItem(SAVE_KEY, '{not json');
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      });
      render(<App />);
      expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load your saved game. You can start fresh.");
    });
  });

  it('an ended save shows the end screen straight away, with no celebration replay', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 3600;
    s.ended = { reason: 'completed', day: 3600 };
    saveGame(localStorage, s);

    render(<App />);
    const heading = screen.getByRole('heading', { level: 1, name: 'Ten years in business!' });
    expect(screen.getByRole('link', { name: 'Book a demo with GoFreight' })).toBeInTheDocument();
    expect(board()).toBeNull();
    expect(screen.queryByText('10 years in business!')).not.toBeInTheDocument();
    expect(screen.queryByText('Run complete')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(heading);
  });

  it('Play again clears the save and goes back to setup', async () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 420;
    s.ended = { reason: 'bankrupt', day: 420 };
    saveGame(localStorage, s);

    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Play again' }));
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Start your forwarding company' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /continue/i })).not.toBeInTheDocument();
  });

  it('a running save offers Continue, which opens that game', async () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 42;
    saveGame(localStorage, s);

    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(dateText()).toBe('Year 1 of 10 · Day 42');
  });

  it('Continue on a save paused at a year end shows the banner with Resume', async () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 360;
    s.pauseReasons = ['yearEnd', 'yearEnd'];
    saveGame(localStorage, s);

    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    expect(screen.getByText('The year is over. Check your numbers, then play on.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.queryByRole('button', { name: 'Resume' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('settings changed in game update the app and are saved', async () => {
    saveGame(localStorage, createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' }));
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.selectOptions(screen.getByLabelText('Theme'), 'dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await userEvent.selectOptions(screen.getByLabelText('Language'), 'zh-Hant');
    expect(document.documentElement.lang).toBe('zh-Hant');
    expect(screen.getByRole('heading', { name: '設定' })).toBeInTheDocument();
    expect(loadSettings(localStorage, [])).toEqual({ lang: 'zh-Hant', theme: 'dark', autoPause: true, tutorial: false });
  });

  it('New game from the settings backs up the run, clears the save and goes back to setup', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 42;
    saveGame(localStorage, s);
    const raw = localStorage.getItem(SAVE_KEY);
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'New game' }));
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
    expect(localStorage.getItem(BACKUP_KEY)).toBe(raw);
    expect(screen.getByRole('heading', { level: 1, name: 'Start your forwarding company' })).toBeInTheDocument();
  });

  it('New game from the settings backs up the latest progress, not just the last save', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      saveGame(localStorage, createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' }));
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /continue/i }));
      act(() => {
        vi.advanceTimersByTime(B.dayMs * 3);
      });
      expect(dateText()).toBe('Year 1 of 10 · Day 3');

      fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
      fireEvent.click(screen.getByRole('button', { name: 'New game' }));
      expect((JSON.parse(plainSaveText(localStorage.getItem(BACKUP_KEY)!)!) as GameState).day).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('New game from the settings still goes back to setup when the backup cannot be written', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    saveGame(localStorage, createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' }));
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: /continue/i }));
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === BACKUP_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      setItem.call(this, key, value);
    });

    await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
    await userEvent.click(screen.getByRole('button', { name: 'New game' }));
    expect(localStorage.getItem(SAVE_KEY)).toBeNull();
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Start your forwarding company' })).toBeInTheDocument();
  });

  describe('a new game over a running save', () => {
    let raw: string;
    beforeEach(() => {
      const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
      s.day = 400;
      saveGame(localStorage, s);
      raw = localStorage.getItem(SAVE_KEY)!;
    });
    const question = 'Start a new game? Your current run (Year 2, Day 400) will be replaced.';

    it('asks first, and Cancel leaves storage exactly as it was', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Rotterdam' }));
      const dialog = screen.getByRole('dialog', { name: question });
      expect(board()).toBeNull();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(board()).toBeNull();
      expect(localStorage.getItem(SAVE_KEY)).toBe(raw);
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();

      await userEvent.click(screen.getByRole('button', { name: /continue/i }));
      expect(dateText()).toBe('Year 2 of 10 · Day 400');
    });

    it('Escape cancels too', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Rotterdam' }));
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(localStorage.getItem(SAVE_KEY)).toBe(raw);
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    });

    it('confirming backs up the old save as stored, then starts the new game', async () => {
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Rotterdam' }));
      await userEvent.click(within(screen.getByRole('dialog', { name: question })).getByRole('button', { name: 'Start new game' }));
      expect(board()).not.toBeNull();
      expect(dateText()).toBe('Year 1 of 10 · Day 0');
      expect(localStorage.getItem(BACKUP_KEY)).toBe(raw);
      expect(loadGame(localStorage)?.offices[0].portId).toBe('RTM');
    });

    it('a backup that cannot be written still starts the new game, with no further question', async () => {
      const setItem = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === BACKUP_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
        setItem.call(this, key, value);
      });
      render(<App />);
      await userEvent.click(screen.getByRole('button', { name: 'Rotterdam' }));
      await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start new game' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(board()).not.toBeNull();
      expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
      expect(loadGame(localStorage)?.offices[0].portId).toBe('RTM');
    });
  });

  it('a new game starts from the chosen city with a fresh seed and is saved', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(2 ** 32 + 7);
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Rotterdam' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(dateText()).toBe('Year 1 of 10 · Day 0');
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    const saved = loadGame(localStorage);
    expect(saved?.offices[0].portId).toBe('RTM');
    expect(saved?.mode).toBe('normal');
    expect(saved?.seed).toBe(7);
  });

  it('a new game whose first save fails warns at once, and the next save that works clears it', async () => {
    render(<App />);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    await userEvent.click(screen.getByRole('button', { name: 'Rotterdam' }));
    expect(dateText()).toBe('Year 1 of 10 · Day 0');
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save your progress — storage is full or blocked.");

    vi.restoreAllMocks();
    // Pausing saves, and this time it works.
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(loadGame(localStorage)?.offices[0].portId).toBe('RTM');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('sets the page title and <html lang> from the language setting', () => {
    saveSettings(localStorage, { lang: 'zh-Hant', theme: 'system', autoPause: true, tutorial: false });
    render(<App />);
    expect(document.documentElement.lang).toBe('zh-Hant');
    expect(document.title).toBe('FF Tycoon');
    expect(screen.getByRole('heading', { level: 1, name: '創立你的貨代公司' })).toBeInTheDocument();
  });

  it('follows the system color scheme while the setting is system', () => {
    const scheme = mockColorScheme(true);
    const { unmount } = render(<App />);
    expect(document.documentElement.dataset.theme).toBe('dark');

    scheme.set(false);
    expect(document.documentElement.dataset.theme).toBe('light');

    unmount();
    expect(scheme.listenerCount()).toBe(0);
  });

  it('an explicit theme setting ignores the system color scheme', () => {
    const scheme = mockColorScheme(true);
    saveSettings(localStorage, { lang: 'en', theme: 'light', autoPause: true, tutorial: false });
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe('light');

    scheme.set(true);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(scheme.listenerCount()).toBe(0);
  });

  describe('the tutorial setting', () => {
    const tutorialSettings = (tutorial: boolean, autoPause = true) => ({ lang: 'en', theme: 'system', autoPause, tutorial }) as const;
    const tutorialBox = () => screen.getByRole('checkbox', { name: 'Show me around (tutorial)' });

    it('a new game starts with the tour when the tutorial is on, and without guidance when off', async () => {
      saveSettings(localStorage, tutorialSettings(true));
      const { unmount } = render(<App />);
      expect(tutorialBox()).toBeChecked();
      await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
      expect(loadGame(localStorage)!.guidance).toEqual({ tourPending: true, revealed: [], fresh: [] });
      unmount();

      localStorage.clear();
      saveSettings(localStorage, tutorialSettings(true));
      render(<App />);
      // The setup checkbox is saved like any setting and decides the game it starts.
      await userEvent.click(tutorialBox());
      expect(tutorialBox()).not.toBeChecked();
      expect(loadSettings(localStorage, []).tutorial).toBe(false);
      await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
      expect(loadGame(localStorage)!.guidance).toBeNull();
    });

    it('a browser that never played starts a new game with the tour', async () => {
      localStorage.clear();
      render(<App />);
      expect(tutorialBox()).toBeChecked();
      await userEvent.click(screen.getByRole('button', { name: 'Taipei' }));
      expect(loadGame(localStorage)!.guidance?.tourPending).toBe(true);
    });

    /**
     * A guided run on `day`, its tour over and every part shown (Software early, through the overhead rule), saved
     * with the tutorial setting on and "Pause for big moments" off, so the year end plays straight through.
     */
    function guidedSaveOn(day: number): void {
      const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
      endTour(s);
      s.guidance!.revealed = ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'software', 'news'];
      s.day = day;
      s.cash = 10_000_000;
      saveGame(localStorage, s);
      saveSettings(localStorage, tutorialSettings(true, false));
    }

    it('crossing day 360 with guidance on turns the setting off once, and ticking it again keeps it on', () => {
      vi.useFakeTimers();
      try {
        guidedSaveOn(358);
        render(<App />);
        fireEvent.click(screen.getByRole('button', { name: /continue/i }));
        act(() => vi.advanceTimersByTime(B.dayMs + B.clock.tickMs));
        expect(dateText()).toBe('Year 1 of 10 · Day 359');
        expect(loadSettings(localStorage, []).tutorial).toBe(true);

        act(() => vi.advanceTimersByTime(B.dayMs));
        expect(dateText()).toBe('Year 1 of 10 · Day 360');
        expect(loadSettings(localStorage, []).tutorial).toBe(false);
        // Only the setting changes: the running game keeps its guidance.
        expect(loadGame(localStorage)!.guidance).not.toBeNull();

        // The player ticks it again in Settings; playing on into year 2 keeps it on.
        fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
        fireEvent.click(screen.getByRole('checkbox', { name: 'Tutorial' }));
        expect(loadSettings(localStorage, []).tutorial).toBe(true);
        fireEvent.keyDown(document.body, { key: 'Escape' });
        act(() => vi.advanceTimersByTime(B.dayMs * 3));
        fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
        expect(loadGame(localStorage)!.day).toBeGreaterThan(B.daysPerYear);
        expect(loadSettings(localStorage, []).tutorial).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it('loading a guided save already past day 360 leaves the setting on', () => {
      vi.useFakeTimers();
      try {
        guidedSaveOn(400);
        render(<App />);
        fireEvent.click(screen.getByRole('button', { name: /continue/i }));
        act(() => vi.advanceTimersByTime(B.dayMs * 3));
        expect(loadSettings(localStorage, []).tutorial).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('the end of a run', () => {
    const REDUCED = '(prefers-reduced-motion: reduce)';
    const COMPLETED = 'Ten years in business!';
    const BANKRUPT = 'Your company went bankrupt';

    /** Media queries answer `matching` and nothing else. */
    function stubMedia(matching: string[] = []) {
      vi.stubGlobal('matchMedia', (q: string) => ({
        matches: matching.includes(q),
        media: q,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
    }

    /** Opens a running save one day before it ends, then plays that day. */
    function playToTheEnd(prepare: (s: GameState) => void) {
      const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
      prepare(s);
      saveGame(localStorage, s);
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /continue/i }));
      advance(B.dayMs * 2);
    }
    const lastDayOfTheRun = (s: GameState) => {
      s.day = B.runDays - 1;
    };
    // Day 390 is a month end; payroll and rent take the cash below zero.
    const lastDayBeforeBankruptcy = (s: GameState) => {
      s.day = 389;
      s.cash = 1;
    };

    const advance = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    const endHeading = (name: string) => screen.queryByRole('heading', { level: 1, name });

    beforeEach(() => {
      vi.useFakeTimers();
      stubMedia();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('freezes the board, celebrates a completed run, then fades into the end screen', () => {
      playToTheEnd(lastDayOfTheRun);

      // Frozen: the board stays, inert, with no year report on top and the clock stopped.
      expect(board()).toHaveAttribute('inert');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByText('10 years in business!')).toBeInTheDocument();
      expect(document.querySelectorAll('.fx-burst').length).toBeGreaterThan(0);
      expect(screen.queryByText('Closed')).not.toBeInTheDocument();
      expect(endHeading(COMPLETED)).not.toBeInTheDocument();
      expect(screen.getByText('Run complete')).toHaveAttribute('role', 'status');
      // The overlay carries the message, so the board's pause banner steps aside.
      expect(screen.queryByText('Your ten years are up.')).not.toBeInTheDocument();
    });

    it('a save that fails on the last day shows over the celebration and again on the end screen', () => {
      const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
      lastDayOfTheRun(s);
      saveGame(localStorage, s);
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /continue/i }));
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      });
      advance(B.dayMs * 2);

      // Frozen under the celebration, the warning stays outside the inert board.
      const warning = screen.getByRole('alert');
      expect(warning).toHaveTextContent("Couldn't save your progress — storage is full or blocked.");
      expect(warning.closest('[inert]')).toBeNull();

      advance(END_TIMING.hold.completed);
      advance(END_TIMING.fade);
      expect(endHeading(COMPLETED)).toBeInTheDocument();
      expect(board()).toBeNull();
      expect(screen.getByRole('alert')).toHaveTextContent(
        "Your last progress couldn't be saved — storage is full or blocked.",
      );
      expect(loadGame(localStorage)?.day).toBe(B.runDays - 1);

      // Retrying while storage is still full keeps the warning; once there's room it saves the ended run.
      const retry = screen.getByRole('button', { name: 'Try saving again' });
      fireEvent.click(retry);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(loadGame(localStorage)?.day).toBe(B.runDays - 1);
      vi.restoreAllMocks();
      fireEvent.click(retry);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(loadGame(localStorage)?.ended?.reason).toBe('completed');
      expect(document.activeElement).toBe(endHeading(COMPLETED));
    });

    it('Try saving again reaches storage that was blocked when the page loaded and opened later', { timeout: 20_000 }, () => {
      const blocked = () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      };
      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
      const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: 'Taipei' }));
      // Nine hires at once: their salaries take the company bankrupt at an early month end.
      fireEvent.click(within(screen.getByRole('region', { name: 'Sales' })).getByRole('button', { name: 'Hire · $800' }));
      for (let roll = 0; roll < 3; roll++) {
        const dialog = screen.getByRole('dialog', { name: 'Hiring · Sales' });
        if (roll > 0) fireEvent.click(within(dialog).getByRole('button', { name: /^Re-roll/ }));
        for (const hire of within(dialog).getAllByRole('button', { name: 'Hire' })) fireEvent.click(hire);
      }
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      fireEvent.click(screen.getByRole('button', { name: '5×' }));
      for (let i = 0; i < 60 && !endHeading(BANKRUPT); i++) advance(B.dayMs);
      advance(END_TIMING.hold.bankrupt);
      advance(END_TIMING.fade);
      expect(endHeading(BANKRUPT)).toBeInTheDocument();
      expect(screen.getByRole('alert')).toBeInTheDocument();

      setItem.mockRestore();
      getItem.mockRestore();
      fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(loadGame(localStorage)?.ended?.reason).toBe('bankrupt');

      // Play again reaches the same storage, so the ended run is gone and a reload opens setup.
      fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
      expect(localStorage.getItem(SAVE_KEY)).toBeNull();
      cleanup();
      render(<App />);
      expect(screen.getByRole('button', { name: 'Taipei' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /continue/i })).not.toBeInTheDocument();
    });

    it('the end screen has no save warning when the last saves worked', () => {
      playToTheEnd(lastDayOfTheRun);
      advance(END_TIMING.hold.completed);
      advance(END_TIMING.fade);
      expect(endHeading(COMPLETED)).toBeInTheDocument();
      expect(board()).toBeNull();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(loadGame(localStorage)?.ended?.reason).toBe('completed');
    });

    it('runs the completed celebration for 2.5 s, then a 600 ms cross-fade', () => {
      playToTheEnd(lastDayOfTheRun);
      advance(2499);
      expect(endHeading(COMPLETED)).not.toBeInTheDocument();
      expect(board()).not.toBeNull();

      advance(1);
      // The cross-fade: the end screen is in, but inert until it's done; the frozen board is still under it.
      const heading = endHeading(COMPLETED);
      expect(heading).toBeInTheDocument();
      expect(heading?.closest('[inert]')).not.toBeNull();
      expect(board()).not.toBeNull();
      advance(599);
      expect(board()).not.toBeNull();

      advance(1);
      expect(board()).toBeNull();
      expect(screen.queryByText('10 years in business!')).not.toBeInTheDocument();
      expect(endHeading(COMPLETED)).toBe(heading);
      expect(heading?.closest('[inert]')).toBeNull();
      expect(document.activeElement).toBe(heading);
      expect(screen.getByRole('link', { name: 'Book a demo with GoFreight' })).toBeInTheDocument();
    });

    it('a tap during the cross-fade only finishes it: it never opens the demo or clears the save', () => {
      playToTheEnd(lastDayOfTheRun);
      advance(2500);
      const link = screen.getByRole('link', { name: 'Book a demo with GoFreight' });
      const linkClicked = vi.fn();
      link.addEventListener('click', linkClicked);

      // A click on the fading demo link is swallowed (not followed) and ends the fade.
      expect(fireEvent.click(link)).toBe(false);
      expect(linkClicked).not.toHaveBeenCalled();
      expect(board()).toBeNull();

      // The next clicks reach the end screen as usual.
      expect(fireEvent.click(link)).toBe(true);
      expect(linkClicked).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole('button', { name: 'Play again' }));
      expect(localStorage.getItem(SAVE_KEY)).toBeNull();
      expect(screen.getByRole('heading', { level: 1, name: 'Start your forwarding company' })).toBeInTheDocument();
    });

    it('a tap on Play again during the cross-fade keeps the save', () => {
      playToTheEnd(lastDayBeforeBankruptcy);
      advance(1800);
      expect(fireEvent.click(screen.getByRole('button', { name: 'Play again' }))).toBe(false);
      expect(localStorage.getItem(SAVE_KEY)).not.toBeNull();
      expect(endHeading(BANKRUPT)).toBeInTheDocument();
      expect(board()).toBeNull();
    });

    it('a key used to skip is swallowed', () => {
      playToTheEnd(lastDayOfTheRun);
      const seen = vi.fn();
      document.body.addEventListener('keydown', seen);
      expect(fireEvent.keyDown(document.body, { key: 'Enter' })).toBe(false);
      expect(seen).not.toHaveBeenCalled();
      expect(endHeading(COMPLETED)).toBeInTheDocument();
      document.body.removeEventListener('keydown', seen);
    });

    it('a bankruptcy gets the Closed stamp, not fireworks, for 1.8 s', () => {
      playToTheEnd(lastDayBeforeBankruptcy);
      expect(board()).toHaveAttribute('inert');
      expect(screen.getByText('Closed')).toBeInTheDocument();
      expect(document.querySelector('.fx-burst')).toBeNull();
      expect(screen.queryByText('10 years in business!')).not.toBeInTheDocument();
      expect(screen.getByText('Company closed')).toHaveAttribute('role', 'status');

      advance(1799);
      expect(endHeading(BANKRUPT)).not.toBeInTheDocument();
      advance(1);
      expect(endHeading(BANKRUPT)).toBeInTheDocument();
      advance(600);
      expect(board()).toBeNull();
    });

    it('a key press skips straight to the end screen', () => {
      playToTheEnd(lastDayOfTheRun);
      fireEvent.keyDown(document, { key: 'x', code: 'KeyX' });

      const heading = endHeading(COMPLETED);
      expect(heading).toBeInTheDocument();
      expect(board()).toBeNull();
      expect(screen.queryByText('10 years in business!')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(heading);
    });

    it('a click skips straight to the end screen', () => {
      playToTheEnd(lastDayBeforeBankruptcy);
      fireEvent.click(screen.getByText('Closed'));

      expect(endHeading(BANKRUPT)).toBeInTheDocument();
      expect(board()).toBeNull();
    });

    it('with reduced motion, shows the caption still, without fireworks, and fades in 300 ms', () => {
      stubMedia([REDUCED]);
      playToTheEnd(lastDayOfTheRun);
      expect(screen.getByText('10 years in business!')).toBeInTheDocument();
      expect(document.querySelector('.fx-burst')).toBeNull();

      advance(2500);
      expect(endHeading(COMPLETED)).toBeInTheDocument();
      advance(299);
      expect(board()).not.toBeNull();
      advance(1);
      expect(board()).toBeNull();
    });

    it('with reduced motion, the Closed stamp stays still', () => {
      stubMedia([REDUCED]);
      playToTheEnd(lastDayBeforeBankruptcy);
      expect(screen.getByText('Closed').closest('.end-fx')).toHaveClass('is-still');
    });
  });
});
