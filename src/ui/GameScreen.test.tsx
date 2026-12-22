import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { Settings } from '../app/persistence';
import { createGameStore, type GameStore } from '../app/store';
import { t } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import { B } from '../rules/balance';
import { nextDayEffects } from '../rules/effects';
import { endGuidance, endTour, GUIDE_PARTS, isFresh, isRevealed, revealPart, type GuidePart } from '../rules/guidance';
import { addAgent } from '../rules/network';
import { createGame } from '../rules/newGame';
import { launchDays } from '../rules/software';
import { startHiring } from '../rules/staff';
import type { EventId } from '../rules/marketEvents';
import type { DeptKey, GameState, NewsCard, TaskKind, YearReport } from '../rules/types';
import { PORTS, type PortId } from '../rules/world';
import css from './styles.css?raw';
import { focusVisibleLikeChromium } from './focusVisibleLikeChromium';
import { GameScreen } from './GameScreen';
import { project } from './map/projection';
import { noGrowth } from '../rules/testStaff';

const NARROW = '(max-width: 768px)';
const baseSettings: Settings = { lang: 'en', theme: 'system', autoPause: true, tutorial: false };

function gameOnDay(day: number) {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.day = day;
  return s;
}

function mount(store: GameStore, settings: Settings = baseSettings) {
  const onSettingsChange = vi.fn();
  const onNewGame = vi.fn();
  const view = render(
    <I18nProvider lang={settings.lang}>
      <GameScreen store={store} settings={settings} onSettingsChange={onSettingsChange} onNewGame={onNewGame} />
    </I18nProvider>,
  );
  return { ...view, onSettingsChange, onNewGame };
}

function stubWidth(narrow: boolean) {
  vi.stubGlobal('innerWidth', narrow ? 375 : 1280);
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: narrow && q === NARROW,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** A narrow/wide matchMedia stand-in whose answer the test can flip, firing `change` listeners. */
function resizableWidth(narrow: boolean) {
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      return narrow && q === NARROW;
    },
    media: q,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }));
  return {
    set(next: boolean) {
      narrow = next;
      act(() => listeners.forEach((fn) => fn()));
    },
  };
}

const REPORT: YearReport = {
  year: 1,
  revenue: 52000,
  salaries: 18000,
  rent: 12000,
  software: 0,
  fees: 1500,
  hiring: 1200,
  expansion: 0,
  upgrades: 0,
  profit: 19300,
  cashStart: 20000,
  cashEnd: 39300,
  quotesWon: 30,
  quotesLost: 10,
  shipmentsDelivered: 25,
  staffEnd: 4,
  raises: null,
};

/** A game stopped on the last day of year 1, with that year's report recorded. */
function pausedAtYearEnd(report: YearReport) {
  const s = gameOnDay(360);
  s.pauseReasons = ['yearEnd'];
  s.yearReports = [report];
  return s;
}

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

/** The Hire button in a department's header ("Sales", "Operations" or "Accounting"). */
const hireButton = (dept: string) =>
  within(screen.getByRole('region', { name: dept })).getByRole('button', { name: 'Hire · $800' });

const DEPT_OF: Record<TaskKind, DeptKey> = {
  quote: 'sales', booking: 'ops', arrival: 'ops', invoice: 'accounting', charges: 'accounting', incident: 'ops',
};

let seq = 0;
/** Adds a sale from `officeId`'s port to an agent at Los Angeles (signed here if none yet), with one task for it in that office. */
function addTaskAt(s: GameState, officeId: string, kind: TaskKind, deadline = s.day + 5) {
  seq += 1;
  const office = s.offices.find((o) => o.id === officeId)!;
  const agent = s.agents.find((a) => a.portId === 'LAX') ?? addAgent(s, 'LAX');
  s.customers.push({ id: `c9${seq}`, name: 'Glimfrondle Crafts', officeId, status: 'prospect' });
  s.shipments.push({
    id: `s9${seq}`, kind: 'sale', customerId: `c9${seq}`, sellingOfficeId: officeId, direction: 'export',
    fromPortId: office.portId, toPortId: 'LAX', origin: { kind: 'office', officeId },
    destination: { kind: 'agent', agentId: agent.id }, status: 'quoting', margin: 1000, agentShare: 250,
    localCharges: 0, chargesPaid: false, departDay: null, arriveDay: null, agentReadyDay: null, arrived: false,
    paid: false, arrivalDone: false, voyage: null, readyDay: null,
  });
  s.tasks.push({
    id: `t9${seq}`, kind, officeId, dept: DEPT_OF[kind], shipmentId: `s9${seq}`, workload: 2, progress: 0,
    minDuration: 1, createdDay: s.day, deadline, assigneeId: null, late: false, what: null,
  });
}

/** `n` won shipments at sea sold by `officeId`, each with a booking: `n` active shipments there for spreadsheet overhead. */
function withOverheadAt(s: GameState, officeId: string, n: number = B.overhead.full) {
  for (let i = 0; i < n; i++) addTaskAt(s, officeId, 'booking');
  for (const sh of s.shipments) if (sh.sellingOfficeId === officeId) sh.status = 'atSea';
  return s;
}

/** Adds an office at `portId`, with one Ops employee unless `staffed` is false. */
function addOffice(s: GameState, id: string, portId: PortId, staffed = true) {
  s.offices.push({ id, portId, regionId: PORTS[portId].regionId, rent: 3000 });
  if (staffed) {
    s.employees.push({
      id: `e-${id}`, name: 'Ravi', officeId: id, dept: 'ops', isOwner: false, salary: 2400, hiredDay: 1,
      speed: 0.8, capacity: 2, winRate: 0.3, ...noGrowth(2400),
    });
  }
}

/**
 * Taipei (the owner in Sales, one booking), Singapore (Ravi in Ops, two bookings, one of them late) and,
 * with `empty`, Houston with nobody in it. Cash for many job ads.
 */
function threeOffices(empty = true) {
  const s = gameOnDay(10);
  s.cash = 1_000_000;
  addOffice(s, 'o90', 'SIN');
  if (empty) addOffice(s, 'o91', 'HOU', false);
  addTaskAt(s, 'o1', 'booking');
  addTaskAt(s, 'o90', 'booking');
  addTaskAt(s, 'o90', 'arrival', 8);
  return s;
}

const switcher = () => screen.getByRole('group', { name: 'Offices' });
const officeButton = (city: string) => within(switcher()).getByRole('button', { name: new RegExp(`^${city}`) });
const opsTasks = () => screen.getByRole('region', { name: 'Operations' }).querySelectorAll('li.task').length;
/** Whether the owner's own chip is the first slot of that department's staff row (where Work here would be). */
function ownerChipLeads(dept: string): boolean {
  const row = within(screen.getByRole('region', { name: dept })).getByRole('list', { name: 'Staff' });
  return within(row).getAllByRole('listitem')[0].querySelector('.chip.is-owner') !== null;
}

/** A tap on the dimmed area around a dialog: pressed and released on the backdrop itself. */
function tapBackdrop(dialog: HTMLElement) {
  const backdrop = dialog.parentElement!;
  fireEvent.pointerDown(backdrop);
  fireEvent.click(backdrop);
}

describe('GameScreen', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('the side panel has no Hire card, and the phone tabs are Offices, Money and Log', () => {
    stubWidth(true);
    const { unmount } = mount(createGameStore(threeOffices()));

    const tabs = within(screen.getByRole('tablist', { name: 'Sections' })).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Offices', 'Money', 'Log']);
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    // The Offices tab holds the office switcher, then the department tabs, which are still "Departments".
    const panel = document.getElementById(tabs[0].getAttribute('aria-controls')!)!;
    const deptTabs = screen.getByRole('tablist', { name: 'Departments' });
    expect(panel.contains(switcher())).toBe(true);
    expect(switcher().compareDocumentPosition(deptTabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Sales' })).toBeInTheDocument();
    expect(hireButton('Sales')).toBeInTheDocument();

    fireEvent.click(tabs[1]);
    expect(screen.queryByRole('region', { name: 'Sales' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Offices' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Money this month' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Hire' })).not.toBeInTheDocument();
    unmount();

    stubWidth(false);
    mount(createGameStore(threeOffices()));
    const side = document.querySelector('aside.side')!;
    expect([...side.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['Money this month', 'What happened']);
    expect(side.querySelector('[data-hire-dept]')).toBeNull();
  });

  it.each([
    ['zh-Hant', ['辦公室', '財務', '紀錄'], '部門'],
    ['zh-Hans', ['办公室', '财务', '记录'], '部门'],
  ] as const)('the phone tabs are translated (%s)', (lang, names, depts) => {
    stubWidth(true);
    mount(createGameStore(gameOnDay(1)), { ...baseSettings, lang });
    expect(screen.getAllByRole('tab').slice(0, 3).map((t) => t.textContent)).toEqual(names);
    expect(screen.getByRole('tablist', { name: depts })).toBeInTheDocument();
  });

  it('wide layout shows every section and no tabs', () => {
    stubWidth(false);
    mount(createGameStore(gameOnDay(1)));
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    for (const name of ['Money this month', 'What happened']) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    }
    // Settings live behind the top bar's gear now, and the owner moves from the department columns.
    for (const name of ['Where you work', 'Settings']) {
      expect(screen.queryByRole('heading', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByLabelText('Language')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Operations' })).toBeInTheDocument();
  });

  it('the laptop screen has a fixed height: task lists and the log scroll inside their cards', () => {
    stubWidth(false);
    const s = gameOnDay(1);
    s.log = [{ day: 1, tone: 'good', msg: { key: 'log.hired', params: { name: 'Mei' } } }];
    const { container } = mount(createGameStore(s));
    expect(container.querySelector('.game')).toHaveClass('is-fixed-height');

    for (const dept of ['Sales', 'Operations', 'Accounting']) {
      const column = screen.getByRole('region', { name: dept });
      const tasks = within(column).getByRole('region', { name: `${dept} tasks` });
      // Focusable, so the keyboard can scroll it; the header with Work here stays outside it.
      expect(tasks).toHaveClass('scroll');
      expect(tasks).toHaveAttribute('tabindex', '0');
      expect(within(tasks).queryByText('Work here')).not.toBeInTheDocument();
    }
    const log = screen.getByRole('list', { name: 'What happened' });
    expect(log).toHaveClass('scroll');
    expect(log).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('heading', { name: 'Money this month' }).closest('.scroll')).toBeNull();
  });

  it('on the phone the board keeps its tabs and header fixed; only one area scrolls per tab', () => {
    stubWidth(true);
    const s = gameOnDay(1);
    s.log = [{ day: 1, tone: 'good', msg: { key: 'log.hired', params: { name: 'Mei' } } }];
    const { container } = mount(createGameStore(s));
    const root = container.querySelector('.game');
    expect(root).toHaveClass('is-fixed-height');
    expect(root).toHaveClass('is-narrow');

    // Departments: the selected department's task list is the scroll area, not the panel.
    const board = container.querySelector('.tab-panel')!;
    expect(board).not.toHaveClass('scroll');
    expect(screen.getByRole('tablist', { name: 'Departments' }).closest('.scroll')).toBeNull();
    const tasks = screen.getByRole('region', { name: 'Sales tasks' });
    expect(tasks).toHaveClass('scroll');
    expect(board.querySelectorAll('.scroll')).toHaveLength(1);

    // Other tabs: the panel scrolls, with no scroll box inside it.
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    const panel = container.querySelector('.tab-panel')!;
    expect(panel).toHaveClass('scroll');
    expect(panel).toHaveAttribute('tabindex', '0');
    expect(panel.querySelectorAll('.scroll')).toHaveLength(0);
  });

  it('on the phone the departments sit behind three tabs, opening on the owner\'s', () => {
    stubWidth(true);
    const s = gameOnDay(1);
    s.employees[0].dept = 'accounting';
    mount(createGameStore(s));
    const deptTabs = within(screen.getByRole('tablist', { name: 'Departments' })).getAllByRole('tab');
    expect(deptTabs.map((tab) => tab.querySelector('.dept-tab-name')?.textContent)).toEqual(['Sales', 'Operations', 'Accounting']);
    expect(deptTabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Accounting' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sales' })).not.toBeInTheDocument();
    fireEvent.click(deptTabs[1]);
    expect(screen.getByRole('region', { name: 'Operations' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Accounting' })).not.toBeInTheDocument();
  });

  it('an ended run freezes the board: inert, no year report or hiring dialog, no hotkeys', () => {
    const s = pausedAtYearEnd(REPORT);
    startHiring(s, nextDayEffects(s), s.offices[0].id, 'sales');
    s.ended = { reason: 'completed', day: 360 };
    s.pauseReasons.push('runEnded');
    const store = createGameStore(s);
    mount(store);

    expect(document.querySelector('.game-body')).toHaveAttribute('inert');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '?', code: 'Slash', shiftKey: true });
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().pauseReasons).toContain('runEnded');
  });

  it('a run reaching a year end opens the year report, and Continue restarts the clock', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(359));
    mount(store);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBe(360);
    expect(screen.getByRole('dialog', { name: 'Year 1 report' })).toBeInTheDocument();
    // The modal replaces the year-end banner line.
    expect(screen.queryByText('The year is over. Check your numbers, then play on.')).not.toBeInTheDocument();
    expect(pressed('Pause')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(pressed('1×')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBeGreaterThan(360);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each<[Settings['lang'], string]>([
    ['en', "Couldn't save your progress — storage is full or blocked."],
    ['zh-Hant', '無法儲存進度：瀏覽器的儲存空間已滿或遭到封鎖。'],
    ['zh-Hans', '无法保存进度：浏览器的存储空间已满或被阻止。'],
  ])('warns (%s) when saving fails, keeps playing, and clears the warning once a save works', (lang, text) => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(29));
    // The app owns the save status; this stands in for it.
    function WithSaveStatus() {
      const [saveFailed, setSaveFailed] = useState(false);
      return (
        <GameScreen
          store={store}
          settings={{ ...baseSettings, lang }}
          onSettingsChange={() => {}}
          onNewGame={() => {}}
          saveFailed={saveFailed}
          onSaved={(ok) => setSaveFailed(!ok)}
        />
      );
    }
    render(
      <I18nProvider lang={lang}>
        <WithSaveStatus />
      </I18nProvider>,
    );
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    act(() => {
      vi.advanceTimersByTime(B.dayMs + B.clock.tickMs);
    });
    expect(store.getState().day).toBe(30);
    expect(screen.getByRole('alert')).toHaveTextContent(text);
    act(() => {
      vi.advanceTimersByTime(B.dayMs);
    });
    expect(store.getState().day).toBe(31);

    vi.restoreAllMocks();
    // Pausing saves, and this time it works.
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(store.getState().day).toBe(31);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('opening the hiring dialog pauses the clock and closing it restores the speed', () => {
    const store = createGameStore(gameOnDay(1));
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: '3×' }));

    fireEvent.click(hireButton('Sales'));
    expect(screen.getByRole('dialog', { name: 'Hiring · Sales' })).toBeInTheDocument();
    expect(store.getState().cash).toBe(B.startCash - B.hiring.jobAdCost);
    expect(pressed('Pause')).toBe('true');
    // A second job ad would charge again, so the buttons are off while a session is open.
    expect(hireButton('Operations')).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('3×')).toBe('true');
  });

  it.each([
    ['settings', true],
    ['settings', false],
    ['keyboard shortcuts', true],
    ['keyboard shortcuts', false],
  ] as const)('the %s dialog holds the clock (auto-pause %s) and closing it restores the speed', (which, autoPause) => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(1));
    mount(store, { ...baseSettings, autoPause });
    fireEvent.click(screen.getByRole('button', { name: '3×' }));
    if (which === 'settings') fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    else fireEvent.keyDown(document.body, { key: '?' });
    const name = which === 'settings' ? 'Settings' : 'Keyboard shortcuts';
    expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
    expect(pressed('Pause')).toBe('true');
    const day = store.getState().day;
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBe(day);

    fireEvent.keyDown(screen.getByRole('dialog', { name }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('3×')).toBe('true');
  });

  it('1×, 3× and 5× do nothing during a year-end pause; Continue is the way out', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(359));
    mount(store);
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBe(360);

    for (const name of ['1×', '3×', '5×']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name }));
    }
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(pressed('Pause')).toBe('true');
    expect(store.getState().day).toBe(360);

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('button', { name: '3×' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '5×' })).toBeEnabled();
  });

  it('1×, 3× and 5× do nothing while the hiring dialog is open', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(1));
    mount(store);
    fireEvent.click(hireButton('Sales'));
    const day = store.getState().day;

    for (const name of ['1×', '3×', '5×']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name }));
    }
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(pressed('Pause')).toBe('true');
    expect(store.getState().day).toBe(day);
  });

  it('the hiring dialog is modal: the background is inert and focus moves in and back', () => {
    mount(createGameStore(gameOnDay(1)));
    const opener = hireButton('Sales');
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(dialog.closest('[inert]')).toBeNull();
    for (const name of ['1×', 'Pause', 'Settings']) {
      expect(screen.getByRole('button', { name }).closest('[inert]')).not.toBeNull();
    }
    expect(hireButton('Operations').closest('[inert]')).not.toBeNull();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.querySelector('[inert]')).toBeNull();
    expect(document.activeElement).toBe(hireButton('Sales'));
  });

  it('crossing to the phone layout while hiring still returns focus somewhere sensible on close', () => {
    const width = resizableWidth(false);
    mount(createGameStore(gameOnDay(1)));
    fireEvent.click(hireButton('Sales'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    width.set(true); // the laptop opener is gone; the phone layout opens on the owner's department, Sales
    expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(hireButton('Sales'));
  });

  it("on the phone, focus returns to the Hire button that opened the session, across a layout change", () => {
    const width = resizableWidth(true);
    mount(createGameStore(gameOnDay(1)));
    fireEvent.click(screen.getByRole('tab', { name: /^Operations/ }));
    fireEvent.click(hireButton('Operations'));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(hireButton('Operations'));

    fireEvent.click(hireButton('Operations'));
    width.set(false);
    width.set(true); // a fresh phone layout
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(hireButton('Operations'));
  });

  it("on the phone, H from the Money tab or another department brings the owner's department back with focus on its Hire button", () => {
    stubWidth(true);
    const store = createGameStore(gameOnDay(1));
    mount(store);
    fireEvent.click(screen.getByRole('tab', { name: /^Accounting/ }));
    fireEvent.click(screen.getByRole('tab', { name: 'Money' }));
    fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH' });
    expect(store.getState().hiring).toMatchObject({ officeId: 'o1', dept: 'sales' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('tab', { name: 'Offices' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /^Sales/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(hireButton('Sales'));
  });

  it("H while another office is on screen returns focus to the owner's office and department", () => {
    stubWidth(true);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(officeButton('Singapore'));
    fireEvent.click(screen.getByRole('tab', { name: /^Operations/ }));
    fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH' });
    expect(store.getState().hiring).toMatchObject({ officeId: 'o1', dept: 'sales' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(officeButton('Taipei')).toHaveAttribute('aria-pressed', 'true');
    expect(document.activeElement).toBe(hireButton('Sales'));
  });

  it('a hiring session restored from a save returns focus to its job-ad button on close', () => {
    const s = gameOnDay(1);
    startHiring(s, nextDayEffects(s), 'o1', 'accounting');
    mount(createGameStore(s));
    expect(screen.getByRole('dialog', { name: 'Hiring · Accounting' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(hireButton('Accounting'));
  });

  it("a restored session on the phone layout, for another office and department, shows them and focuses its Hire button", () => {
    resizableWidth(true);
    const s = threeOffices();
    startHiring(s, nextDayEffects(s), 'o90', 'accounting');
    mount(createGameStore(s));
    expect(screen.getByRole('tab', { name: /^Sales/ })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(officeButton('Singapore')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('tab', { name: /^Accounting/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(hireButton('Accounting'));
  });

  it('with auto-pause off the hiring dialog leaves the clock running', () => {
    const store = createGameStore(gameOnDay(1));
    mount(store, { ...baseSettings, autoPause: false });
    fireEvent.click(hireButton('Sales'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
  });

  it('a job ad you cannot afford shows the reason', () => {
    const s = gameOnDay(1);
    s.cash = 100;
    const store = createGameStore(s);
    mount(store);
    fireEvent.click(hireButton('Sales'));
    expect(within(screen.getByRole('region', { name: 'Sales' })).getByRole('alert')).toHaveTextContent("You can't afford that.");
    expect(store.getState().hiring).toBeNull();
  });

  it('on the phone, a refused H for a department not on screen brings that department up with the reason', () => {
    stubWidth(true);
    const s = gameOnDay(1);
    s.cash = 100;
    mount(createGameStore(s));
    fireEvent.click(screen.getByRole('tab', { name: /^Operations/ }));
    fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH' }); // the owner works in Sales
    expect(screen.getByRole('tab', { name: /^Sales/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('region', { name: 'Sales' })).getByRole('alert')).toHaveTextContent("You can't afford that.");

    // From the Money tab too.
    fireEvent.click(screen.getByRole('tab', { name: 'Money' }));
    fireEvent.keyDown(document.body, { key: 'A', code: 'KeyA', shiftKey: true });
    expect(screen.getByRole('tab', { name: 'Offices' })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('region', { name: 'Accounting' })).getByRole('alert')).toHaveTextContent("You can't afford that.");
  });

  it("a refused job ad stays with its office: H for the owner's office shows it there, and it doesn't follow to another office", () => {
    stubWidth(false);
    const s = threeOffices();
    s.cash = 100;
    mount(createGameStore(s));
    fireEvent.click(officeButton('Singapore'));
    fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH' }); // the owner works in Taipei Sales
    expect(officeButton('Taipei')).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByRole('region', { name: 'Sales' })).getByRole('alert')).toHaveTextContent("You can't afford that.");

    fireEvent.click(officeButton('Singapore'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(hireButton('Operations'));
    expect(within(screen.getByRole('region', { name: 'Operations' })).getByRole('alert')).toBeInTheDocument();
    fireEvent.click(officeButton('Taipei'));
    expect(within(screen.getByRole('region', { name: 'Operations' })).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('on the phone, a double-tap on the Operations tab moves the owner there', () => {
    stubWidth(true);
    const store = createGameStore(gameOnDay(1));
    mount(store);
    const opsTab = within(screen.getByRole('tablist', { name: 'Departments' })).getByRole('tab', { name: /^Operations/ });
    fireEvent.click(opsTab, { detail: 1 });
    expect(store.getState().employees[0].dept).toBe('sales');
    fireEvent.click(opsTab, { detail: 1 });
    expect(store.getState().employees[0].dept).toBe('ops');
    expect(ownerChipLeads('Operations')).toBe(true);
  });

  it('"Work here" in Operations moves the owner there and updates the chips', () => {
    const store = createGameStore(gameOnDay(1));
    mount(store);
    const sales = screen.getByRole('region', { name: 'Sales' });
    const ops = screen.getByRole('region', { name: 'Operations' });
    expect(within(sales).getByRole('button', { name: /^You,/ })).toBeInTheDocument();

    fireEvent.click(within(ops).getByRole('button', { name: 'Work here' }));
    expect(store.getState().employees[0].dept).toBe('ops');
    expect(within(ops).getByRole('button', { name: /^You,/ })).toBeInTheDocument();
    expect(within(sales).queryByRole('button', { name: /^You,/ })).not.toBeInTheDocument();
    expect(within(ops).queryByRole('button', { name: 'Work here' })).not.toBeInTheDocument();
    // The owner's chip takes Work here's first slot, and focus follows to it instead of falling to the page.
    expect(ownerChipLeads('Operations')).toBe(true);
    expect(document.activeElement).toBe(within(ops).getByRole('button', { name: /^You,/ }));
    expect(within(sales).getByRole('button', { name: 'Work here' })).toBeInTheDocument();
  });

  it("letting someone go pays a month's salary, and focus goes to their department's Hire button", () => {
    const s = gameOnDay(1);
    s.employees.push({ id: 'e90', name: 'Orrin Vale', officeId: 'o1', dept: 'ops', isOwner: false, salary: 2600,
      hiredDay: 0, speed: 1, capacity: 3, winRate: 0, ...noGrowth(2600) });
    const store = createGameStore(s);
    mount(store);
    const cash = store.getState().cash;
    const ops = screen.getByRole('region', { name: 'Operations' });
    fireEvent.click(within(ops).getByRole('button', { name: /^Orrin Vale/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Let go · $2,600' }));
    fireEvent.click(screen.getByRole('button', { name: 'Let go' }));

    expect(store.getState().employees.map((e) => e.id)).not.toContain('e90');
    expect(store.getState().cash).toBe(cash - 2600);
    expect(within(ops).queryByRole('button', { name: /^Orrin Vale/ })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(hireButton('Operations'));
  });

  it("letting someone go leaves a refused job ad's reason on screen in another department", () => {
    const s = gameOnDay(1);
    s.cash = 100;
    s.employees.push({ id: 'e90', name: 'Orrin Vale', officeId: 'o1', dept: 'ops', isOwner: false, salary: 2600,
      hiredDay: 0, speed: 1, capacity: 3, winRate: 0, ...noGrowth(2600) });
    const store = createGameStore(s);
    mount(store);
    fireEvent.click(hireButton('Sales'));
    const sales = screen.getByRole('region', { name: 'Sales' });
    expect(within(sales).getByRole('alert')).toHaveTextContent("You can't afford that.");

    // Letting go is allowed below zero, as the way out of a slump.
    const ops = screen.getByRole('region', { name: 'Operations' });
    fireEvent.click(within(ops).getByRole('button', { name: /^Orrin Vale/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Let go · $2,600' }));
    fireEvent.click(screen.getByRole('button', { name: 'Let go' }));
    expect(store.getState().employees.map((e) => e.id)).not.toContain('e90');
    expect(within(sales).getByRole('alert')).toHaveTextContent("You can't afford that.");
    expect(within(ops).queryByRole('alert')).not.toBeInTheDocument();
  });

  it("switching office shows that office's tasks and staff only", () => {
    stubWidth(false);
    mount(createGameStore(threeOffices()));
    // The owner's office is on screen at first, with a star where the owner works.
    expect(officeButton('Taipei')).toHaveAttribute('aria-pressed', 'true');
    expect(officeButton('Singapore')).toHaveAttribute('aria-pressed', 'false');
    expect(officeButton('Taipei').querySelector('.star')).not.toBeNull();
    expect(officeButton('Singapore').querySelector('.star')).toBeNull();
    expect(opsTasks()).toBe(1);
    expect(ownerChipLeads('Sales')).toBe(true);

    fireEvent.click(officeButton('Singapore'));
    expect(officeButton('Singapore')).toHaveAttribute('aria-pressed', 'true');
    expect(officeButton('Taipei')).toHaveAttribute('aria-pressed', 'false');
    expect(opsTasks()).toBe(2);
    const ops = screen.getByRole('region', { name: 'Operations' });
    expect(within(ops).getByRole('button', { name: /^Ravi/ })).toBeInTheDocument();
    const sales = screen.getByRole('region', { name: 'Sales' });
    expect(within(sales).queryByRole('button', { name: /^You,/ })).not.toBeInTheDocument();
    expect(within(sales).getByRole('button', { name: 'Work here' })).toBeInTheDocument();

    // A new office with nobody in it: empty columns, each with Work here.
    fireEvent.click(officeButton('Houston'));
    expect(opsTasks()).toBe(0);
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      const column = screen.getByRole('region', { name });
      expect(within(column).getByText('Nobody works here yet. Hire someone, or move yourself here.')).toBeInTheDocument();
      expect(within(column).getByRole('button', { name: 'Work here' })).toBeInTheDocument();
    }
  });

  it('the switcher flags late tasks and offices with no staff', () => {
    stubWidth(false);
    const s = threeOffices();
    s.day = 7; // nothing late yet
    const store = createGameStore(s);
    mount(store);
    expect(officeButton('Singapore').querySelector('.badge-late')).toBeNull();
    expect(within(officeButton('Houston')).getByText('No staff yet')).toHaveClass('badge-warn');
    expect(officeButton('Taipei').querySelector('.badge-warn')).toBeNull();

    act(() => store.update((d) => void (d.day = 16)));
    expect(within(officeButton('Singapore')).getByText('2 late')).toHaveClass('badge-late');
    expect(within(officeButton('Taipei')).getByText('1 late')).toHaveClass('badge-late');
  });

  it('Work here in the second office moves the owner there', () => {
    stubWidth(false);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(officeButton('Singapore'));
    fireEvent.click(within(screen.getByRole('region', { name: 'Operations' })).getByRole('button', { name: 'Work here' }));

    const owner = store.getState().employees.find((e) => e.isOwner)!;
    expect(owner.officeId).toBe('o90');
    expect(owner.dept).toBe('ops');
    expect(officeButton('Singapore')).toHaveAttribute('aria-pressed', 'true');
    expect(officeButton('Singapore').querySelector('.star')).not.toBeNull();
    expect(officeButton('Taipei').querySelector('.star')).toBeNull();
    // The owner was Taipei's only staff, so it's flagged now.
    expect(within(officeButton('Taipei')).getByText('No staff yet')).toBeInTheDocument();
    expect(ownerChipLeads('Operations')).toBe(true);

    // S moves the owner within the office on screen.
    fireEvent.keyDown(document.body, { key: 's', code: 'KeyS' });
    expect(store.getState().employees.find((e) => e.isOwner)).toMatchObject({ officeId: 'o90', dept: 'sales' });
  });

  it('on the phone, a double-tap on a department of the office on screen moves the owner there', () => {
    stubWidth(true);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(officeButton('Singapore'));
    const opsTab = within(screen.getByRole('tablist', { name: 'Departments' })).getByRole('tab', { name: /^Operations/ });
    // Singapore's tab counts its own staff: Ravi.
    expect(opsTab.querySelector('.dept-tab-staff .num')).toHaveTextContent('1');
    fireEvent.click(opsTab, { detail: 1 });
    fireEvent.click(opsTab, { detail: 1 });
    expect(store.getState().employees.find((e) => e.isOwner)).toMatchObject({ officeId: 'o90', dept: 'ops' });
    expect(opsTab.querySelector('.dept-tab-staff .num')).toHaveTextContent('2');
  });

  it("the department's Hire button posts a job ad for the office on screen", () => {
    stubWidth(false);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(officeButton('Singapore'));
    fireEvent.click(hireButton('Accounting'));
    expect(store.getState().hiring).toMatchObject({ officeId: 'o90', dept: 'accounting' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(hireButton('Accounting'));

    // Shift+S posts for the office on screen; H for the owner's own office and department.
    fireEvent.keyDown(document.body, { key: 'S', code: 'KeyS', shiftKey: true });
    expect(store.getState().hiring).toMatchObject({ officeId: 'o90', dept: 'sales' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document.body, { key: 'h', code: 'KeyH' });
    expect(store.getState().hiring).toMatchObject({ officeId: 'o1', dept: 'sales' });
    expect(officeButton('Singapore')).toHaveAttribute('aria-pressed', 'true');
  });

  it("closing hiring opened with Shift+O puts focus back on Operations' Hire button without opening its tooltip", async () => {
    stubWidth(false);
    focusVisibleLikeChromium();
    const user = userEvent.setup();
    const store = createGameStore(threeOffices());
    mount(store);
    await user.keyboard('{Shift>}O{/Shift}');
    expect(store.getState().hiring).toMatchObject({ dept: 'ops' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(hireButton('Operations'));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Closed with Enter on Close, too.
    await user.keyboard('{Shift>}O{/Shift}');
    act(() => within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }).focus());
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(hireButton('Operations'));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Tab onto the button still shows its tooltip.
    await user.tab({ shift: true });
    expect(screen.getByRole('tooltip')).toHaveTextContent('Operations upgrades');
    await user.tab();
    expect(document.activeElement).toBe(hireButton('Operations'));
    expect(screen.getByRole('tooltip')).toHaveTextContent('Post a job ad for Operations');
  });

  it("the Hire button's tooltip still shows on hover", async () => {
    stubWidth(false);
    const user = userEvent.setup();
    mount(createGameStore(threeOffices()));
    await user.hover(hireButton('Operations'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Post a job ad for Operations');
  });

  // jsdom can't lay out, so this checks the structure that keeps it in place; e2e/layout.spec.ts measures its x.
  it('the Hire button stays last in its tools row, pushed right, when the owner moves in or out and a late badge appears', () => {
    stubWidth(false);
    const store = createGameStore(threeOffices(false));
    mount(store);
    const ops = () => screen.getByRole('region', { name: 'Operations' });
    const tools = () => ops().querySelector('.dept-tools')!;
    const hireTip = hireButton('Operations').closest('.tip')!;
    // Right-aligned at the end of the row, whatever sits on its left: Upgrades and Hire form one group there.
    expect(css).toMatch(/\.dept-act \{[^}]*margin-left: auto;/);
    expect(css).not.toMatch(/\.dept-late \{[^}]*margin-left: auto;/);
    const check = () => {
      expect(tools().lastElementChild).toHaveClass('dept-act');
      expect(tools().lastElementChild!.lastElementChild).toBe(hireTip);
      expect(hireButton('Operations').closest('.tip')).toBe(hireTip);
    };
    check();
    fireEvent.click(within(ops()).getByRole('button', { name: 'Work here' }));
    expect(ownerChipLeads('Operations')).toBe(true);
    check();
    act(() => store.update((d) => void (d.day = 16)));
    expect(within(ops()).getByText('1 late')).toBeInTheDocument();
    check();
    fireEvent.keyDown(document.body, { key: 's', code: 'KeyS' });
    expect(within(ops()).getByRole('button', { name: 'Work here' })).toBeInTheDocument();
    check();
  });

  it('] and [ cycle offices', () => {
    stubWidth(false);
    mount(createGameStore(threeOffices()));
    const viewed = () => within(switcher()).getAllByRole('button', { pressed: true }).map((b) => b.textContent);
    expect(viewed()).toEqual([expect.stringContaining('Taipei')]);
    fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
    expect(viewed()).toEqual([expect.stringContaining('Singapore')]);
    fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
    expect(viewed()).toEqual([expect.stringContaining('Houston')]);
    fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
    expect(viewed()).toEqual([expect.stringContaining('Taipei')]);
    fireEvent.keyDown(document.body, { key: '[', code: 'BracketLeft' });
    expect(viewed()).toEqual([expect.stringContaining('Houston')]);

    // The arrows beside the offices do the same, and show their keys.
    const prev = within(switcher()).getByRole('button', { name: 'Previous office' });
    const next = within(switcher()).getByRole('button', { name: 'Next office' });
    expect(prev).toHaveAttribute('aria-keyshortcuts', '[');
    expect(next).toHaveAttribute('aria-keyshortcuts', ']');
    const tip = (b: HTMLElement) => document.getElementById(b.getAttribute('aria-describedby')!.split(' ').at(-1)!)!;
    expect(tip(prev)).toHaveTextContent('Previous office ([)');
    expect(tip(next)).toHaveTextContent('Next office (])');
    fireEvent.click(next);
    expect(viewed()).toEqual([expect.stringContaining('Taipei')]);
    fireEvent.click(prev);
    expect(viewed()).toEqual([expect.stringContaining('Houston')]);
  });

  it('with one office the office row stays, without arrows, for its Office upgrades button', () => {
    stubWidth(false);
    const store = createGameStore(gameOnDay(1));
    mount(store);
    expect(within(switcher()).getByRole('button', { name: /^Taipei/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(switcher()).queryByRole('button', { name: 'Next office' })).not.toBeInTheDocument();
    expect(within(switcher()).getByRole('button', { name: 'Office upgrades' })).toBeInTheDocument();
    // [ and ] have nowhere to go.
    fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
    expect(screen.getByRole('region', { name: 'Sales' })).toBeInTheDocument();
  });

  it("an office that disappears falls back to the owner's office", () => {
    stubWidth(false);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(officeButton('Houston'));
    expect(opsTasks()).toBe(0);
    act(() => store.update((d) => void d.offices.pop()));
    expect(officeButton('Taipei')).toHaveAttribute('aria-pressed', 'true');
    expect(opsTasks()).toBe(1);
  });

  it('a year-end pause with a report shows the exact numbers in a modal', () => {
    mount(createGameStore(pausedAtYearEnd(REPORT)));
    const dialog = screen.getByRole('dialog', { name: 'Year 1 report' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(dialog.closest('[inert]')).toBeNull();
    expect(screen.getByRole('button', { name: '1×' }).closest('[inert]')).not.toBeNull();

    const value = (label: string) => within(dialog).getByText(label).nextElementSibling;
    expect(value('Payments received')).toHaveTextContent('+$52,000');
    expect(value('Salaries')).toHaveTextContent('−$18,000');
    expect(value('Office rent')).toHaveTextContent('−$12,000');
    expect(value('Late fees')).toHaveTextContent('−$1,500');
    expect(value('Hiring (job ads and re-rolls)')).toHaveTextContent('−$1,200');
    expect(value('Profit')).toHaveTextContent('+$19,300');
    expect(value('Profit')!.closest('.money-row')).toHaveClass('is-good');
    expect(value('Cash (start → end)')).toHaveTextContent('$20,000 → $39,300');
    expect(value('Quotes won / lost')).toHaveTextContent('30 / 10');
    expect(value('Win rate')).toHaveTextContent('75%');
    expect(value('Shipments delivered')).toHaveTextContent('25');
    expect(value('Staff at year end')).toHaveTextContent('4');
  });

  it("the raises note under Salaries draws the biggest raise's name in its office's writing", () => {
    const raises = { total: 4200, topName: '怡君', topOfficeId: 'o1', topAmount: 600 };
    mount(createGameStore(pausedAtYearEnd({ ...REPORT, raises })));
    const dialog = screen.getByRole('dialog', { name: 'Year 1 report' });
    const note = dialog.querySelector('.report-note')!;
    expect(note).toHaveTextContent('Raises from this month: +$4,200 / mo · biggest: 怡君 +$600 / mo');
    // Taipei's names are Taiwanese, drawn with Taiwanese letterforms even in the English game.
    expect(note.querySelector('bdi')).toHaveAttribute('lang', 'zh-Hant');
  });

  it('a losing year shows the profit as a bad number', () => {
    const report = { ...REPORT, revenue: 10000, profit: -22700, cashEnd: -2700, quotesWon: 0, quotesLost: 0 };
    mount(createGameStore(pausedAtYearEnd(report)));
    const dialog = screen.getByRole('dialog', { name: 'Year 1 report' });
    const profit = within(dialog).getByText('Profit').nextElementSibling!;
    expect(profit).toHaveTextContent('−$22,700');
    expect(profit.closest('.money-row')).toHaveClass('is-bad');
    expect(within(dialog).getByText('Win rate').nextElementSibling).toHaveTextContent('—');
  });

  it('a year end reached at 5× continues at 5×, by Continue or by Space', () => {
    vi.useFakeTimers();
    const s = gameOnDay(359);
    s.cash = 1_000_000; // enough to last another year
    const store = createGameStore(s);
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: '5×' }));
    act(() => {
      vi.advanceTimersByTime(B.dayMs);
    });
    expect(store.getState().day).toBe(360);
    expect(pressed('Pause')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(pressed('5×')).toBe('true');

    // The next year end, closed with Space instead.
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 80);
    });
    expect(store.getState().day).toBe(720);
    expect(screen.getByRole('dialog', { name: 'Year 2 report' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('5×')).toBe('true');
  });

  it('the year end waits while the help is open; once it closes the clock plays on and the report takes focus', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(359));
    mount(store);
    fireEvent.keyDown(document.body, { key: '?', code: 'Slash', shiftKey: true });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 2);
    });
    expect(store.getState().day).toBe(359);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 2);
    });
    expect(store.getState().day).toBe(360);
    const report = screen.getByRole('dialog', { name: 'Year 1 report' });
    expect(report.contains(document.activeElement)).toBe(true);
  });

  it('Continue on a freshly loaded year report resumes at 1×', () => {
    vi.useFakeTimers();
    const store = createGameStore(pausedAtYearEnd(REPORT));
    mount(store);
    expect(pressed('Pause')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().pauseReasons).toEqual([]);
    expect(pressed('1×')).toBe('true');
    expect(document.querySelector('[inert]')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 2);
    });
    expect(store.getState().day).toBeGreaterThan(360);
  });

  it('Escape on the year report also resumes', () => {
    const store = createGameStore(pausedAtYearEnd(REPORT));
    mount(store);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().pauseReasons).toEqual([]);
    expect(pressed('1×')).toBe('true');
  });

  it('with auto-pause off no year report pops up', () => {
    mount(createGameStore(pausedAtYearEnd(REPORT)), { ...baseSettings, autoPause: false });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
  });

  it('other pause reasons keep the plain banner', () => {
    const s = pausedAtYearEnd(REPORT);
    s.pauseReasons = ['bankrupt'];
    mount(createGameStore(s));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Cash fell below zero. The company is bankrupt.')).toBeInTheDocument();
  });

  it('hiring two from one roll puts both in the department; the dialog closes on Close', () => {
    const store = createGameStore(gameOnDay(1));
    mount(store);
    fireEvent.click(hireButton('Operations'));
    const [a, b] = store.getState().hiring!.candidates;
    const dialog = screen.getByRole('dialog', { name: 'Hiring · Operations' });

    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hire' })[0]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(dialog).getByText(`Hired ${a.name}!`)).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hire' })[0]);
    expect(within(dialog).getByText(`Hired ${b.name}!`)).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button', { name: 'Hire' })).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const ops = screen.getByRole('region', { name: 'Operations' });
    for (const name of [a.name, b.name]) {
      expect(within(ops).getByRole('button', { name: new RegExp(`^${name},`) })).toBeInTheDocument();
    }
  });

  it('the hiring dialog stays open after the last candidate is hired, until Close', () => {
    const store = createGameStore(gameOnDay(1));
    mount(store);
    fireEvent.click(hireButton('Sales'));
    for (let i = 0; i < B.hiring.candidatesPerRoll; i++) {
      fireEvent.click(screen.getAllByRole('button', { name: 'Hire' })[0]);
    }
    expect(store.getState().employees.filter((e) => e.dept === 'sales')).toHaveLength(1 + B.hiring.candidatesPerRoll);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByText(/^Hired ✓/)).toHaveLength(3);
    expect(within(dialog).getByRole('button', { name: /^Re-roll/ })).toBeEnabled();
    // The hiring hold keeps the clock paused while the dialog is open.
    expect(pressed('Pause')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
  });

  it('5× runs five times as fast as 1×', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(1));
    mount(store);
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 4);
    });
    const at1 = store.getState().day - 1;

    fireEvent.click(screen.getByRole('button', { name: '5×' }));
    expect(pressed('5×')).toBe('true');
    const start = store.getState().day;
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 4);
    });
    expect(store.getState().day - start).toBe(5 * at1);
  });

  it('log entries follow the language and format money params', () => {
    const s = gameOnDay(30);
    s.log = [{ day: 30, tone: 'info', msg: { key: 'log.payroll', params: { amount: 2000 } } }];
    const store = createGameStore(s);
    const view = mount(store);
    expect(screen.getByText('Paid $2,000 in salaries and rent.')).toBeInTheDocument();

    view.unmount();
    mount(store, { ...baseSettings, lang: 'zh-Hant' });
    expect(screen.getByText('支付薪資和房租 $2,000。')).toBeInTheDocument();
  });

  it('log entries name cities in the language and format rent as money', () => {
    const s = gameOnDay(30);
    s.log = [{ day: 30, tone: 'good', msg: { key: 'log.officeOpened', params: { city: 'LAX', rent: 3600 } } }];
    const store = createGameStore(s);
    const view = mount(store);
    expect(screen.getByText('Opened an office in Los Angeles. Rent is $3,600 a month.')).toBeInTheDocument();

    view.unmount();
    mount(store, { ...baseSettings, lang: 'zh-Hant' });
    expect(screen.getByText('在洛杉磯開了辦公室，月租 $3,600。')).toBeInTheDocument();
  });

  it('settings changes are reported', () => {
    const { onSettingsChange } = mount(createGameStore(gameOnDay(1)));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'zh-Hans' } });
    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, lang: 'zh-Hans' });
    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'dark' } });
    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, theme: 'dark' });
    fireEvent.click(screen.getByLabelText('Pause for big moments'));
    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, autoPause: false });
  });

  it('switching the tutorial off in settings shows every part at once, without notes or dots', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    s.day = 60;
    revealPart(s, 'deptUpgrades', { note: true });
    const launch: NewsCard = { kind: 'launch', productId: 'gofreightFms', form: 'news', params: {} };
    s.cards.push(launch);
    const store = createGameStore(s);
    const { onSettingsChange } = mount(store, { ...baseSettings, tutorial: true });

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const box = screen.getByRole('checkbox', { name: 'Tutorial' });
    expect(box).toBeChecked();
    fireEvent.click(box);

    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, tutorial: false });
    const after = store.getState();
    expect(after.guidance).toBeNull();
    expect(GUIDE_PARTS.every((p) => isRevealed(after, p) && !isFresh(after, p))).toBe(true);
    // The queued note goes; the launch card stays, and the news pause with it.
    expect(after.cards).toEqual([launch]);
    expect(after.pauseReasons).toContain('news');
  });

  it('switching the tutorial on in settings changes only the setting', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    s.day = 60;
    const store = createGameStore(s);
    const { onSettingsChange } = mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tutorial' }));
    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, tutorial: true });
    expect(store.getState().guidance).toBeNull();
  });

  /** A tutorial-on game past its tour on `day`, with `parts` already shown. */
  function guidedRun(day: number, parts: readonly GuidePart[]) {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    s.day = day;
    for (const part of parts) revealPart(s, part, { note: false });
    return s;
  }

  it('a guided run continued with the tutorial off reads ticked while parts are hidden; unticking shows them all', () => {
    // The player unticked "Show me around" on the setup screen, then continued this guided save.
    const store = createGameStore(guidedRun(70, ['deptUpgrades']));
    const { onSettingsChange } = mount(store, { ...baseSettings, tutorial: false });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const box = screen.getByRole('checkbox', { name: 'Tutorial' });
    expect(box).toBeChecked();

    // Another setting changed meanwhile keeps the stored tutorial setting as it is.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pause for big moments' }));
    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, autoPause: !baseSettings.autoPause, tutorial: false });
    expect(store.getState().guidance).not.toBeNull();

    fireEvent.click(box);
    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, tutorial: false });
    const after = store.getState();
    expect(after.guidance).toBeNull();
    expect(GUIDE_PARTS.every((p) => isRevealed(after, p))).toBe(true);
  });

  it.each([false, true])('a guided run with every part shown reads the stored tutorial setting (%s)', (stored) => {
    const store = createGameStore(guidedRun(360, GUIDE_PARTS));
    mount(store, { ...baseSettings, tutorial: stored });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Tutorial' }).checked).toBe(stored);
  });

  it('ticking the tutorial back on in a run switched off changes only the setting', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    s.day = 70;
    endGuidance(s);
    const store = createGameStore(s);
    const { onSettingsChange } = mount(store, { ...baseSettings, tutorial: false });
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const box = screen.getByRole('checkbox', { name: 'Tutorial' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(onSettingsChange).toHaveBeenLastCalledWith({ ...baseSettings, tutorial: true });
    expect(store.getState().guidance).toBeNull();
  });

  it('New game asks first', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { onNewGame } = mount(createGameStore(gameOnDay(1)));
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'New game' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(onNewGame).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'New game' }));
    expect(onNewGame).toHaveBeenCalledOnce();
  });

  it('the gear opens a modal settings panel; Escape closes it and focus returns to the gear', () => {
    mount(createGameStore(gameOnDay(1)));
    expect(screen.queryByLabelText('Language')).not.toBeInTheDocument();
    const gear = screen.getByRole('button', { name: 'Settings' });
    gear.focus();
    fireEvent.click(gear);

    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(gear.closest('[inert]')).not.toBeNull();
    expect(within(dialog).getByLabelText('Language')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Theme')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Pause for big moments')).toHaveAccessibleDescription(
      'Year-end reports, news cards, new-feature notes, hiring and the software and upgrade screens pause the game.',
    );
    expect(within(dialog).getByRole('checkbox', { name: 'Tutorial' })).toHaveAccessibleDescription(
      'Shows the next new game around and brings in upgrades and software step by step. Turning it off shows everything now.',
    );

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.querySelector('[inert]')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings' }));
  });

  it('the year end waits while Settings is open; once it closes the report takes focus', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(359));
    const { container } = mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBe(359);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 2);
    });
    expect(store.getState().day).toBe(360);
    const report = screen.getByRole('dialog', { name: 'Year 1 report' });
    expect(report.contains(document.activeElement)).toBe(true);
    expect(screen.getByRole('button', { name: 'Settings' }).closest('[inert]')).not.toBeNull();

    fireEvent.click(within(report).getByRole('button', { name: 'Continue' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
    const active = document.activeElement as HTMLElement;
    expect(active).not.toBe(document.body);
    expect(container.contains(active)).toBe(true);
    expect(active.closest('[inert]')).toBeNull();
  });

  it('changing the language in the settings panel updates the game', () => {
    const store = createGameStore(gameOnDay(1));
    let settings = baseSettings;
    const view = render(<Harness store={store} initial={baseSettings} onChange={(s) => (settings = s)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'zh-Hant' } });
    expect(settings.lang).toBe('zh-Hant');
    expect(screen.getByRole('dialog', { name: '設定' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '業務' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '關閉' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '設定' }));
    view.unmount();
  });
  /** A matchMedia stand-in where exactly `matching` queries match. */
  function stubMedia(...matching: string[]) {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: matching.includes(q),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  }
  const COARSE = '(any-pointer: coarse)';
  const FINE = '(any-pointer: fine)';
  const HOVER = '(any-hover: hover)';
  const shortcutsButton = () => screen.queryByRole('button', { name: 'Keyboard shortcuts' });

  it('the keyboard-shortcuts button is left out on a touch-only device; the keys still work', () => {
    stubMedia(COARSE);
    mount(createGameStore(gameOnDay(1)));
    expect(shortcutsButton()).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it.each([
    ['a mouse', [FINE, HOVER]],
    ['touch with a mouse or trackpad too', [COARSE, FINE, HOVER]],
    ['touch with a pen that cannot hover', [COARSE, FINE]],
    ['touch with some other input that hovers', [COARSE, HOVER]],
    ['no pointer reported at all', []],
  ])('the keyboard-shortcuts button shows with %s', (_, matching) => {
    stubMedia(...matching);
    mount(createGameStore(gameOnDay(1)));
    expect(shortcutsButton()).toBeInTheDocument();
  });

  describe('tapping the backdrop', () => {
    it('closes the hiring dialog and restores the speed, like Close', () => {
      const store = createGameStore(gameOnDay(1));
      mount(store);
      fireEvent.click(screen.getByRole('button', { name: '3×' }));
      fireEvent.click(hireButton('Sales'));
      const dialog = screen.getByRole('dialog', { name: 'Hiring · Sales' });
      expect(pressed('Pause')).toBe('true');

      // Presses inside the dialog, or starting inside and released outside, leave it open.
      fireEvent.pointerDown(dialog);
      fireEvent.click(dialog);
      fireEvent.pointerDown(within(dialog).getByRole('heading', { name: 'Hiring · Sales' }));
      fireEvent.click(dialog.parentElement!);
      expect(screen.getByRole('dialog', { name: 'Hiring · Sales' })).toBeInTheDocument();

      tapBackdrop(dialog);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(store.getState().hiring).toBeNull();
      expect(pressed('3×')).toBe('true');
    });

    it('continues from the year report, like Continue', () => {
      const store = createGameStore(pausedAtYearEnd(REPORT));
      mount(store);
      tapBackdrop(screen.getByRole('dialog', { name: 'Year 1 report' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(store.getState().pauseReasons).toEqual([]);
      expect(pressed('1×')).toBe('true');
    });

    it('closes the settings panel and the shortcut list', () => {
      mount(createGameStore(gameOnDay(1)));
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
      tapBackdrop(screen.getByRole('dialog', { name: 'Settings' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Settings' }));

      fireEvent.keyDown(document.body, { key: '?' });
      tapBackdrop(screen.getByRole('dialog', { name: 'Keyboard shortcuts' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});

describe('GameScreen: software and launch cards', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const LAUNCH: NewsCard = { kind: 'launch', productId: 'gofreightFms', form: 'news', params: {} };
  /** Seed 1's GoFreight FMS launch day, with its card waiting. */
  function launchWaiting(cards: NewsCard[] = [LAUNCH]) {
    const s = gameOnDay(735);
    s.cards = cards;
    s.pauseReasons = ['news'];
    return s;
  }
  const dialogs = () => screen.queryAllByRole('dialog').map((d) => d.querySelector('h2')?.textContent);

  it('W and the Software button open the software dialog, which holds the clock with "Pause for big moments" on', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(1));
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: '3×' }));
    fireEvent.keyDown(document.body, { key: 'w', code: 'KeyW' });
    const dialog = screen.getByRole('dialog', { name: 'Software' });
    expect(dialog).toHaveTextContent('The clock is paused while this is open.');
    expect(pressed('Pause')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBe(1);

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('3×')).toBe('true');

    const button = screen.getByRole('button', { name: 'Software' });
    expect(button).toHaveAttribute('aria-keyshortcuts', 'W');
    fireEvent.click(button);
    expect(screen.getByRole('dialog', { name: 'Software' })).toBeInTheDocument();
  });

  it('the overhead tag opens Software as its button does, and the screen says the same percentage', () => {
    vi.useFakeTimers();
    stubWidth(false);
    const store = createGameStore(withOverheadAt(gameOnDay(100), 'o1'));
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: '3×' }));
    const tag = within(screen.getByRole('region', { name: 'Operations' })).getByRole('button', {
      name: /^Spreadsheet overhead \+\d+%$/,
    });
    const pct = /\+(\d+)%/.exec(tag.textContent!)![1];
    fireEvent.click(tag);
    const dialog = screen.getByRole('dialog', { name: 'Software' });
    expect(dialog).toHaveTextContent(`Any FMS ends spreadsheet overhead (now +${pct}% in Taipei).`);
    // The clock holds while it's open and comes back at the speed it had, as with the Software button.
    expect(pressed('Pause')).toBe('true');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('3×')).toBe('true');
  });

  it('closing the software dialog opened with W puts focus back without opening the tooltip; Tab still opens it', async () => {
    focusVisibleLikeChromium();
    const user = userEvent.setup();
    mount(createGameStore(gameOnDay(1)));
    const button = screen.getByRole('button', { name: 'Software' });
    await user.click(button);
    await user.click(within(screen.getByRole('dialog', { name: 'Software' })).getByRole('button', { name: 'Close' }));
    expect(document.activeElement).toBe(button);
    await user.keyboard('w');
    expect(screen.getByRole('dialog', { name: 'Software' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    // Closed with Enter on Close, too.
    await user.keyboard('w');
    act(() => within(screen.getByRole('dialog', { name: 'Software' })).getByRole('button', { name: 'Close' }).focus());
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await user.tab({ shift: true });
    await user.tab();
    expect(document.activeElement).toBe(button);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Software (W)');
  });

  it('with "Pause for big moments" off the software dialog leaves the clock running, and says so', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(1));
    mount(store, { ...baseSettings, autoPause: false });
    fireEvent.click(screen.getByRole('button', { name: '3×' }));
    fireEvent.keyDown(document.body, { key: 'w', code: 'KeyW' });
    const dialog = screen.getByRole('dialog', { name: 'Software' });
    expect(dialog).toHaveTextContent('The clock keeps running.');
    expect(dialog).not.toHaveTextContent('The clock is paused while this is open.');
    expect(pressed('3×')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBeGreaterThan(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(pressed('3×')).toBe('true');
  });

  it('the shortcut list has W for the software', () => {
    mount(createGameStore(gameOnDay(1)));
    fireEvent.keyDown(document.body, { key: '?' });
    const row = within(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).getByText('Software').closest('.hotkey-row')!;
    expect(row).toHaveTextContent('W');
  });

  it('a launch day stops the clock with its card instead of the banner', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(733));
    mount(store);
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 4);
    });
    expect(store.getState().day).toBe(735);
    const card = screen.getByRole('dialog', { name: 'New software: GoFreight FMS' });
    expect(card).toHaveTextContent('Startup GoFreight launches a cloud FMS.');
    expect(card).toHaveTextContent(`$${B.software.products.gofreightFms.price} / shipment`);
    expect(card).not.toHaveTextContent('The clock is paused');
    expect(card.contains(document.activeElement)).toBe(true);
    expect(pressed('Pause')).toBe('true');
    expect(screen.queryByText('News for your company. Have a look, then play on.')).not.toBeInTheDocument();
  });

  it('See software dismisses the card and opens the software screen; Later only dismisses', () => {
    vi.useFakeTimers();
    const store = createGameStore(launchWaiting());
    mount(store);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'New software: GoFreight FMS' })).getByRole('button', { name: 'See software' }));
    expect(store.getState().cards).toEqual([]);
    expect(store.getState().pauseReasons).toEqual([]);
    const software = screen.getByRole('dialog', { name: 'Software' });
    expect(within(software).getByRole('listitem', { name: 'GoFreight FMS' })).toBeInTheDocument();
    expect(dialogs()).toEqual(['Software']);
    expect(pressed('Pause')).toBe('true');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 2);
    });
    expect(store.getState().day).toBeGreaterThan(735);

    const later = createGameStore(launchWaiting());
    cleanup();
    mount(later);
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(later.getState().cards).toEqual([]);
    expect(later.getState().pauseReasons).toEqual([]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
  });

  it('a second card waits its turn, and the clock stays paused until the last one', () => {
    const rms: NewsCard = { kind: 'launch', productId: 'gofreightRms', form: 'agent', params: { agent: 'Quaybristle Cargo', city: 'HAM' } };
    const store = createGameStore(launchWaiting([LAUNCH, rms]));
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    const card = screen.getByRole('dialog', { name: 'New software: GoFreight RMS' });
    expect(card).toHaveTextContent('From your agent');
    expect(card).toHaveTextContent('Your Hamburg agent, Quaybristle Cargo, now quotes with GoFreight RMS and recommends it.');
    expect(pressed('Pause')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
  });

  it('the While-you-were-away card lists what launched', () => {
    const s = gameOnDay(1500);
    s.cards = [{ kind: 'away', productIds: ['gofreightFms', 'gofreightRms'] }];
    s.pauseReasons = ['news'];
    mount(createGameStore(s));
    const card = screen.getByRole('dialog', { name: 'While you were away' });
    expect(card).toHaveTextContent('GoFreight launched FMS and RMS.');
    const fms = B.software.products.gofreightFms;
    expect(card).toHaveTextContent(
      `GoFreight FMS: Ops tasks need ${Math.round((1 - fms.opsWorkloadMul) * 100)}% less work. Ops and Accounting: ` +
        `+${fms.capacityAdd} open tasks per person`,
    );
    const rms = B.software.products.gofreightRms;
    expect(card).toHaveTextContent(
      `GoFreight RMS: Sales ${Math.round((rms.speedMul - 1) * 100)}% faster and win chance ` +
        `+${Math.round(rms.winBonus * 100)} points · $${rms.price} / shipment`,
    );
    expect(card).toHaveTextContent('Spreadsheet overhead comes in gently over the next 90 days.');
    expect(card).not.toHaveTextContent('The clock is paused');
  });

  it('no launch card says the clock is paused, in any form, for any product', () => {
    const products = ['gofreightFms', 'gofreightRms', 'gofreightAi'] as const;
    const forms = ['news', 'agent', 'customer', 'tradeShow'] as const;
    for (const productId of products) {
      for (const form of forms) {
        cleanup();
        const card: NewsCard = { kind: 'launch', productId, form, params: { agent: 'Quaybristle Cargo', city: 'HAM', customer: 'Brightwell Trading' } };
        mount(createGameStore(launchWaiting([card])));
        const dialog = screen.getByRole('dialog', { name: /^New software: / });
        expect(dialog).toHaveTextContent('See software');
        expect(dialog).not.toHaveTextContent('The clock is paused');
        expect(dialog.querySelector('.launch-clock')).toBeNull();
      }
    }
  });

  it('the card and the year report never show at once', () => {
    const s = gameOnDay(720);
    s.pauseReasons = ['yearEnd', 'news'];
    s.yearReports = [{ ...REPORT, year: 2 }];
    s.cards = [LAUNCH];
    const store = createGameStore(s);
    mount(store);
    expect(dialogs()).toEqual(['New software: GoFreight FMS']);
    fireEvent.click(screen.getByRole('button', { name: 'See software' }));
    expect(dialogs()).toEqual(['Software']);
    // The report waits for the software screen too, and the clock stays stopped for it.
    expect(store.getState().pauseReasons).toEqual(['yearEnd']);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(dialogs()).toEqual(['Year 2 report']);
    expect(pressed('Pause')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(dialogs()).toEqual([]);
    expect(store.getState().pauseReasons).toEqual([]);
    expect(pressed('1×')).toBe('true');
  });

  it('a launch on a year-end day shows the card, then the report', () => {
    vi.useFakeTimers();
    let seed = 1;
    while (launchDays(seed, 'normal').gofreightFms !== 720) seed += 1;
    const s = createGame({ seed, homePortId: 'TPE', mode: 'normal' });
    s.day = 719;
    const store = createGameStore(s);
    mount(store);
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBe(720);
    expect([...store.getState().pauseReasons].sort()).toEqual(['news', 'yearEnd']);
    expect(dialogs()).toEqual(['New software: GoFreight FMS']);
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(dialogs()).toEqual(['Year 2 report']);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(dialogs()).toEqual([]);
  });

  it('with "Pause for big moments" off a launch card still pops up and the game keeps running', () => {
    vi.useFakeTimers();
    const store = createGameStore(gameOnDay(733));
    mount(store, { ...baseSettings, autoPause: false });
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    const card = screen.getByRole('dialog', { name: 'New software: GoFreight FMS' });
    expect(card).toHaveTextContent('“Pause for big moments” is off, so the game keeps running.');
    const day = store.getState().day;
    expect(day).toBeGreaterThanOrEqual(735);
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 2);
    });
    expect(store.getState().day).toBeGreaterThan(day);
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().cards).toEqual([]);
    expect(store.getState().pauseReasons).not.toContain('news');
    expect(pressed('1×')).toBe('true');
  });

  it('the card waits for an open dialog, like the year report', () => {
    const store = createGameStore(launchWaiting());
    store.update((s) => {
      startHiring(s, nextDayEffects(s), 'o1', 'sales');
    });
    mount(store);
    expect(dialogs()).toEqual(['Hiring · Sales']);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(dialogs()).toEqual(['New software: GoFreight FMS']);
  });
});

describe('GameScreen: buying upgrades', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const row = (dialog: HTMLElement, name: string) => within(dialog).getByText(name, { selector: '.up-title' }).closest('li')!;
  /** A track's row of levels, as a screen reader names it, and the levels drawn filled. */
  const levelsOwned = (item: HTMLElement) => within(item).getByRole('img').getAttribute('aria-label');
  const filled = (item: HTMLElement) => [...item.querySelectorAll('.up-pip.is-owned')].map((p) => p.textContent);
  /** One level's line in a track: owned, next or locked, and its visible text (stand-ins left out). */
  const levelLine = (item: HTMLElement, level: number) => {
    const line = item.querySelector<HTMLElement>(`.up-level[data-level="${level}"]`)!;
    const parts = [...line.querySelectorAll(':scope > *, .up-level-tag > *')].filter(
      (el) => !el.classList.contains('up-level-tag') && !el.classList.contains('is-placeholder'),
    );
    return {
      state: ['is-owned', 'is-next', 'is-locked'].find((c) => line.classList.contains(c)),
      text: parts.map((el) => el.textContent).filter(Boolean).join(' '),
    };
  };
  const cost = (item: HTMLElement) => {
    const el = item.querySelector('.up-cost')!;
    return el.classList.contains('is-placeholder') ? null : el.textContent;
  };

  it('a track shows its whole row of levels: owned ones filled, the next with its price and Buy, later ones locked', () => {
    stubWidth(false);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(within(switcher()).getByRole('button', { name: 'Office upgrades' }));
    const dialog = screen.getByRole('dialog', { name: 'Taipei office upgrades' });
    const equipment = row(dialog, 'Office equipment');
    // Nothing owned: I ○ II ○ III ○, level I next, II and III locked behind the level before each.
    expect(within(equipment).getByRole('img').textContent).toBe('IIIIII');
    expect(filled(equipment)).toEqual([]);
    expect([1, 2, 3].map((l) => levelLine(equipment, l))).toEqual([
      { state: 'is-next', text: 'I Staff +3% faster' },
      { state: 'is-locked', text: 'II Staff +6% faster after level I' },
      { state: 'is-locked', text: 'III Staff +10% faster after level II' },
    ]);
    expect(cost(equipment)).toBe('$2,000');
    expect(within(equipment).getAllByRole('button', { name: 'Buy' })).toHaveLength(1);

    fireEvent.click(within(equipment).getByRole('button', { name: 'Buy' }));
    fireEvent.click(within(equipment).getByRole('button', { name: 'Buy' }));
    // I ● II ● III ○: II acts now, III is next at $7,000.
    expect(filled(equipment)).toEqual(['I', 'II']);
    expect(levelsOwned(equipment)).toBe('2 of 3 levels owned');
    expect([1, 2, 3].map((l) => levelLine(equipment, l))).toEqual([
      { state: 'is-owned', text: 'I Staff +3% faster' },
      { state: 'is-owned', text: 'II Staff +6% faster now' },
      { state: 'is-next', text: 'III Staff +10% faster' },
    ]);
    expect(cost(equipment)).toBe('$7,000');

    // The whole track: every level filled, "All levels ✓" in Buy's place, and no price left to pay.
    fireEvent.click(within(equipment).getByRole('button', { name: 'Buy' }));
    expect(store.getState().upgrades.map((u) => u.level)).toEqual([1, 2, 3]);
    expect(filled(equipment)).toEqual(['I', 'II', 'III']);
    expect(levelsOwned(equipment)).toBe('3 of 3 levels owned');
    expect(levelLine(equipment, 3)).toEqual({ state: 'is-owned', text: 'III Staff +10% faster now' });
    expect(within(equipment).queryByRole('button', { name: 'Buy' })).not.toBeInTheDocument();
    expect(equipment.querySelector('.is-bought')).toHaveTextContent('All levels ✓');
    expect(document.activeElement).toBe(equipment.querySelector('.is-bought'));
    expect(cost(equipment)).toBeNull();

    // The company website, a two-level track with monthly costs, shows the same way.
    const website = row(dialog, 'Company website');
    expect([1, 2].map((l) => levelLine(website, l))).toEqual([
      { state: 'is-next', text: 'I Requests +10%' },
      { state: 'is-locked', text: 'II Requests +20% after level I' },
    ]);
    expect(cost(website)).toBe('$3,000 + $150 / mo');
  });

  it('office upgrades buy for the office on screen and a track moves on to its next level', () => {
    stubWidth(false);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: '3×' }));
    fireEvent.click(officeButton('Singapore'));
    fireEvent.click(within(switcher()).getByRole('button', { name: 'Office upgrades' }));
    const dialog = screen.getByRole('dialog', { name: 'Singapore office upgrades' });
    expect(dialog).toHaveTextContent('The clock is paused while this is open.');
    expect(pressed('Pause')).toBe('true');

    const equipment = () => row(dialog, 'Office equipment');
    expect(levelsOwned(equipment())).toBe('0 of 3 levels owned');
    expect(levelLine(equipment(), 1)).toEqual({ state: 'is-next', text: 'I Staff +3% faster' });
    expect(cost(equipment())).toBe('$2,000');
    fireEvent.click(within(equipment()).getByRole('button', { name: 'Buy' }));
    expect(store.getState().upgrades).toEqual([
      { upgradeId: 'officeEquipment', officeId: 'o90', level: 1, startDay: 10, endDay: null },
    ]);
    expect(store.getState().cash).toBe(1_000_000 - 2000);
    // Level I is owned and acting now; II is next, at its own price.
    expect(levelsOwned(equipment())).toBe('1 of 3 levels owned');
    expect(levelLine(equipment(), 1)).toEqual({ state: 'is-owned', text: 'I Staff +3% faster now' });
    expect(levelLine(equipment(), 2)).toEqual({ state: 'is-next', text: 'II Staff +6% faster' });
    expect(cost(equipment())).toBe('$4,000');

    // A single item turns its Buy into "Bought ✓"; a timed one into "Running" with the months left.
    const espresso = row(dialog, 'Espresso machine');
    expect(espresso).toHaveTextContent('$1,500 + $100 / mo');
    fireEvent.click(within(espresso).getByRole('button', { name: 'Buy' }));
    expect(within(espresso).queryByRole('button', { name: 'Buy' })).not.toBeInTheDocument();
    expect(espresso).toHaveTextContent('Bought ✓');
    const booth = row(dialog, 'Trade-show booth');
    // The booth runs B.upgrades.tradeShow.days from day 10: its months and last day come from balance.
    const months = B.upgrades.tradeShow.days / B.daysPerMonth;
    const left = `${months} months left (ends day ${10 + B.upgrades.tradeShow.days})`;
    expect(booth).toHaveTextContent(`Timed · ${months} months`);
    expect(within(booth).getByText(left)).toHaveClass('is-placeholder');
    fireEvent.click(within(booth).getByRole('button', { name: 'Buy' }));
    expect(booth).toHaveTextContent('Running');
    expect(within(booth).getByText(left)).not.toHaveClass('is-placeholder');

    // Taipei's own list is untouched.
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(pressed('3×')).toBe('true');
    fireEvent.click(officeButton('Taipei'));
    fireEvent.click(within(switcher()).getByRole('button', { name: 'Office upgrades' }));
    const taipei = screen.getByRole('dialog', { name: 'Taipei office upgrades' });
    expect(levelsOwned(row(taipei, 'Office equipment'))).toBe('0 of 3 levels owned');
    expect(within(row(taipei, 'Espresso machine')).getByRole('button', { name: 'Buy' })).toBeEnabled();
  });

  it('an item you cannot afford has its Buy off, with the cash on hand', () => {
    stubWidth(false);
    const s = gameOnDay(1);
    s.cash = 1000;
    mount(createGameStore(s));
    fireEvent.click(within(switcher()).getByRole('button', { name: 'Office upgrades' }));
    const buy = within(row(screen.getByRole('dialog'), 'Espresso machine')).getByRole('button', { name: 'Buy' });
    expect(buy).toBeDisabled();
    const tip = document.getElementById(buy.getAttribute('aria-describedby')!.split(' ').at(-1)!)!;
    expect(tip).toHaveTextContent('Not enough cash: you have $1,000.');
  });

  it('switching overtime off shows it off at once', () => {
    stubWidth(false);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: 'Upgrades' }));
    const dialog = screen.getByRole('dialog', { name: 'Company upgrades and policies' });
    expect(pressed('Pause')).toBe('true');
    const overtime = within(dialog).getByRole('switch', { name: 'Overtime' });
    expect(overtime).toHaveAttribute('aria-checked', 'false');
    expect(row(dialog, 'Overtime')).toHaveTextContent('costs: salaries +10%');
    fireEvent.click(overtime);
    expect(overtime).toHaveAttribute('aria-checked', 'true');
    expect(overtime).toHaveTextContent('On');
    expect(store.getState().upgrades).toEqual([
      { upgradeId: 'overtime', officeId: null, level: 1, startDay: 10, endDay: null },
    ]);
    fireEvent.click(overtime);
    expect(overtime).toHaveAttribute('aria-checked', 'false');
    expect(overtime).toHaveTextContent('Off');
    expect(store.getState().upgrades[0].endDay).toBe(10);
  });

  it('video calls show as locked with one office', () => {
    stubWidth(false);
    const s = gameOnDay(1);
    s.cash = 1_000_000;
    const store = createGameStore(s);
    mount(store);
    // U opens the company upgrades, as its tooltip says.
    const button = screen.getByRole('button', { name: 'Upgrades' });
    expect(button).toHaveAttribute('aria-keyshortcuts', 'U');
    fireEvent.keyDown(document.body, { key: 'u', code: 'KeyU' });
    const dialog = screen.getByRole('dialog', { name: 'Company upgrades and policies' });
    const calls = row(dialog, 'Inter-office video calls');
    expect(calls).toHaveTextContent('Unlocks once you have 2 offices');
    expect(calls).toHaveTextContent('+ $400 / mo');
    expect(within(calls).getByRole('button', { name: 'Buy' })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));

    act(() => store.update((d) => void addOffice(d, 'o90', 'SIN')));
    fireEvent.keyDown(document.body, { key: 'u', code: 'KeyU' });
    const again = row(screen.getByRole('dialog'), 'Inter-office video calls');
    expect(again).not.toHaveTextContent('Unlocks');
    fireEvent.click(within(again).getByRole('button', { name: 'Buy' }));
    expect(again).toHaveTextContent('Bought ✓');
  });

  it("buying in the Sales header records it for the office on screen's Sales, and its Buy turns Bought ✓", () => {
    stubWidth(false);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(officeButton('Singapore'));
    const salesUps = () =>
      within(screen.getByRole('region', { name: 'Sales' })).getByRole('button', { name: 'Sales upgrades' });
    fireEvent.click(salesUps());
    const pop = screen.getByRole('dialog', { name: 'Sales upgrades' });
    const headsets = row(pop, 'Headsets');
    fireEvent.click(within(headsets).getByRole('button', { name: 'Buy' }));
    expect(store.getState().upgrades).toEqual([
      { upgradeId: 'headsets', officeId: 'o90', level: 1, startDay: 10, endDay: null },
    ]);
    expect(store.getState().cash).toBe(1_000_000 - 1200);
    expect(headsets).toHaveTextContent('Bought ✓');
    expect(within(headsets).queryByRole('button', { name: 'Buy' })).not.toBeInTheDocument();

    // Taipei's Sales still offers it.
    fireEvent.keyDown(pop, { key: 'Escape' });
    fireEvent.click(officeButton('Taipei'));
    fireEvent.click(salesUps());
    const taipei = screen.getByRole('dialog', { name: 'Sales upgrades' });
    expect(within(row(taipei, 'Headsets')).getByRole('button', { name: 'Buy' })).toBeEnabled();
  });

  describe('switching offices inside office upgrades', () => {
    const officeUps = () => within(switcher()).getByRole('button', { name: 'Office upgrades' });
    /** The window's own office row, as the board's: a group named Offices with a chip per office between two arrows. */
    const rowIn = (dialog: HTMLElement) => within(dialog).getByRole('group', { name: 'Offices' });
    const chip = (dialog: HTMLElement, city: string) =>
      within(rowIn(dialog)).getByRole('button', { name: new RegExp(`^${city}`) });
    const selected = (dialog: HTMLElement) =>
      within(rowIn(dialog)).getAllByRole('button', { pressed: true }).map((b) => b.textContent);
    /** Nothing but the ✕ beside the title: the old arrows by the title are gone. */
    const ribbonButtons = (dialog: HTMLElement) =>
      [...dialog.querySelectorAll('.ribbon button')].map((b) => b.getAttribute('aria-label'));

    it('with one office the window has no office row', () => {
      stubWidth(false);
      mount(createGameStore(gameOnDay(10)));
      fireEvent.click(officeUps());
      const dialog = screen.getByRole('dialog', { name: 'Taipei office upgrades' });
      expect(within(dialog).queryByRole('group', { name: 'Offices' })).not.toBeInTheDocument();
      expect(within(dialog).queryByRole('button', { name: /office$/ })).not.toBeInTheDocument();
      expect(ribbonButtons(dialog)).toEqual(['Close']);
      // [ and ] do nothing there either.
      fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
      expect(screen.getByRole('dialog', { name: 'Taipei office upgrades' })).toBe(dialog);
    });

    it("shows the board's office row under its header; a chip selects that office in place, and the board follows", () => {
      vi.useFakeTimers();
      stubWidth(false);
      const s = threeOffices();
      s.upgrades.push({ upgradeId: 'officeEquipment', officeId: 'o90', level: 1, startDay: 5, endDay: null });
      const store = createGameStore(s);
      mount(store);
      fireEvent.click(screen.getByRole('button', { name: '3×' }));
      fireEvent.click(officeUps());
      const dialog = screen.getByRole('dialog', { name: 'Taipei office upgrades' });
      // One control: the row under the header, none by the title.
      expect(ribbonButtons(dialog)).toEqual(['Close']);
      const officeRow = rowIn(dialog);
      expect(dialog.querySelector('.ribbon')!.compareDocumentPosition(officeRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(officeRow.compareDocumentPosition(dialog.querySelector('.up-list')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Every office by name, the one on screen pressed, the owner's star on Taipei, and the board's arrows with their keys.
      expect(within(officeRow).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual([
        'Previous office',
        expect.stringMatching(/^⌂★Taipei/),
        expect.stringMatching(/^●Singapore/),
        expect.stringMatching(/^●Houston/),
        'Next office',
      ]);
      expect(selected(dialog)).toEqual([expect.stringContaining('Taipei')]);
      expect(within(officeRow).getByRole('button', { name: 'Previous office' })).toHaveAttribute('aria-keyshortcuts', '[');
      expect(within(officeRow).getByRole('button', { name: 'Next office' })).toHaveAttribute('aria-keyshortcuts', ']');
      expect(within(officeRow).getByRole('button', { name: 'Next office' })).toHaveAccessibleDescription('Next office (])');
      expect(levelsOwned(row(dialog, 'Office equipment'))).toBe('0 of 3 levels owned');

      // Singapore's chip: the same window, now Singapore's, with Singapore's levels; focus stays on the chip.
      const singapore = chip(dialog, 'Singapore');
      singapore.focus();
      fireEvent.click(singapore);
      expect(screen.getByRole('dialog', { name: 'Singapore office upgrades' })).toBe(dialog);
      expect(selected(dialog)).toEqual([expect.stringContaining('Singapore')]);
      expect(levelsOwned(row(dialog, 'Office equipment'))).toBe('1 of 3 levels owned');
      expect(document.activeElement).toBe(singapore);
      // Buying there buys for Singapore.
      fireEvent.click(within(row(dialog, 'Office equipment')).getByRole('button', { name: 'Buy' }));
      expect(store.getState().upgrades.filter((u) => u.upgradeId === 'officeEquipment')).toEqual([
        { upgradeId: 'officeEquipment', officeId: 'o90', level: 1, startDay: 5, endDay: null },
        { upgradeId: 'officeEquipment', officeId: 'o90', level: 2, startDay: 10, endDay: null },
      ]);

      // The row's arrows wrap as on the board: previous twice goes Taipei, then Houston.
      fireEvent.click(within(rowIn(dialog)).getByRole('button', { name: 'Previous office' }));
      fireEvent.click(within(rowIn(dialog)).getByRole('button', { name: 'Previous office' }));
      expect(screen.getByRole('dialog', { name: 'Houston office upgrades' })).toBe(dialog);

      // The clock stayed held throughout; closing brings it back at 3×, with Houston on the board.
      act(() => {
        vi.advanceTimersByTime(B.dayMs * 3);
      });
      expect(store.getState().day).toBe(10);
      expect(pressed('Pause')).toBe('true');
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(pressed('3×')).toBe('true');
      expect(officeButton('Houston')).toHaveAttribute('aria-pressed', 'true');
    });

    it("[ and ] step and wrap inside the window, putting focus on the chip of the office now selected", () => {
      stubWidth(false);
      mount(createGameStore(threeOffices()));
      fireEvent.click(officeButton('Singapore'));
      fireEvent.keyDown(document.body, { key: 'U', code: 'KeyU', shiftKey: true });
      const dialog = screen.getByRole('dialog', { name: 'Singapore office upgrades' });
      fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
      expect(screen.getByRole('dialog', { name: 'Houston office upgrades' })).toBe(dialog);
      expect(document.activeElement).toBe(chip(dialog, 'Houston'));
      fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
      expect(screen.getByRole('dialog', { name: 'Taipei office upgrades' })).toBe(dialog);
      expect(document.activeElement).toBe(chip(dialog, 'Taipei'));
      fireEvent.keyDown(document.body, { key: '[', code: 'BracketLeft' });
      expect(screen.getByRole('dialog', { name: 'Houston office upgrades' })).toBe(dialog);
      expect(document.activeElement).toBe(chip(dialog, 'Houston'));
      // The focus trap still holds: Tab from the last control goes back to the first, inside the window.
      fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
      expect(dialog.contains(document.activeElement)).toBe(true);
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(officeButton('Houston')).toHaveAttribute('aria-pressed', 'true');
    });

    it.each(['Software', 'Company upgrades and policies', 'Hiring · Sales'])('[ and ] do nothing in %s', (name) => {
      stubWidth(false);
      mount(createGameStore(threeOffices()));
      if (name === 'Software') fireEvent.keyDown(document.body, { key: 'w', code: 'KeyW' });
      else if (name === 'Hiring · Sales') fireEvent.click(hireButton('Sales'));
      else fireEvent.keyDown(document.body, { key: 'u', code: 'KeyU' });
      const dialog = screen.getByRole('dialog', { name });
      fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
      fireEvent.keyDown(document.body, { key: '[', code: 'BracketLeft' });
      fireEvent.keyDown(document.body, { key: '[', code: 'BracketLeft' });
      expect(screen.getByRole('dialog', { name })).toBe(dialog);
      fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(officeButton('Taipei')).toHaveAttribute('aria-pressed', 'true');
    });
  });

  it('the shortcut list has U for the company upgrades and 4 for a fourth candidate', () => {
    mount(createGameStore(gameOnDay(1)));
    fireEvent.keyDown(document.body, { key: '?' });
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Company upgrades and policies').closest('.hotkey-row')).toHaveTextContent('U');
    expect(within(dialog).getByText('Hire that candidate').closest('.hotkey-row')).toHaveTextContent('1234');
  });

  it('on the phone the department Upgrades open as a modal bottom sheet: the game body goes inert behind it', () => {
    stubWidth(true);
    const store = createGameStore(threeOffices());
    mount(store);
    fireEvent.click(screen.getByRole('tab', { name: /^Accounting/ }));
    const button = within(screen.getByRole('region', { name: 'Accounting' })).getByRole('button', { name: 'Accounting upgrades' });
    expect(document.querySelector('.game-body')).not.toHaveAttribute('inert');
    fireEvent.click(button);
    const sheet = screen.getByRole('dialog', { name: 'Accounting upgrades' });
    expect(sheet).toHaveClass('sheet');
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(document.querySelector('.game-body')).toHaveAttribute('inert');
    expect(sheet.closest('[inert]')).toBeNull();
    // The game's own keys are off meanwhile.
    fireEvent.keyDown(document.body, { key: 'u', code: 'KeyU' });
    expect(screen.queryByRole('dialog', { name: 'Company upgrades and policies' })).not.toBeInTheDocument();
    fireEvent.click(within(row(sheet, 'Printer that never jams')).getByRole('button', { name: 'Buy' }));
    expect(store.getState().upgrades).toEqual([
      { upgradeId: 'printer', officeId: 'o1', level: 1, startDay: 10, endDay: null },
    ]);
    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.querySelector('.game-body')).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(button);
  });

  it.each([
    ['company upgrades', true],
    ['company upgrades', false],
    ['office upgrades', true],
    ['office upgrades', false],
  ] as const)('the %s dialog follows "Pause for big moments" (on: %s), as the hiring dialog does', (which, autoPause) => {
    vi.useFakeTimers();
    stubWidth(false);
    const store = createGameStore(gameOnDay(1));
    mount(store, { ...baseSettings, autoPause });
    fireEvent.click(screen.getByRole('button', { name: '3×' }));
    if (which === 'company upgrades') fireEvent.click(screen.getByRole('button', { name: 'Upgrades' }));
    else fireEvent.click(within(switcher()).getByRole('button', { name: 'Office upgrades' }));
    const dialog = screen.getByRole('dialog');
    const day = store.getState().day;
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    if (autoPause) {
      expect(dialog).toHaveTextContent('The clock is paused while this is open.');
      expect(pressed('Pause')).toBe('true');
      expect(store.getState().day).toBe(day);
    } else {
      expect(dialog).toHaveTextContent('The clock keeps running.');
      expect(pressed('3×')).toBe('true');
      expect(store.getState().day).toBeGreaterThan(day);
    }
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(pressed('3×')).toBe('true');
  });
});

describe('GameScreen: expanding from the map', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const mapPin = (port: string) =>
    document.querySelector<SVGGElement>(`svg.world-map [role="button"][data-port="${port}"]`)!;
  /** A port with no office and no agent of the player's. */
  const uncovered = (s: GameState) =>
    (['DUR', ...Object.keys(PORTS)] as PortId[]).find(
      (p) => !s.offices.some((o) => o.portId === p) && !s.agents.some((a) => a.portId === p),
    )!;
  const viewedOffice = () => within(switcher()).getAllByRole('button', { pressed: true }).map((b) => b.getAttribute('data-office'));
  const sectionTab = (name: string) => within(screen.getByRole('tablist', { name: 'Sections' })).getByRole('tab', { name });
  /** Every department on screen (all three on a laptop, the one tab on the phone) says nobody works there. */
  const boardIsEmpty = () => {
    const depts = [...document.querySelectorAll<HTMLElement>('section.dept')];
    return (
      depts.length > 0 &&
      depts.every((d) => within(d).queryByText('Nobody works here yet. Hire someone, or move yourself here.') !== null)
    );
  };

  it.each([
    ['laptop', false],
    ['phone', true],
  ])('opening an office switches the board to the new office (%s)', (_name, narrow) => {
    stubWidth(narrow);
    const s = gameOnDay(10);
    s.cash = 1_000_000;
    const store = createGameStore(s);
    const port = uncovered(s);
    mount(store);
    // On the phone the player may be looking at another section; the new office's board comes up anyway.
    if (narrow) fireEvent.click(sectionTab('Money'));

    fireEvent.click(mapPin(port));
    const pop = screen.getByRole('dialog', { name: t('en', PORTS[port].cityKey) });
    // A bottom sheet on the phone, a card beside the pin on a laptop.
    expect(pop).toHaveClass(narrow ? 'is-sheet' : 'is-anchored');
    fireEvent.click(within(pop).getByRole('button', { name: 'Open office · $50,000' }));

    const opened = store.getState().offices.find((o) => o.portId === port)!;
    expect(opened).toBeDefined();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    if (narrow) expect(sectionTab('Offices')).toHaveAttribute('aria-selected', 'true');
    expect(viewedOffice()).toEqual([opened.id]);
    expect(boardIsEmpty()).toBe(true);
    expect(mapPin(port)).toHaveClass('is-viewed');
    expect(mapPin(s.offices[0].portId)).not.toHaveClass('is-viewed');
    // The board's Hire button posts a job ad for the new office.
    fireEvent.click(hireButton('Sales'));
    expect(store.getState().hiring?.officeId).toBe(opened.id);
  });

  it.each([
    ['laptop', false],
    ['phone', true],
  ])('an own-office pin switches the board and the switcher to that office, with no popup (%s)', (_name, narrow) => {
    stubWidth(narrow);
    mount(createGameStore(threeOffices()));
    if (narrow) fireEvent.click(sectionTab('Log'));
    expect(mapPin('TPE')).toHaveClass('is-viewed');

    fireEvent.click(mapPin('SIN'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    if (narrow) expect(sectionTab('Offices')).toHaveAttribute('aria-selected', 'true');
    expect(viewedOffice()).toEqual(['o90']);
    if (narrow) fireEvent.click(within(screen.getByRole('tablist', { name: 'Departments' })).getByRole('tab', { name: /^Operations/ }));
    expect(opsTasks()).toBe(2);
    expect(mapPin('SIN')).toHaveClass('is-viewed');
    expect(mapPin('TPE')).not.toHaveClass('is-viewed');

    // Enter on a focused office pin does the same; and the switcher moves the pin's ring.
    fireEvent.keyDown(mapPin('HOU'), { key: 'Enter', code: 'Enter' });
    expect(viewedOffice()).toEqual(['o91']);
    fireEvent.click(officeButton('Taipei'));
    expect(mapPin('TPE')).toHaveClass('is-viewed');
    expect(mapPin('HOU')).not.toHaveClass('is-viewed');
  });

  it('Space on a focused plain port or agent pin pauses the game and resumes it, and opens no popup', () => {
    vi.useFakeTimers();
    stubWidth(false);
    const s = gameOnDay(10);
    s.cash = 1_000_000;
    // A known plain port and a known agent pin, both set up here rather than taken from the starter agents.
    const plain: PortId = 'DUR';
    const agentPort: PortId = 'VAN';
    for (const p of [plain, agentPort]) {
      expect(s.offices.some((o) => o.portId === p) || s.agents.some((a) => a.portId === p), p).toBe(false);
    }
    addAgent(s, agentPort);
    const store = createGameStore(s);
    mount(store);
    expect(mapPin(plain)).toHaveClass('port-btn');
    expect(mapPin(agentPort)).toHaveAttribute('data-testid', 'pin-agent');
    fireEvent.click(screen.getByRole('button', { name: '1×' }));

    for (const port of [plain, agentPort]) {
      const day = store.getState().day;
      mapPin(port).focus();
      fireEvent.keyDown(mapPin(port), { key: ' ', code: 'Space' });
      expect(pressed('Pause'), port).toBe('true');
      expect(screen.queryByRole('dialog'), port).not.toBeInTheDocument();
      expect(mapPin(port).getAttribute('aria-expanded'), port).not.toBe('true');
      act(() => {
        vi.advanceTimersByTime(B.dayMs * 3);
      });
      expect(store.getState().day, port).toBe(day);

      fireEvent.keyDown(mapPin(port), { key: ' ', code: 'Space' });
      expect(pressed('1×'), port).toBe('true');
      act(() => {
        vi.advanceTimersByTime(B.dayMs);
      });
      expect(store.getState().day, port).toBe(day + 1);
      expect(screen.queryByRole('dialog'), port).not.toBeInTheDocument();
      expect(document.activeElement, port).toBe(mapPin(port));
    }
  });

  it.each([
    ['en', 'Payments received (last 30 days)', 'Payments received'],
    ['zh-Hant', '已收款項（近 30 天）', '已收款項'],
    ['zh-Hans', '已收款（近 30 天）', '已收款'],
  ] as const)('money taken in counts every payment: "Payments received" (%s)', (lang, panel, report) => {
    stubWidth(false);
    const { unmount } = mount(createGameStore(gameOnDay(10)), { ...baseSettings, lang });
    expect(within(document.querySelector('aside.side')!).getByText(panel, { selector: 'dt' })).toBeInTheDocument();
    unmount();

    mount(createGameStore(pausedAtYearEnd(REPORT)), { ...baseSettings, lang });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(report, { selector: 'dt' }).nextElementSibling).toHaveTextContent('+$52,000');
  });
});

/** A GameScreen whose settings live in state, as the app keeps them. */
function Harness({ store, initial, onChange }: { store: GameStore; initial: Settings; onChange: (s: Settings) => void }) {
  const [settings, setSettings] = useState(initial);
  return (
    <I18nProvider lang={settings.lang}>
      <GameScreen
        store={store}
        settings={settings}
        onSettingsChange={(next) => {
          setSettings(next);
          onChange(next);
        }}
        onNewGame={() => {}}
      />
    </I18nProvider>
  );
}

describe('first-time guidance', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A tutorial-on game past its tour on `day`, with `parts` already shown (no notes, each with its dot). */
  function guidedGame(day: number, parts: GuidePart[] = []) {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    endTour(s);
    s.day = day;
    for (const part of parts) revealPart(s, part, { note: false });
    return s;
  }
  /** Shows `part` with its note, as the day it's due does. */
  const noteFor = (store: GameStore, part: GuidePart) => act(() => store.update((s) => revealPart(s, part, { note: true })));
  /** Plays at 1× until the store reaches `day`. */
  function playTo(store: GameStore, day: number) {
    for (let i = 0; i < 40 && store.getState().day < day; i++) {
      act(() => {
        vi.advanceTimersByTime(B.dayMs / 4);
      });
    }
    expect(store.getState().day).toBe(day);
  }
  const note = () => screen.queryByRole('dialog', { name: 'New' });
  const deptUps = (dept: string) => screen.queryByRole('button', { name: `${dept} upgrades` });
  const hasDot = (button: HTMLElement | null) => button?.querySelector('.new-dot') != null;
  const topBar = () => within(document.querySelector<HTMLElement>('header.topbar')!);
  const NOTE_TEXT = {
    deptUpgrades: 'New: department upgrades. Small buys that make one department faster or cheaper.',
    officeUpgrades: 'New: office upgrades. Equipment and marketing for everyone in this office.',
    companyUpgrades: 'New: company upgrades and policies.',
    software: 'New: Software. A freight management system keeps paperwork from slowing you down as you grow.',
  };

  it('while hidden, the top bar has no Software or Upgrades, W and U do nothing, and the shortcut list leaves their rows out', () => {
    stubWidth(false);
    mount(createGameStore(guidedGame(1)));
    expect(topBar().queryByRole('button', { name: /Software/ })).not.toBeInTheDocument();
    expect(topBar().queryByRole('button', { name: /Upgrades/ })).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'w', code: 'KeyW' });
    fireEvent.keyDown(document.body, { key: 'u', code: 'KeyU' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(document.body, { key: '?', code: 'Slash' });
    const help = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(help).getByText('Pause or resume')).toBeInTheDocument();
    expect(within(help).queryByText('Software')).not.toBeInTheDocument();
    expect(within(help).queryByText('Company upgrades and policies')).not.toBeInTheDocument();
    expect(within(help).queryByText('Office upgrades (office on screen)')).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });

    // Once they appear, so do their buttons, keys and rows.
    cleanup();
    mount(createGameStore(guidedGame(400, ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'software'])));
    fireEvent.keyDown(document.body, { key: 'w', code: 'KeyW' });
    expect(screen.getByRole('dialog', { name: 'Software' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'u', code: 'KeyU' });
    expect(screen.getByRole('dialog', { name: 'Company upgrades and policies' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: '?', code: 'Slash' });
    const all = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(all).getByText('Software')).toBeInTheDocument();
    expect(within(all).getByText('Company upgrades and policies')).toBeInTheDocument();
    expect(within(all).getByText('Office upgrades (office on screen)')).toBeInTheDocument();
  });

  it('while Software is hidden the overhead tag is a plain tag, and a button once Software shows', () => {
    stubWidth(false);
    mount(createGameStore(withOverheadAt(guidedGame(100, ['deptUpgrades', 'officeUpgrades']), 'o1')));
    const ops = () => within(screen.getByRole('region', { name: 'Operations' }));
    expect(ops().getByText(/^Spreadsheet overhead \+\d+%$/).tagName).toBe('SPAN');
    expect(screen.queryByRole('button', { name: /Spreadsheet overhead/ })).not.toBeInTheDocument();
    cleanup();

    mount(createGameStore(withOverheadAt(guidedGame(100, ['deptUpgrades', 'officeUpgrades', 'software']), 'o1')));
    fireEvent.click(ops().getByRole('button', { name: /^Spreadsheet overhead \+\d+%$/ }));
    expect(screen.getByRole('dialog', { name: 'Software' })).toBeInTheDocument();
  });

  it('while hidden, headers have no Upgrades button, Hire keeps its place, and one office shows no office row', () => {
    stubWidth(false);
    mount(createGameStore(guidedGame(1)));
    for (const dept of ['Sales', 'Operations', 'Accounting']) {
      expect(deptUps(dept)).not.toBeInTheDocument();
      // Hire is still the last thing in its tools row, pushed to the right end.
      const hire = hireButton(dept);
      expect(hire.closest('.dept-act')!.lastElementChild!.contains(hire)).toBe(true);
    }
    expect(screen.queryByRole('group', { name: 'Offices' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Office upgrades/ })).not.toBeInTheDocument();

    // Two offices give the row something to show, still without Office upgrades.
    cleanup();
    const two = guidedGame(1);
    addOffice(two, 'o90', 'SIN');
    mount(createGameStore(two));
    expect(screen.getByRole('group', { name: 'Offices' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Office upgrades/ })).not.toBeInTheDocument();
  });

  it('a note points at its button with Got it; Enter puts it away and the button stays', async () => {
    stubWidth(false);
    const user = userEvent.setup();
    const store = createGameStore(guidedGame(60));
    noteFor(store, 'deptUpgrades');
    mount(store);
    const dialog = screen.getByRole('dialog', { name: 'New' });
    expect(dialog).toBeVisible();
    expect(dialog).toHaveTextContent(NOTE_TEXT.deptUpgrades);
    // Only its text and Got it, which takes focus.
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Got it']);
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Got it' }));
    // All three headers have the new button, but the note outlines and points at one, Sales'.
    expect(['Sales', 'Operations', 'Accounting'].map((d) => deptUps(d) !== null)).toEqual([true, true, true]);
    expect(document.querySelectorAll('.guide-ring')).toHaveLength(1);
    expect([...document.querySelectorAll('[data-guide="deptUpgrades"]')]).toEqual([deptUps('Sales')]);
    expect(dialog.querySelector('.guide-arrow')).not.toBeNull();
    expect(pressed('Pause')).toBe('true');

    await user.keyboard('{Enter}');
    expect(note()).not.toBeInTheDocument();
    expect(store.getState().cards).toEqual([]);
    expect(store.getState().pauseReasons).toEqual([]);
    expect(pressed('1×')).toBe('true');
    // Each of the three carries the dot.
    expect(['Sales', 'Operations', 'Accounting'].map((d) => hasDot(deptUps(d)))).toEqual([true, true, true]);
    expect(within(deptUps('Sales')!).getByText('New')).toHaveClass('sr-only');

    // Two notes in the queue: Enter puts away only the first; the next is put away with Esc, the last with a click.
    noteFor(store, 'officeUpgrades');
    noteFor(store, 'companyUpgrades');
    expect(note()).toHaveTextContent(NOTE_TEXT.officeUpgrades);
    await user.keyboard('{Enter}');
    expect(note()).toHaveTextContent(NOTE_TEXT.companyUpgrades);
    expect(store.getState().cards).toEqual([{ kind: 'note', part: 'companyUpgrades' }]);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(note()).not.toBeInTheDocument();
    noteFor(store, 'software');
    expect(note()).toHaveTextContent(NOTE_TEXT.software);
    await user.click(within(note()!).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().cards).toEqual([]);
    expect(hasDot(screen.getByRole('button', { name: /Office upgrades/ }))).toBe(true);
    expect(hasDot(topBar().getByRole('button', { name: /Upgrades/ }))).toBe(true);
  });

  it('a note waits behind the hiring dialog, and on day 360 the year report waits for the Software note', () => {
    vi.useFakeTimers();
    stubWidth(false);
    // "Pause for big moments" off: the day-60 note comes while the hiring dialog is open, and waits for it.
    const store = createGameStore(guidedGame(59));
    mount(store, { ...baseSettings, autoPause: false });
    fireEvent.click(hireButton('Sales'));
    // The reading-a-candidate note comes with the first job ad's dialog, over it.
    expect(note()).toHaveTextContent('Reading a candidate.');
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    playTo(store, 60);
    expect(store.getState().cards).toEqual([{ kind: 'note', part: 'deptUpgrades' }]);
    expect(screen.getByRole('dialog', { name: 'Hiring · Sales' })).toBeInTheDocument();
    expect(note()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(note()).toHaveTextContent(NOTE_TEXT.deptUpgrades);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Day 360 with "Pause for big moments" on: the Software note first, then the year report.
    cleanup();
    const year = createGameStore(guidedGame(359, ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'news']));
    mount(year);
    playTo(year, 360);
    expect([...year.getState().pauseReasons].sort()).toEqual(['news', 'yearEnd']);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(note()).toHaveTextContent(NOTE_TEXT.software);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.getAllByRole('dialog').map((d) => d.querySelector('h2')?.textContent)).toEqual(['Year 1 report']);
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
  });

  it('on the phone the Office upgrades note switches from the Log tab to the Offices tab', () => {
    stubWidth(true);
    const store = createGameStore(guidedGame(90, ['deptUpgrades']));
    mount(store);
    // One office and nothing to show: no office row yet.
    expect(screen.queryByRole('group', { name: 'Offices' })).not.toBeInTheDocument();
    // The department on screen's Upgrades button is the one a department upgrades note would point at.
    expect([...document.querySelectorAll('[data-guide="deptUpgrades"]')]).toEqual([deptUps('Sales')]);
    fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
    expect(screen.getByRole('tab', { name: 'Log' })).toHaveAttribute('aria-selected', 'true');

    noteFor(store, 'officeUpgrades');
    expect(screen.getByRole('tab', { name: 'Offices' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Office upgrades/ })).toHaveAttribute('data-guide', 'officeUpgrades');
    expect(note()).toHaveTextContent(NOTE_TEXT.officeUpgrades);
    expect(document.querySelectorAll('.guide-ring')).toHaveLength(1);
    expect(note()!.querySelector('.guide-arrow')).not.toBeNull();

    // A top bar target switches nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Money' }));
    noteFor(store, 'companyUpgrades');
    expect(screen.getByRole('tab', { name: 'Money' })).toHaveAttribute('aria-selected', 'true');
    expect(note()).toHaveTextContent(NOTE_TEXT.companyUpgrades);
  });

  it('the new dot stays until the part is opened, then never comes back', () => {
    stubWidth(false);
    const store = createGameStore(guidedGame(400, ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'software']));
    mount(store);
    const software = () => topBar().getByRole('button', { name: /Software/ });
    const upgrades = () => topBar().getByRole('button', { name: /Upgrades/ });
    const office = () => screen.getByRole('button', { name: /Office upgrades/ });
    expect([software(), upgrades(), office(), deptUps('Sales'), deptUps('Operations'), deptUps('Accounting')].map(hasDot))
      .toEqual([true, true, true, true, true, true]);

    // Opening one department's Upgrades clears the dot on all of them.
    fireEvent.click(deptUps('Operations')!);
    const pop = screen.getByRole('dialog', { name: 'Operations upgrades' });
    expect(['Sales', 'Operations', 'Accounting'].map((d) => hasDot(deptUps(d)))).toEqual([false, false, false]);
    expect(hasDot(office())).toBe(true);
    fireEvent.keyDown(pop, { key: 'Escape' });

    fireEvent.click(office());
    expect(screen.getByRole('dialog', { name: 'Taipei office upgrades' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(hasDot(office())).toBe(false);

    // The keys count as opening too.
    fireEvent.keyDown(document.body, { key: 'u', code: 'KeyU' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(document.body, { key: 'w', code: 'KeyW' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect([software(), upgrades(), office()].map(hasDot)).toEqual([false, false, false]);
    expect(store.getState().guidance).toEqual({
      tourPending: false,
      revealed: ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'software'],
      fresh: [],
    });

    // Never again: a part that has appeared never gets another note or dot.
    act(() => store.update((s) => revealPart(s, 'deptUpgrades', { note: true })));
    expect(note()).not.toBeInTheDocument();
    expect(['Sales', 'Operations', 'Accounting'].map((d) => hasDot(deptUps(d)))).toEqual([false, false, false]);
  });

  it('See software on a launch card shows a hidden Software and opens it', () => {
    stubWidth(false);
    const s = guidedGame(735, ['deptUpgrades', 'officeUpgrades', 'companyUpgrades']);
    s.cards = [{ kind: 'launch', productId: 'gofreightFms', form: 'news', params: {} }];
    s.pauseReasons = ['news'];
    const store = createGameStore(s);
    mount(store);
    expect(topBar().queryByRole('button', { name: /Software/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'See software' }));
    expect(screen.getByRole('dialog', { name: 'Software' })).toBeInTheDocument();
    expect(store.getState().guidance!.revealed).toContain('software');
    expect(store.getState().guidance!.fresh).not.toContain('software');
    expect(store.getState().cards).toEqual([]);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    // It's there from now on, already seen: no dot.
    expect(hasDot(topBar().getByRole('button', { name: 'Software' }))).toBe(false);
  });

  describe('the reading-a-candidate note', () => {
    const SALES = [
      'Speed: how much work they finish in a day.',
      'Capacity: how many tasks they can hold at once.',
      'Win rate: how often customers accept their quotes.',
      'Potential: how far they can grow. People earn stars as they work, and get a raise each year end.',
    ];
    const lines = (bubble: HTMLElement) => within(bubble).getAllByRole('listitem').map((li) => li.textContent);
    const hiring = (dept = 'Sales') => screen.getByRole('dialog', { name: `Hiring · ${dept}` });

    it("the first job ad's dialog brings it, over the dialog, pointing at the first candidate's stats", async () => {
      stubWidth(false);
      const user = userEvent.setup();
      const store = createGameStore(guidedGame(10));
      mount(store);
      fireEvent.click(hireButton('Sales'));
      expect(hiring()).toBeInTheDocument();
      const bubble = note()!;
      // A bold title, then a list: one line per stat on the card, its name in bold as the card writes it.
      expect(bubble.querySelector('.guide-text > p > b')).toHaveTextContent(/^Reading a candidate\.$/);
      expect(within(bubble).getByRole('list')).toBeInTheDocument();
      expect(lines(bubble)).toEqual(SALES);
      const names = [...bubble.querySelectorAll('li > b')].map((b) => b.textContent);
      const card = hiring().querySelector('.cands > li')!;
      expect(names).toEqual([...card.querySelectorAll('dt')].map((dt) => dt.textContent));
      expect(names).toEqual(['Speed', 'Capacity', 'Win rate', 'Potential']);
      expect(document.activeElement).toBe(within(bubble).getByRole('button', { name: 'Got it' }));
      const targets = [...document.querySelectorAll('[data-guide="candidateStats"]')];
      expect(targets).toHaveLength(1);
      expect(targets[0]).toBe(card.querySelector('dl.stats'));
      expect(document.querySelectorAll('.guide-ring')).toHaveLength(1);
      expect(pressed('Pause')).toBe('true');
      // Nothing on the screen appeared with it: no dot anywhere.
      expect(document.querySelector('.new-dot')).toBeNull();
      // The dialog under it is inert; the note isn't.
      expect(hiring().closest('[inert]')).not.toBeNull();
      expect(bubble.closest('[inert]')).toBeNull();

      // The dialog's own keys wait for it: 1 doesn't hire, R doesn't re-roll, Esc closes only the note.
      const { cash, employees } = store.getState();
      await user.keyboard('1r');
      expect(store.getState().employees).toHaveLength(employees.length);
      expect(store.getState().cash).toBe(cash);
      await user.keyboard('{Escape}');
      expect(note()).not.toBeInTheDocument();
      expect(hiring()).toBeInTheDocument();
      expect(hiring().contains(document.activeElement)).toBe(true);
      expect(hiring().closest('[inert]')).toBeNull();
      expect(store.getState().cards).toEqual([]);
      expect(store.getState().pauseReasons).toEqual([]);
      // The dialog's keys are back, and the clock still waits for the dialog.
      expect(pressed('Pause')).toBe('true');
      await user.keyboard('1');
      expect(store.getState().employees).toHaveLength(employees.length + 1);
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(pressed('1×')).toBe('true');

      // Only once a run.
      fireEvent.click(hireButton('Sales'));
      expect(hiring()).toBeInTheDocument();
      expect(note()).not.toBeInTheDocument();
    });

    it('Got it with Enter neither hires nor closes the dialog, and focus goes back into it', async () => {
      stubWidth(false);
      const user = userEvent.setup();
      const store = createGameStore(guidedGame(10));
      mount(store);
      fireEvent.click(hireButton('Sales'));
      const employees = store.getState().employees.length;
      await user.keyboard('{Enter}');
      expect(note()).not.toBeInTheDocument();
      expect(hiring().contains(document.activeElement)).toBe(true);
      expect(store.getState().employees).toHaveLength(employees);
      expect(store.getState().hiring!.candidates).toHaveLength(3);
    });

    it('over an Operations job ad it has no Win rate line, as the card has no Win rate row', () => {
      stubWidth(false);
      const store = createGameStore(guidedGame(10));
      mount(store);
      fireEvent.click(hireButton('Operations'));
      expect(hiring('Operations')).toBeInTheDocument();
      expect(lines(note()!)).toEqual([SALES[0], SALES[1], SALES[3]]);
    });

    it("in Chinese each line's name is the card's own word (成单率 in Simplified)", () => {
      stubWidth(false);
      const store = createGameStore(guidedGame(10));
      mount(store, { ...baseSettings, lang: 'zh-Hans' });
      fireEvent.click(document.querySelector('[data-hire-dept="sales"]')!);
      const bubble = document.querySelector<HTMLElement>('.guide-bubble')!;
      expect(bubble.querySelector('.guide-text > p > b')).toHaveTextContent(/^怎么看候选人。$/);
      expect(lines(bubble)).toEqual([
        '速度：一天能干完多少活。',
        '容量：同时能接几项任务。',
        '成单率：报价被客户接受的几率。',
        '潜力：能成长多少。员工会边干边升星，每年年底也会调薪。',
      ]);
    });

    it('on the phone it shows over the dialog the same way', () => {
      stubWidth(true);
      const store = createGameStore(guidedGame(10));
      mount(store);
      fireEvent.click(hireButton('Sales'));
      expect(hiring()).toBeInTheDocument();
      expect(lines(note()!)).toEqual(SALES);
      expect(document.querySelectorAll('.guide-ring')).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      expect(note()).not.toBeInTheDocument();
      expect(hiring().contains(document.activeElement)).toBe(true);
    });

    it('a game loaded with the note up plays on at 1× once the note and the dialog are put away, as after any note', () => {
      stubWidth(false);
      // Saved with the hiring dialog open and the note queued: the news pause stops the loaded clock.
      const s = guidedGame(10);
      startHiring(s, nextDayEffects(s), s.offices[0].id, 'sales');
      expect(s.cards).toEqual([{ kind: 'note', part: 'potential' }]);
      expect(s.pauseReasons).toEqual(['news']);
      const store = createGameStore(s);
      mount(store);
      expect(lines(note()!)).toEqual(SALES);
      expect(pressed('Pause')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      expect(store.getState().pauseReasons).toEqual([]);
      // The dialog still holds the clock.
      expect(pressed('Pause')).toBe('true');
      fireEvent.click(within(hiring()).getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(pressed('1×')).toBe('true');
    });

    it('a clock the player paused before the job ad stays paused after the note and the dialog', () => {
      stubWidth(false);
      const store = createGameStore(guidedGame(10));
      mount(store);
      fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      fireEvent.click(hireButton('Sales'));
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      fireEvent.click(within(hiring()).getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(pressed('Pause')).toBe('true');
    });

    it('a run with the tutorial off never shows it', () => {
      stubWidth(false);
      const store = createGameStore(gameOnDay(10));
      mount(store);
      fireEvent.click(hireButton('Sales'));
      expect(hiring()).toBeInTheDocument();
      expect(note()).not.toBeInTheDocument();
      expect(store.getState().cards).toEqual([]);
    });
  });

  it('after Got it, focus goes back to what had it, else to the game root', () => {
    stubWidth(false);
    const store = createGameStore(guidedGame(60));
    const { container } = mount(store);
    const gear = screen.getByRole('button', { name: 'Settings' });
    gear.focus();
    noteFor(store, 'deptUpgrades');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Got it' }));
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(document.activeElement).toBe(gear);

    // Nothing had focus: it goes to the game itself, never the bare page.
    gear.blur();
    expect(document.activeElement).toBe(document.body);
    noteFor(store, 'officeUpgrades');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(note()).not.toBeInTheDocument();
    expect(document.activeElement).toBe(container.querySelector('.game'));
  });

  describe('a note, a launch card and the year report wait behind an open popover', () => {
    /** Adds `n` more Sales staff to the home office, so the row needs its "+N" chip. */
    function crowdSales(s: GameState, n = 8) {
      for (let i = 0; i < n; i++) {
        s.employees.push({
          id: `e-crowd-${i}`, name: 'Ravi', officeId: 'o1', dept: 'sales', isOwner: false, salary: 2400, hiredDay: 1,
          speed: 0.8, capacity: 2, winRate: 0.3, ...noGrowth(2400),
        });
      }
      return s;
    }
    const sales = () => within(screen.getByRole('region', { name: 'Sales' }));
    const mapPin = (port: PortId) =>
      document.querySelector<SVGGElement>(`svg.world-map [role="button"][data-port="${port}"]`)!;
    /** A port that's plain on seed 1's Taipei map: no office, no agent. */
    const PLAIN: PortId = 'DUR';

    const POPOVERS: [string, () => HTMLElement, (pop: HTMLElement) => void][] = [
      [
        'the Sales upgrades popover',
        () => {
          fireEvent.click(sales().getByRole('button', { name: 'Sales upgrades' }));
          return screen.getByRole('dialog', { name: 'Sales upgrades' });
        },
        (pop) => fireEvent.keyDown(pop, { key: 'Escape' }),
      ],
      [
        'the "+N" staff list',
        () => {
          fireEvent.click(sales().getByRole('button', { name: /^Show all \d+ staff$/ }));
          return screen.getByRole('dialog', { name: 'Sales staff' });
        },
        () => fireEvent.click(sales().getByRole('button', { name: /^Show all \d+ staff$/ })),
      ],
      [
        'a map pin popup',
        () => {
          fireEvent.keyDown(mapPin(PLAIN), { key: 'Enter', code: 'Enter' });
          return screen.getByRole('dialog', { name: 'Durban' });
        },
        (pop) => fireEvent.click(within(pop).getByRole('button', { name: 'Close' })),
      ],
    ];

    it.each(POPOVERS)('a due note waits behind %s and shows when it closes; the clock still stops on its day', (_, open, close) => {
      vi.useFakeTimers();
      stubWidth(false);
      const store = createGameStore(crowdSales(guidedGame(89, ['deptUpgrades'])));
      const taken = [...store.getState().offices, ...store.getState().agents].map((x) => x.portId);
      expect(taken).not.toContain(PLAIN);
      mount(store);
      fireEvent.click(screen.getByRole('button', { name: '1×' }));
      const pop = open();
      playTo(store, 90);
      expect(store.getState().cards).toEqual([{ kind: 'note', part: 'officeUpgrades' }]);
      expect(note()).not.toBeInTheDocument();
      expect(screen.getAllByRole('dialog')).toEqual([pop]);
      // "Pause for big moments" is on: the note stopped the clock on its day, drawn or not.
      expect(store.getState().pauseReasons).toContain('news');
      expect(pressed('Pause')).toBe('true');

      close(pop);
      expect(pop).not.toBeInTheDocument();
      expect(note()).toHaveTextContent(NOTE_TEXT.officeUpgrades);
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
    });

    it('with "Pause for big moments" off, a launch card waits behind a pin popup while the game runs on', () => {
      vi.useFakeTimers();
      stubWidth(false);
      const store = createGameStore(gameOnDay(733));
      mount(store, { ...baseSettings, autoPause: false });
      fireEvent.click(screen.getByRole('button', { name: '1×' }));
      const pop = POPOVERS[2][1]();
      act(() => {
        vi.advanceTimersByTime(B.dayMs * 3);
      });
      expect(store.getState().cards.map((c) => c.kind)).toEqual(['launch']);
      expect(screen.getAllByRole('dialog')).toEqual([pop]);
      const day = store.getState().day;
      act(() => {
        vi.advanceTimersByTime(B.dayMs * 2);
      });
      expect(store.getState().day).toBeGreaterThan(day);

      POPOVERS[2][2](pop);
      expect(screen.getByRole('dialog', { name: 'New software: GoFreight FMS' })).toBeInTheDocument();
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
    });

    describe('nothing the player does while one waits clears its pause or loses it', () => {
      /** The pause banner (a pin's popup has a status line of its own), and its Resume. */
      const banner = () => document.querySelector<HTMLElement>('.pause-banner')!;
      const resumeButton = () => within(banner()).getByRole('button', { name: 'Resume' });
      /** Every way to play, except Space and Resume: the speed keys and the speed buttons. */
      function tryToPlay() {
        for (const key of ['1', '3', '5']) fireEvent.keyDown(document.body, { key, code: `Digit${key}` });
        for (const name of ['1×', '3×', '5×']) fireEvent.click(screen.getByRole('button', { name }));
      }

      it.each(POPOVERS)('a note behind %s: the speed keys and buttons do nothing; Space or Resume brings the note up, paused', (kind, open) => {
        vi.useFakeTimers();
        stubWidth(false);
        const store = createGameStore(crowdSales(guidedGame(89, ['deptUpgrades'])));
        mount(store);
        fireEvent.click(screen.getByRole('button', { name: '1×' }));
        const pop = open();
        playTo(store, 90);
        tryToPlay();
        act(() => {
          vi.advanceTimersByTime(B.dayMs * 3);
        });
        expect(store.getState().day).toBe(90);
        expect(store.getState().pauseReasons).toEqual(['news']);
        expect(pop).toBeInTheDocument();
        // The banner says why the game is paused.
        expect(banner()).toHaveTextContent('News for your company. Have a look, then play on.');

        // Space: the pin's popup leaves the game's keys on; the other two hold them, so Space does nothing there.
        fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
        if (kind !== 'a map pin popup') {
          expect(pop).toBeInTheDocument();
          fireEvent.click(resumeButton());
        }
        expect(pop).not.toBeInTheDocument();
        expect(note()).toHaveTextContent(NOTE_TEXT.officeUpgrades);
        expect(store.getState().pauseReasons).toEqual(['news']);
        expect(pressed('Pause')).toBe('true');
        act(() => {
          vi.advanceTimersByTime(B.dayMs * 3);
        });
        expect(store.getState().day).toBe(90);

        // Got it plays on.
        fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
        expect(pressed('1×')).toBe('true');
      });

      it.each(POPOVERS)('the year report behind %s is never lost: Resume brings it up', (_, open) => {
        vi.useFakeTimers();
        stubWidth(false);
        const store = createGameStore(crowdSales(gameOnDay(359)));
        mount(store);
        fireEvent.click(screen.getByRole('button', { name: '1×' }));
        const pop = open();
        playTo(store, 360);
        expect(store.getState().pauseReasons).toContain('yearEnd');
        tryToPlay();
        fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
        if (pop.isConnected) fireEvent.click(resumeButton());
        expect(pop).not.toBeInTheDocument();
        expect(screen.getAllByRole('dialog').map((d) => d.querySelector('h2')?.textContent)).toEqual(['Year 1 report']);
        expect(store.getState().pauseReasons).toContain('yearEnd');
        expect(store.getState().day).toBe(360);
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(pressed('1×')).toBe('true');
      });

      it('with "Pause for big moments" off nothing holds the clock: Space pauses and plays, and the note shows on close', () => {
        vi.useFakeTimers();
        stubWidth(false);
        const store = createGameStore(guidedGame(89, ['deptUpgrades']));
        mount(store, { ...baseSettings, autoPause: false });
        fireEvent.click(screen.getByRole('button', { name: '1×' }));
        const pop = POPOVERS[2][1]();
        playTo(store, 90);
        expect(store.getState().cards).toEqual([{ kind: 'note', part: 'officeUpgrades' }]);
        act(() => {
          vi.advanceTimersByTime(B.dayMs * 2);
        });
        expect(store.getState().day).toBeGreaterThan(90);
        fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
        expect(pressed('Pause')).toBe('true');
        expect(pop).toBeInTheDocument();
        fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
        expect(pressed('1×')).toBe('true');
        POPOVERS[2][2](pop);
        expect(note()).toHaveTextContent(NOTE_TEXT.officeUpgrades);
      });
    });

    it('the year report waits behind the "+N" staff list', () => {
      stubWidth(false);
      const store = createGameStore(crowdSales(gameOnDay(359)));
      mount(store);
      const pop = POPOVERS[1][1]();
      act(() => store.update((s) => {
        Object.assign(s, pausedAtYearEnd(REPORT), { employees: s.employees });
      }));
      expect(screen.getAllByRole('dialog')).toEqual([pop]);
      POPOVERS[1][2](pop);
      expect(screen.getAllByRole('dialog').map((d) => d.querySelector('h2')?.textContent)).toEqual(['Year 1 report']);
    });

    it('a popover that goes away while open lets the note through: the phone\'s "+N" list when the tab changes', () => {
      stubWidth(true);
      const store = createGameStore(crowdSales(guidedGame(90, ['deptUpgrades'])));
      mount(store);
      const pop = POPOVERS[1][1]();
      noteFor(store, 'officeUpgrades');
      expect(note()).not.toBeInTheDocument();
      // Leaving the Offices tab takes the list away with the board.
      fireEvent.click(screen.getByRole('tab', { name: 'Log' }));
      expect(pop).not.toBeInTheDocument();
      expect(note()).toHaveTextContent(NOTE_TEXT.officeUpgrades);
    });
  });
});

describe('the guided tour', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const tutorialOn: Settings = { ...baseSettings, tutorial: true };
  /** A tutorial-on new game, on day 0 with its tour still to take. */
  const tourStore = () => createGameStore(createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true }));
  const bubble = () => screen.getByRole('dialog', { name: /^Step \d of \d$/ });
  const stepName = () => bubble().getAttribute('aria-label');
  const next = () => fireEvent.click(within(bubble()).getByRole('button', { name: 'Next' }));
  /** Clicks Next until the bubble shows step `n`. */
  function goTo(n: number) {
    for (let i = 0; i < 6 && !stepName()!.startsWith(`Step ${n} `); i++) next();
    expect(stepName()).toMatch(new RegExp(`^Step ${n} `));
  }
  const ownerDept = (store: GameStore) => store.getState().employees.find((e) => e.isOwner)!.dept;
  const inert = () => document.querySelector('.game-body')!.hasAttribute('inert');
  /** Each step's name and text, clicking Next through to the last. */
  function walk(): [string, string][] {
    const seen: [string, string][] = [];
    for (let i = 0; i < 6; i++) {
      seen.push([stepName()!, bubble().querySelector('.guide-text')!.textContent!]);
      const more = within(bubble()).queryByRole('button', { name: 'Next' });
      if (!more) break;
      fireEvent.click(more);
    }
    return seen;
  }

  it('a guided new game opens paused on day 0 with step 1 of 6 pointing at the map', () => {
    const store = tourStore();
    mount(store, tutorialOn);
    const dialog = screen.getByRole('dialog', { name: /Step 1 of 6/ });
    expect(dialog).toHaveTextContent('2 starter agents');
    expect(dialog).toHaveTextContent('Step 1 of 6');
    expect(within(dialog).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Skip tutorial' })).toBeInTheDocument();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Next' }));
    expect(pressed('Pause')).toBe('true');
    expect(store.getState().day).toBe(0);
  });

  it('Next and Back move through the steps; Enter and → are Next, ← is Back', () => {
    mount(tourStore(), tutorialOn);
    next();
    expect(stepName()).toBe('Step 2 of 6');
    fireEvent.click(within(bubble()).getByRole('button', { name: 'Back' }));
    expect(stepName()).toBe('Step 1 of 6');
    fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
    expect(stepName()).toBe('Step 2 of 6');
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(stepName()).toBe('Step 3 of 6');
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(stepName()).toBe('Step 2 of 6');
    // ← on the first step goes nowhere; the last step has Start instead of Next, and → starts too.
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', code: 'ArrowLeft' });
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(stepName()).toBe('Step 1 of 6');
    goTo(6);
    expect(within(bubble()).queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    expect(within(bubble()).getByRole('button', { name: 'Start' })).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
  });

  it('Enter on the focused Next button moves one step, not two', async () => {
    mount(tourStore(), tutorialOn);
    expect(document.activeElement).toBe(within(bubble()).getByRole('button', { name: 'Next' }));
    await userEvent.keyboard('{Enter}');
    expect(stepName()).toBe('Step 2 of 6');
    await userEvent.keyboard('{Enter}');
    expect(stepName()).toBe('Step 3 of 6');
  });

  it("steps 1 to 5 leave the board inert and the game's keys off", () => {
    const store = tourStore();
    mount(store, tutorialOn);
    for (let n = 1; n <= 5; n++) {
      expect(stepName()).toBe(`Step ${n} of 6`);
      expect(inert()).toBe(true);
      expect(screen.getByRole('button', { name: 'Settings' }).closest('[inert]')).not.toBeNull();
      fireEvent.keyDown(document.body, { key: 'o', code: 'KeyO' });
      fireEvent.keyDown(document.body, { key: '?', code: 'Slash' });
      expect(ownerDept(store)).toBe('sales');
      expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();
      next();
    }
    // The last step lets the speed buttons be clicked; its backdrop takes every other click.
    expect(stepName()).toBe('Step 6 of 6');
    expect(inert()).toBe(false);
    expect(document.querySelector('.guide-layer.is-pass')).not.toBeNull();
  });

  it('on step 6, pressing 3 plays at 3× and ends the tour', () => {
    const store = tourStore();
    mount(store, tutorialOn);
    goTo(6);
    fireEvent.keyDown(document.body, { key: '3', code: 'Digit3' });
    expect(pressed('3×')).toBe('true');
    expect(store.getState().guidance!.tourPending).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('on step 6 the 1× button starts the clock and ends the tour; Start plays at 1×', () => {
    const store = tourStore();
    mount(store, tutorialOn);
    goTo(6);
    fireEvent.click(screen.getByRole('button', { name: '1×' }));
    expect(pressed('1×')).toBe('true');
    expect(store.getState().guidance!.tourPending).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    cleanup();
    const other = tourStore();
    mount(other, tutorialOn);
    goTo(6);
    fireEvent.click(within(bubble()).getByRole('button', { name: 'Start' }));
    expect(pressed('1×')).toBe('true');
    expect(other.getState().guidance!.tourPending).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The game's keys are back.
    fireEvent.keyDown(document.body, { key: 'o', code: 'KeyO' });
    expect(ownerDept(other)).toBe('ops');
  });

  it('Skip tutorial and Esc end the tour on day 0, paused, with the parts still hidden', () => {
    const store = tourStore();
    mount(store, tutorialOn);
    next();
    fireEvent.click(within(bubble()).getByRole('button', { name: 'Skip tutorial' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().guidance).toEqual({ tourPending: false, revealed: [], fresh: [] });
    expect(store.getState().day).toBe(0);
    expect(pressed('Pause')).toBe('true');
    expect(screen.queryByRole('button', { name: /Software/ })).not.toBeInTheDocument();
    expect(inert()).toBe(false);

    cleanup();
    const other = tourStore();
    mount(other, tutorialOn);
    goTo(4);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(other.getState().guidance).toEqual({ tourPending: false, revealed: [], fresh: [] });
    expect(pressed('Pause')).toBe('true');
  });

  it('the tour holds the clock with Pause for big moments off', () => {
    vi.useFakeTimers();
    const store = tourStore();
    mount(store, { ...tutorialOn, autoPause: false });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(store.getState().day).toBe(0);
    expect(stepName()).toBe('Step 1 of 6');
  });

  it('touch-only devices get five steps, without the shortcuts step, in tap wording', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q === '(any-pointer: coarse)',
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    mount(tourStore(), tutorialOn);
    const steps = walk();
    expect(steps.map(([name]) => name)).toEqual([1, 2, 3, 4, 5].map((n) => `Step ${n} of 5`));
    expect(steps[0][1]).toContain('Later, tap any port');
    expect(steps[2][1]).toContain('Tap Work here to move.');
    expect(steps[4][1]).toContain('Tap 1× to start.');
    expect(steps.some(([, text]) => text.includes('Most buttons have a key'))).toBe(false);
    expect(steps.some(([, text]) => text.includes('Space') || text.includes('press'))).toBe(false);
    expect(within(bubble()).getByRole('button', { name: 'Start' })).toBeInTheDocument();
  });

  it('remounting mid-tour starts again at step 1', () => {
    const store = tourStore();
    const view = mount(store, tutorialOn);
    goTo(3);
    view.unmount();
    mount(store, tutorialOn);
    expect(stepName()).toBe('Step 1 of 6');
  });

  it("on the phone, step 1 brings the starter agents' pins onto the map strip; step 2 centres the office again", () => {
    stubWidth(true);
    // A 340 px window onto a 600 px map, as a 375 px phone draws it.
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(340);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(600);
    const xOnStrip = (port: PortId) => (project(PORTS[port].lon, PORTS[port].lat)[0] / 1000) * 600;
    const centredOnTaipei = xOnStrip('TPE') - 170;
    // Taipei with agents in Hamburg (off the left edge when the strip centres Taipei) and Ho Chi Minh City.
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', tutorial: true });
    s.agents = [];
    addAgent(s, 'HAM');
    addAgent(s, 'SGN');
    expect(xOnStrip('HAM') - 16).toBeLessThan(centredOnTaipei);
    mount(createGameStore(s), tutorialOn);
    const strip = document.querySelector<HTMLElement>('.map-strip')!;
    expect(stepName()).toBe('Step 1 of 6');
    for (const port of ['HAM', 'SGN', 'TPE'] as PortId[]) {
      expect(xOnStrip(port) - 16, port).toBeGreaterThanOrEqual(strip.scrollLeft);
      expect(xOnStrip(port) + 16, port).toBeLessThanOrEqual(strip.scrollLeft + 340);
    }
    next();
    expect(strip.scrollLeft).toBeCloseTo(centredOnTaipei);
  });

  it("on the phone, step 3 outlines the owner's chip and the Ops and Accounting tabs, on the owner's department tab", () => {
    stubWidth(true);
    mount(tourStore(), tutorialOn);
    goTo(3);
    expect(screen.getByRole('tab', { name: 'Offices' })).toHaveAttribute('aria-selected', 'true');
    const deptTabs = within(screen.getByRole('tablist', { name: 'Departments' }));
    expect(deptTabs.getByRole('tab', { name: /^Sales/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelectorAll('.guide-ring')).toHaveLength(3);
    expect(document.querySelector('[data-guide="ownerChip"]')).toBeInTheDocument();
    expect(document.querySelector('[data-guide="workHere"]')).not.toBeInTheDocument();
    expect(document.querySelector('[data-guide="deptTabOps"]')).toBe(
      deptTabs.getByRole('tab', { name: /^Operations/ }),
    );
    expect(document.querySelector('[data-guide="deptTabAccounting"]')).toBe(
      deptTabs.getByRole('tab', { name: /^Accounting/ }),
    );
  });
});

describe('GameScreen: market events and the news', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** A game with events on, `schedule` its only events, on the day before `day`, with cash to last. */
  function eventsGame(day: number, schedule: { event: EventId; day: number }[], tutorial = false) {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true, tutorial });
    if (tutorial) endTour(s);
    s.cash = 10_000_000;
    s.day = day - 1;
    s.events!.schedule = schedule;
    return s;
  }
  /** Plays at 1× until the store reaches `day`. */
  function playTo(store: GameStore, day: number) {
    for (let i = 0; i < 400 && store.getState().day < day; i++) {
      act(() => {
        vi.advanceTimersByTime(B.dayMs / 4);
      });
    }
    expect(store.getState().day).toBe(day);
  }
  const ticker = () => screen.queryByRole('button', { name: /^News: / });
  const newsList = () => screen.queryByRole('dialog', { name: 'News' });
  const dialogs = () => screen.queryAllByRole('dialog').map((d) => d.getAttribute('aria-label') ?? d.querySelector('h2, h3')?.textContent);
  const pressN = () => fireEvent.keyDown(document.body, { key: 'n', code: 'KeyN' });
  const FUEL_HEAD = 'Fuel prices jump: carriers add a surcharge';
  const TIP = 'You can let staff go from their card.';

  it('an event card pauses the game, shows its picture and For you, and Got it plays on', () => {
    vi.useFakeTimers();
    stubWidth(false);
    const store = createGameStore(eventsGame(400, [{ event: 'fuel', day: 400 }]));
    mount(store);
    fireEvent.click(screen.getByRole('button', { name: '5×' }));
    expect(pressed('5×')).toBe('true');
    playTo(store, 400);
    const card = screen.getByRole('dialog', { name: FUEL_HEAD });
    expect(card).toHaveAttribute('aria-modal', 'true');
    expect(card.querySelector('svg.event-pic')).not.toBeNull();
    expect(card).toHaveTextContent('In 7 days carriers add a fuel surcharge that lasts 60 days.');
    expect(within(card).getByText('For you')).toBeInTheDocument();
    expect(card).toHaveTextContent('Margin −15% in every office.');
    expect(card).not.toHaveTextContent('“Pause for big moments” is off');
    expect(within(card).getAllByRole('button').map((b) => b.textContent)).toEqual(['Got it']);
    expect(card.contains(document.activeElement)).toBe(true);
    expect(pressed('Pause')).toBe('true');
    // The ticker already carries it, behind the card.
    expect(ticker()).toHaveAccessibleName(`News: ${FUEL_HEAD} · in 7 days`);
    act(() => {
      vi.advanceTimersByTime(B.dayMs * 3);
    });
    expect(store.getState().day).toBe(400);

    fireEvent.click(within(card).getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().cards).toEqual([]);
    expect(store.getState().pauseReasons).toEqual([]);
    // It plays on at the speed it had.
    expect(pressed('5×')).toBe('true');
    playTo(store, 401);
  });

  it('with Pause for big moments off the game runs under the card, and Esc puts away one card at a time', () => {
    vi.useFakeTimers();
    stubWidth(false);
    // Seagulls close a port for 2–3 days from the day they're announced; peak season comes the next day.
    const store = createGameStore(eventsGame(400, [{ event: 'gulls', day: 400 }, { event: 'peak', day: 401 }]));
    mount(store, { ...baseSettings, autoPause: false });
    playTo(store, 405);
    // The gulls are gone by now, but their card still reads as it did, and the game ran on under it.
    expect(store.getState().events!.live.map((e) => e.event)).toEqual(['peak']);
    expect(store.getState().cards).toHaveLength(2);
    const port = store.getState().log.find((l) => l.msg.key === 'ev.gulls.head')!.msg.params!.port as PortId;
    const first = screen.getByRole('dialog', { name: `Seagulls take over the cranes at ${t('en', PORTS[port].cityKey)}` });
    expect(first).toHaveTextContent('“Pause for big moments” is off, so the game keeps running.');
    expect(first).toHaveTextContent(/The port is closed from today, for [23] days/);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    const second = screen.getByRole('dialog', { name: 'A strong peak season is coming' });
    expect(second).toHaveTextContent('“Pause for big moments” is off, so the game keeps running.');
    expect(store.getState().cards).toHaveLength(1);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().cards).toEqual([]);
    expect(pressed('1×')).toBe('true');
  });

  it('N opens and closes the news list without stopping the clock', () => {
    vi.useFakeTimers();
    stubWidth(false);
    const store = createGameStore(eventsGame(400, [{ event: 'strike', day: 400 }]));
    mount(store, { ...baseSettings, autoPause: false });
    playTo(store, 400);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(ticker()).toHaveAttribute('aria-expanded', 'false');
    pressN();
    const list = newsList()!;
    expect(list).not.toHaveAttribute('aria-modal');
    expect(ticker()).toHaveAttribute('aria-expanded', 'true');
    expect(within(list).getByRole('heading', { name: 'Coming' })).toBeInTheDocument();
    expect(list).toHaveTextContent(/Port strike · \S+/);
    expect(list).toHaveTextContent('in 10 days');
    // The clock goes on, and the board stays live.
    expect(pressed('1×')).toBe('true');
    playTo(store, 402);
    expect(list).toHaveTextContent('in 8 days');
    pressN();
    expect(newsList()).not.toBeInTheDocument();
    expect(pressed('1×')).toBe('true');
    // The ticker opens it too; Esc closes it, and so does a click anywhere else.
    fireEvent.click(ticker()!);
    expect(newsList()).toBeInTheDocument();
    fireEvent.keyDown(newsList()!, { key: 'Escape' });
    expect(newsList()).not.toBeInTheDocument();
    expect(document.activeElement).toBe(ticker());
    fireEvent.click(ticker()!);
    fireEvent.pointerDown(screen.getByRole('region', { name: 'Sales' }));
    expect(newsList()).not.toBeInTheDocument();
    // N does nothing while a dialog is open, or while typing in a field.
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    pressN();
    expect(newsList()).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    const field = document.createElement('input');
    document.body.append(field);
    fireEvent.keyDown(field, { key: 'n', code: 'KeyN' });
    expect(newsList()).not.toBeInTheDocument();
    field.remove();
  });

  it('closing the list with N gives focus back to the ticker, where Space still pauses and plays', () => {
    vi.useFakeTimers();
    stubWidth(false);
    const store = createGameStore(eventsGame(400, [{ event: 'strike', day: 400 }]));
    mount(store, { ...baseSettings, autoPause: false });
    playTo(store, 400);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    pressN();
    const list = newsList()!;
    expect(document.activeElement).toBe(list);
    fireEvent.keyDown(list, { key: 'n', code: 'KeyN' });
    expect(newsList()).not.toBeInTheDocument();
    expect(document.activeElement).toBe(ticker());
    const space = () => fireEvent.keyDown(document.activeElement!, { key: ' ', code: 'Space' });
    space();
    expect(pressed('Pause')).toBe('true');
    space();
    expect(pressed('1×')).toBe('true');
    expect(newsList()).not.toBeInTheDocument();
    // Closed by a click elsewhere, focus stays where the click put it.
    fireEvent.click(ticker()!);
    const sales = screen.getByRole('region', { name: 'Sales' });
    const button = within(sales).getAllByRole('button')[0];
    fireEvent.pointerDown(button);
    button.focus();
    expect(newsList()).not.toBeInTheDocument();
    expect(document.activeElement).toBe(button);
  });

  it('an event card waits while the news list is open, and Space brings it up, paused', () => {
    vi.useFakeTimers();
    stubWidth(false);
    const store = createGameStore(eventsGame(400, [{ event: 'fuel', day: 401 }]));
    mount(store);
    pressN();
    expect(newsList()).toHaveTextContent('No news today.');
    playTo(store, 401);
    // The card has stopped the clock and waits for the list.
    expect(dialogs()).toEqual(['News']);
    expect(pressed('Pause')).toBe('true');
    fireEvent.keyDown(document.body, { key: ' ', code: 'Space' });
    expect(newsList()).not.toBeInTheDocument();
    const card = screen.getByRole('dialog', { name: FUEL_HEAD });
    // The card takes focus; the ticker doesn't take it back.
    expect(card.contains(document.activeElement)).toBe(true);
    expect(pressed('Pause')).toBe('true');
  });

  it('an event card on a year-end day shows first, then the report', () => {
    const s = eventsGame(361, []);
    s.pauseReasons = ['yearEnd', 'news'];
    s.yearReports = [REPORT];
    s.cards = [{ kind: 'event', event: 'peak', head: { key: 'ev.peak.head' }, body: { key: 'card.peak', params: { n: 14, days: 60 } },
      you: { key: 'news.you.effects', params: { effects: 'requests:+30%,margin:+15%' } }, tip: false }];
    mount(createGameStore(s));
    expect(dialogs()).toEqual(['A strong peak season is coming']);
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(dialogs()).toEqual(['Year 1 report']);
  });

  it('in a guided game the ticker appears on day 150 with its note, and N does nothing before', () => {
    vi.useFakeTimers();
    stubWidth(false);
    const s = eventsGame(149, [], true);
    for (const part of ['deptUpgrades', 'officeUpgrades', 'companyUpgrades'] as const) revealPart(s, part, { note: false });
    const store = createGameStore(s);
    mount(store);
    playTo(store, 149);
    expect(ticker()).not.toBeInTheDocument();
    expect(document.querySelector('[data-guide="news"]')).toBeNull();
    pressN();
    expect(newsList()).not.toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).not.toHaveTextContent('Show the news');
    fireEvent.keyDown(document.body, { key: 'Escape' });

    playTo(store, 150);
    const note = screen.getByRole('dialog', { name: 'New' });
    expect(note).toHaveTextContent('New: the news. From now on the market can turn');
    expect(document.querySelector('[data-guide="news"]')).toBe(ticker());
    expect(ticker()).toHaveAccessibleName('News: No news today.');
    expect(pressed('Pause')).toBe('true');
    fireEvent.click(within(note).getByRole('button', { name: 'Got it' }));
    expect(ticker()).toHaveClass('has-dot');
    // The dot goes when the list first opens.
    pressN();
    expect(newsList()).toBeInTheDocument();
    expect(isFresh(store.getState(), 'news')).toBe(false);
    pressN();
    expect(ticker()).not.toHaveClass('has-dot');
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveTextContent('Show the news');
  });

  it('in a game without the tutorial the ticker is there from day 0', () => {
    stubWidth(false);
    mount(createGameStore(gameOnDay(0)));
    expect(ticker()).toHaveAccessibleName('News: No news today.');
    expect(ticker()).not.toHaveClass('has-dot');
    pressN();
    expect(newsList()).toHaveTextContent('No news today.');
    cleanup();
    stubWidth(true);
    mount(createGameStore(gameOnDay(0)));
    expect(ticker()).toBeInTheDocument();
    // On the phone the list is a bottom sheet: a modal, closed with N, Esc or its ✕.
    pressN();
    expect(newsList()).toHaveAttribute('aria-modal', 'true');
    expect(document.querySelector('.game-body')).toHaveAttribute('inert');
    pressN();
    expect(newsList()).not.toBeInTheDocument();
    fireEvent.click(ticker()!);
    fireEvent.click(within(newsList()!).getByRole('button', { name: 'Close' }));
    expect(newsList()).not.toBeInTheDocument();
  });

  it("the first downturn's card says where to let staff go, the second doesn't", () => {
    vi.useFakeTimers();
    stubWidth(false);
    const store = createGameStore(eventsGame(400, [{ event: 'fuel', day: 400 }, { event: 'rateWar', day: 420 }]));
    mount(store);
    playTo(store, 400);
    const first = screen.getByRole('dialog', { name: FUEL_HEAD });
    expect(first).toHaveTextContent(TIP);
    fireEvent.click(within(first).getByRole('button', { name: 'Got it' }));
    playTo(store, 420);
    const second = screen.getByRole('dialog', { name: 'Too many ships, too little cargo: carriers cut rates' });
    expect(second).toHaveTextContent('Margin −10% in every office.');
    expect(second).not.toHaveTextContent(TIP);
  });

  describe("a click on the news or the map opens an event's card again", () => {
    /** The strike's headline and its row's title, read from the game. */
    function strikeWords(store: GameStore) {
      const ev = store.getState().events!.live.find((e) => e.event === 'strike')!;
      const city = t('en', PORTS[ev.portIds[0] as PortId].cityKey);
      return { ev, head: `Dock workers at ${city} threaten to strike`, row: `Port strike · ${city}`, city };
    }
    const row = (title: string) =>
      within(newsList()!).getAllByRole('button').find((b) => b.querySelector('b')?.textContent === title)!;
    const nowLine = (card: HTMLElement) => [...card.querySelectorAll('.news-you')].find((d) => d.querySelector('b')?.textContent === 'Now');

    it.each([false, true])(
      'from the list (phone: %s): the same card with its day and Now, the clock held, no state changed; Got it gives focus back to the ticker',
      (narrow) => {
        vi.useFakeTimers();
        stubWidth(narrow);
        const store = createGameStore(eventsGame(400, [{ event: 'strike', day: 400 }]));
        mount(store);
        playTo(store, 400);
        const first = screen.getByRole('dialog');
        const body = first.querySelector('.launch-text')!.textContent;
        const forYou = first.querySelector('.news-you')!.textContent;
        fireEvent.click(within(first).getByRole('button', { name: 'Got it' }));
        expect(pressed('1×')).toBe('true');
        playTo(store, 402);
        const { head, row: title } = strikeWords(store);
        fireEvent.click(ticker()!);
        fireEvent.click(row(title));
        expect(newsList()).not.toBeInTheDocument();
        const before = store.getState();
        const card = screen.getByRole('dialog', { name: head });
        expect(dialogs()).toEqual([head]);
        expect(card).toHaveAttribute('aria-modal', 'true');
        expect(card.querySelector('.launch-form')).toHaveTextContent(/^News · Day 400$/);
        // The words the card was announced with, then where things stand today.
        expect(body).toMatch(/in 10 days/);
        expect(card.querySelector('.launch-text')).toHaveTextContent(body!);
        expect(card.querySelector('.news-you')).toHaveTextContent(forYou!);
        expect(nowLine(card)).toHaveTextContent(/^NowDay 410 · in 8 days$/);
        expect(card.contains(document.activeElement)).toBe(true);
        // It holds the clock like the Software screen: no news pause, no card, nothing in the game changed.
        expect(pressed('Pause')).toBe('true');
        act(() => {
          vi.advanceTimersByTime(B.dayMs * 3);
        });
        expect(store.getState()).toBe(before);
        expect(before.pauseReasons).toEqual([]);
        expect(before.cards).toEqual([]);
        fireEvent.click(within(card).getByRole('button', { name: 'Got it' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(document.activeElement).toBe(ticker());
        expect(store.getState()).toBe(before);
        expect(pressed('1×')).toBe('true');
        playTo(store, 403);
      },
    );

    it('the reopened card reads as announced: the first slump card says where to let staff go, opened again it does not', () => {
      vi.useFakeTimers();
      stubWidth(false);
      const store = createGameStore(eventsGame(400, [{ event: 'fuel', day: 400 }]));
      mount(store);
      playTo(store, 400);
      expect(screen.getByRole('dialog', { name: FUEL_HEAD })).toHaveTextContent(TIP);
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      fireEvent.click(ticker()!);
      fireEvent.click(row('Fuel surcharge jump'));
      const card = screen.getByRole('dialog', { name: FUEL_HEAD });
      expect(card).toHaveTextContent('In 7 days carriers add a fuel surcharge that lasts 60 days.');
      expect(card).toHaveTextContent('Margin −15% in every office.');
      expect(card).not.toHaveTextContent(TIP);
      expect(nowLine(card)).toHaveTextContent(/^NowDay 407 · in 7 days$/);
    });

    it('with Pause for big moments off the clock runs under it, and when its event ends the card stays, saying it is over', () => {
      vi.useFakeTimers();
      stubWidth(false);
      const store = createGameStore(eventsGame(400, [{ event: 'gulls', day: 400 }]));
      mount(store, { ...baseSettings, autoPause: false });
      playTo(store, 400);
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      const ev = store.getState().events!.live[0];
      const city = t('en', PORTS[ev.portIds[0] as PortId].cityKey);
      fireEvent.click(ticker()!);
      fireEvent.click(row(`Seagulls take over the cranes · ${city}`));
      const card = screen.getByRole('dialog', { name: `Seagulls take over the cranes at ${city}` });
      expect(card).toHaveTextContent('“Pause for big moments” is off, so the game keeps running.');
      expect(pressed('1×')).toBe('true');
      expect(nowLine(card)).toHaveTextContent(new RegExp(`^Now${city} closed · \\d days? left$`));
      // Focus stays where the player put it as the days go by under the card.
      within(card).getByRole('button', { name: 'Got it' }).focus();
      playTo(store, ev.endDay + 1);
      expect(document.activeElement).toBe(within(card).getByRole('button', { name: 'Got it' }));
      expect(store.getState().events!.live).toEqual([]);
      expect(screen.getByRole('dialog', { name: `Seagulls take over the cranes at ${city}` })).toBe(card);
      expect(nowLine(card)).toHaveTextContent(`NowSeagulls take over the cranes · ${city}: over`);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(ticker());
    });

    it("an event's own card still waiting just comes up, never twice; another event's waits for the reopened one", () => {
      vi.useFakeTimers();
      stubWidth(false);
      const store = createGameStore(eventsGame(400, [{ event: 'strike', day: 400 }, { event: 'fuel', day: 401 }]));
      mount(store);
      playTo(store, 400);
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      const { head } = strikeWords(store);
      // The list is open as the fuel surcharge is announced: its card waits for the list.
      fireEvent.click(ticker()!);
      playTo(store, 401);
      expect(dialogs()).toEqual(['News']);
      fireEvent.click(row('Fuel surcharge jump'));
      expect(dialogs()).toEqual([FUEL_HEAD]);
      expect(screen.getByRole('dialog', { name: FUEL_HEAD }).querySelector('.launch-form')).toHaveTextContent(/^News$/);
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      expect(dialogs()).toEqual([]);
      expect(store.getState().cards).toEqual([]);

      // Again with the strike's row: its card opens again first, and the waiting card follows it.
      const s2 = createGameStore(eventsGame(400, [{ event: 'strike', day: 400 }, { event: 'fuel', day: 401 }]));
      cleanup();
      mount(s2);
      playTo(s2, 400);
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      fireEvent.click(ticker()!);
      playTo(s2, 401);
      fireEvent.click(row(strikeWords(s2).row));
      expect(dialogs()).toEqual([head]);
      expect(pressed('Pause')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      expect(dialogs()).toEqual([FUEL_HEAD]);
      expect(pressed('Pause')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      expect(dialogs()).toEqual([]);
      expect(pressed('1×')).toBe('true');
    });

    it("a GoFreight launch's row opens the Software screen", () => {
      stubWidth(false);
      const s = eventsGame(400, []);
      s.day = 400;
      s.events!.news.unshift({ day: 398, untilDay: 407, msg: { key: 'card.news.gofreightFms' }, eventId: null });
      mount(createGameStore(s));
      fireEvent.click(ticker()!);
      fireEvent.click(row('Startup GoFreight launches a cloud FMS.'));
      expect(newsList()).not.toBeInTheDocument();
      expect(dialogs()).toEqual(['Software']);
    });

    it("from the map: a tag opens its card, focus comes back to the tag, and the ticker's new dot stays", () => {
      vi.useFakeTimers();
      stubWidth(false);
      const s = eventsGame(400, [{ event: 'stuck', day: 400 }], true);
      for (const part of GUIDE_PARTS) revealPart(s, part, { note: false });
      const store = createGameStore(s);
      mount(store);
      expect(isFresh(store.getState(), 'news')).toBe(true);
      playTo(store, 400);
      const head = screen.getByRole('dialog').querySelector('h2')!.textContent!;
      fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
      const ev = store.getState().events!.live[0];
      const tag = document.querySelector<SVGGElement>(`.ev-tag[data-event-id="${ev.id}"]`)!;
      fireEvent.click(tag.querySelector('.ev-label')!);
      const card = screen.getByRole('dialog', { name: head });
      expect(card.querySelector('.launch-form')).toHaveTextContent(/^News · Day 400$/);
      expect(pressed('Pause')).toBe('true');
      fireEvent.click(within(card).getByRole('button', { name: 'Got it' }));
      expect(document.activeElement).toBe(tag);
      expect(isFresh(store.getState(), 'news')).toBe(true);
      expect(ticker()).toHaveClass('has-dot');
      // Space on the tag pauses and resumes, as everywhere; Enter opens the card.
      expect(pressed('1×')).toBe('true');
      fireEvent.keyDown(tag, { key: ' ', code: 'Space' });
      expect(dialogs()).toEqual([]);
      expect(pressed('Pause')).toBe('true');
      fireEvent.keyDown(tag, { key: ' ', code: 'Space' });
      expect(pressed('1×')).toBe('true');
      fireEvent.keyDown(tag, { key: 'Enter', code: 'Enter' });
      expect(screen.getByRole('dialog', { name: head })).toBeInTheDocument();
    });

    it("from the map, a canal's ring with several events opens the news list", () => {
      stubWidth(false);
      const s = eventsGame(400, []);
      s.day = 400;
      const base = { announcedDay: 390, turnDay: null, twist: null, waters: null, portIds: [], shipmentIds: [], ship: null,
        carrier: null, form: 1 as const, late: null };
      const words = (event: EventId) => ({ head: { key: `ev.${event}.name` as const }, body: { key: `ev.${event}.name` as const }, you: { key: `ev.${event}.name` as const } });
      s.events!.live = [
        { ...base, id: 'e1', event: 'stuck', gate: 'panama', startDay: 399, endDay: 405, card: words('stuck') },
        { ...base, id: 'e2', event: 'drought', gate: 'panama', startDay: 395, endDay: 480, card: words('drought') },
      ];
      mount(createGameStore(s));
      fireEvent.click(document.querySelector('.ev-ring[data-ring-for="panama"]')!);
      expect(dialogs()).toEqual(['News']);
    });

    it('once the run has ended nothing opens, and nothing is left to open later', () => {
      stubWidth(false);
      const s = eventsGame(400, []);
      s.day = 400;
      s.events!.live = [{
        id: 'e1', event: 'stuck', gate: 'suez', announcedDay: 398, startDay: 398, endDay: 405, turnDay: null, twist: null,
        waters: null, portIds: [], shipmentIds: [], ship: 'Plucky Tern', carrier: null, form: 1, late: null,
        card: { head: { key: 'ev.stuck.name' }, body: { key: 'ev.stuck.name' }, you: { key: 'ev.stuck.name' } },
      }];
      s.ended = { reason: 'bankrupt', day: 400 };
      const store = createGameStore(s);
      mount(store);
      fireEvent.click(document.querySelector('.ev-tag .ev-label')!);
      expect(screen.queryByRole('dialog', { name: 'Ship stuck in a canal' })).not.toBeInTheDocument();
      // The click was refused, not merely hidden: a board that comes back to life has no card waiting from it.
      act(() => store.update((x) => void (x.ended = null)));
      expect(screen.queryByRole('dialog', { name: 'Ship stuck in a canal' })).not.toBeInTheDocument();
    });
  });
});
