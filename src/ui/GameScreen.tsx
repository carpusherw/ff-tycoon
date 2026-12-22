import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Speed } from '../app/clock';
import type { Settings } from '../app/persistence';
import { useGameState, type GameStore } from '../app/store';
import { useGameClock } from '../app/useGameClock';
import { useT } from '../i18n/I18nProvider';
import type { MsgKey } from '../i18n';
import { nextDayEffects } from '../rules/effects';
import { endGuidance, endTour } from '../rules/guidance';
import type { UpgradeId } from '../rules/catalog';
import { GUIDE_PARTS, isFresh, isRevealed, markSeen, noteOf, revealPart, type GuidePart, type GuideTargetId } from '../rules/guidance';
import { cardWaiting } from '../rules/eventStep';
import { letGo } from '../rules/letGo';
import type { MarketEvent } from '../rules/marketEvents';
import { dismissCard } from '../rules/software';
import { moveOwner, startHiring } from '../rules/staff';
import type { DeptKey } from '../rules/types';
import { buyUpgrade, setPolicy } from '../rules/upgrades';
import { PORTS, type PortId } from '../rules/world';
import { runAction } from './actions';
import { DepartmentBoard, type HireError } from './DepartmentBoard';
import { nameLangOf } from './format';
import { GuideBubble, guideAttr } from './guide/GuideBubble';
import { NewDot } from './guide/NewDot';
import { GuidedTour } from './guide/GuidedTour';
import { GUIDE_PLACES, type PhoneTab } from './guide/places';
import { tourSteps } from './guide/tour';
import { cardStats, HiringDialog } from './HiringDialog';
import { HotkeyHelpDialog } from './HotkeyHelpDialog';
import { NewsCardDialog } from './NewsCardDialog';
import { EventCardDialog } from './news/EventCardDialog';
import { NewsList } from './news/NewsList';
import { eventNow, tickerLines } from './news/newsLines';
import { NewsTicker } from './news/NewsTicker';
import { OpenPopoverContext } from './openPopovers';
import { HotkeyHoldContext, useHotkeys } from './useHotkeys';
import { WorldMap } from './map/WorldMap';
import { OfficeSwitcher, stepOffice } from './OfficeSwitcher';
import { PauseBanner } from './PauseBanner';
import { SettingsDialog } from './SettingsDialog';
import { SoftwareDialog } from './SoftwareDialog';
import { Tooltip } from './Tooltip';
import { LogSection, MoneySection, SidePanel } from './SidePanel';
import { TopBar } from './TopBar';
import { CompanyUpgrades, DeptUpgradesSheet, OFFICE_UPGRADES, OFFICE_UPGRADES_HOTKEY, UpgradeList, UpgradesDialog } from './Upgrades';
import { useMediaQuery } from './useMediaQuery';
import { YearReportDialog } from './YearReportDialog';

export const NARROW_QUERY = '(max-width: 768px)';
/**
 * Touch only: some input is a finger, and none is a precise pointer or can hover. Then there's most likely
 * no keyboard to use the shortcuts with, so the shortcuts button is left out. Any mouse, trackpad or pen
 * keeps it. Browsers can't report a keyboard, so a tablet with only a keyboard attached counts as touch only.
 */
function useTouchOnly(): boolean {
  const coarse = useMediaQuery('(any-pointer: coarse)');
  const fine = useMediaQuery('(any-pointer: fine)');
  const hover = useMediaQuery('(any-hover: hover)');
  return coarse && !fine && !hover;
}

export interface GameScreenProps {
  store: GameStore;
  settings: Settings;
  onSettingsChange: (next: Settings) => void;
  onNewGame: () => void;
  /** The last save failed; a warning shows until a save works again. */
  saveFailed?: boolean;
  /** Told whether each of the clock's saves worked. */
  onSaved?: (ok: boolean) => void;
}

const TABS: { id: PhoneTab; key: MsgKey }[] = [
  { id: 'offices', key: 'tab.offices' },
  { id: 'money', key: 'tab.money' },
  { id: 'log', key: 'tab.log' },
];

export function GameScreen({
  store,
  settings,
  onSettingsChange,
  onNewGame,
  saveFailed = false,
  onSaved,
}: GameScreenProps) {
  const i18n = useT();
  const { t } = i18n;
  const state = useGameState(store, (s) => s);
  // What the next played day uses: the board, the money panel and the top bar show it, worked out once per state.
  const fx = useMemo(() => nextDayEffects(state), [state]);
  const clock = useGameClock(store, settings, onSaved);
  const narrow = useMediaQuery(NARROW_QUERY);
  const touchOnly = useTouchOnly();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [softwareOpen, setSoftwareOpen] = useState(false);
  // The company's upgrades and policies (top bar, U), and the office on screen's.
  const [upgradesOpen, setUpgradesOpen] = useState(false);
  const [officeUpgradesOpen, setOfficeUpgradesOpen] = useState(false);
  // The phone's bottom sheet with a department's header items; a modal, so the board goes inert behind it.
  const [sheetDept, setSheetDept] = useState<DeptKey | null>(null);
  // Leaving the phone layout closes it, so it doesn't come back on its own later.
  useEffect(() => {
    if (!narrow) setSheetDept(null);
  }, [narrow]);
  // The news list: a popover under the ticker on the laptop, a bottom sheet (a modal) on the phone.
  const [newsOpen, setNewsOpen] = useState(false);
  const tickerRef = useRef<HTMLButtonElement>(null);
  const [hireError, setHireError] = useState<HireError | null>(null);
  // The office on screen: the owner's at first, and theirs again if the chosen one is gone.
  const ownerOfficeId = state.employees.find((e) => e.isOwner)?.officeId ?? state.offices[0]?.id ?? '';
  const [chosenOfficeId, setViewedOfficeId] = useState(ownerOfficeId);
  const viewedOfficeId = state.offices.some((o) => o.id === chosenOfficeId) ? chosenOfficeId : ownerOfficeId;
  // The phone's section tab and department tab live here, so a job ad's outcome can bring its department on screen.
  const [phoneTab, setPhoneTab] = useState<PhoneTab>('offices');
  const [deptTab, setDeptTab] = useState<DeptKey>(() => state.employees.find((e) => e.isOwner)?.dept ?? 'sales');
  /** Puts an office's department on screen: that office, and on the phone the Offices tab and that department. */
  const reveal = useCallback((officeId: string, dept: DeptKey) => {
    setViewedOfficeId(officeId);
    setPhoneTab('offices');
    setDeptTab(dept);
  }, []);
  /** Puts an office on screen from the map: that office, and on the phone the Offices tab with its board. */
  const showOffice = useCallback((officeId: string) => {
    setViewedOfficeId(officeId);
    setPhoneTab('offices');
  }, []);
  const gearRef = useRef<HTMLButtonElement>(null);
  // Popovers that hold the game's keys while open (the "+N" staff list), counted.
  const [holds, setHolds] = useState(0);
  const hold = useCallback((held: boolean) => setHolds((n) => n + (held ? 1 : -1)), []);
  // Popovers open on the board (a department's upgrades, the "+N" staff list, a map pin's popup), each with a way to
  // close it: cards and the year report wait for them as for a dialog. Not the same set as `holds`: a pin's popup
  // leaves the game's keys on, so Space still pauses.
  const popoverClosers = useRef(new Set<() => void>());
  const [popovers, setPopovers] = useState(0);
  const popoverOpen = useCallback((close: () => void) => {
    const closers = popoverClosers.current;
    closers.add(close);
    setPopovers(closers.size);
    return () => {
      closers.delete(close);
      setPopovers(closers.size);
    };
  }, []);
  // Once the run has ended the board is frozen under the end-of-run celebration: no dialogs, no keys, no clicks.
  const frozen = state.ended !== null;
  const hiringOpen = state.hiring !== null && !frozen;
  // A waiting news card (a GoFreight launch) pops up whatever the setting; with "Pause for big moments" on it has
  // stopped the clock. A year end with that setting on gets the year's report as a modal; old saves without a report
  // keep the banner. Each waits for any other open dialog or popover, and the report also for the cards, so only one
  // dialog shows and listens for Escape at a time.
  const upgradesShown = (upgradesOpen || officeUpgradesOpen) && !frozen;
  const shownSheet = narrow && !frozen ? sheetDept : null;
  // The ticker and its list hide until their day in a guided game (§16), N with them.
  const newsShown = isRevealed(state, 'news');
  const listOpen = newsOpen && newsShown && !frozen;
  const newsSheet = listOpen && narrow;
  // An event's card opened again from the news list or the map (§12), with the event as it was then, so it stays
  // readable after the event is over. A modal like the Software screen.
  const [reopened, setReopened] = useState<MarketEvent | null>(null);
  const reopenedShown = reopened !== null && !frozen;
  // The same card object while it's open, so the dialog takes focus once, not again with every day played under it.
  const reopenedCard = useMemo(
    () => reopened && ({ kind: 'event', event: reopened.event, ...reopened.card, tip: false } as const),
    [reopened],
  );
  // Every dialog but the hiring one, which the stars note shows over.
  const otherDialogOpen =
    settingsOpen ||
    helpOpen ||
    softwareOpen ||
    upgradesShown ||
    shownSheet !== null ||
    newsSheet ||
    reopenedShown;
  const dialogOpen = hiringOpen || otherDialogOpen;
  // A guided new game opens with its tour, paused on day 0: a modal like the dialogs, so cards and keys wait. The step
  // is the screen's own, so a reload starts the tour again from the top.
  const tourOpen = state.guidance?.tourPending === true && !frozen;
  const [tourStep, setTourStep] = useState(0);
  const tourGuide = tourSteps(touchOnly);
  const tourAt = Math.min(tourStep, tourGuide.length - 1);
  const tourShown = tourOpen && !dialogOpen;
  // The last step points at the speed buttons, which can be clicked through it; the board stays live behind it.
  const tourPassThrough = tourShown && tourAt === tourGuide.length - 1;
  const otherOpen = dialogOpen || tourOpen;
  // A card or the report also waits for an open popover, which isn't modal, so the board stays live for it.
  const waiting = otherOpen || popovers > 0;
  // The reading-a-candidate note is about the hiring dialog, so it is the one card that shows over it (over popovers too, which
  // the dialog's backdrop covers). The rules queue it first in line.
  const first = state.cards[0] ?? null;
  const hiringTip =
    hiringOpen && !otherDialogOpen && !tourOpen && first?.kind === 'note' && first.part === 'potential';
  const card = !frozen && (!waiting || hiringTip) ? first : null;
  // A note about a part that has just appeared is drawn as the guide bubble; any other card as the news card.
  const note = card?.kind === 'note' ? card : null;
  const newsCard = card && (card.kind === 'launch' || card.kind === 'away') ? card : null;
  const eventCard = card?.kind === 'event' ? card : null;
  const lastReport = state.yearReports.at(-1) ?? null;
  const yearEnded = settings.autoPause && state.pauseReasons.includes('yearEnd');
  const report = yearEnded && !frozen && !waiting && card === null ? lastReport : null;
  const modalOpen = otherOpen || report !== null || card !== null;
  // A card or report held back only by popovers. Its pause stands: the player's way to play on (Space, the banner's
  // Resume) puts the popovers away instead, so it comes up with the clock still stopped.
  const heldBack =
    !frozen && !otherOpen && popovers > 0 && (state.cards.length > 0 || (yearEnded && lastReport !== null));
  const bannerReasons = state.pauseReasons.filter((r) => !(report && r === 'yearEnd') && !(card && r === 'news'));
  const { pauseFor } = clock;
  const rootRef = useRef<HTMLDivElement>(null);
  // The office and department of the open (or last) hiring session, which may have come from a save.
  const session = useRef<{ officeId: string; dept: DeptKey } | null>(null);
  useEffect(() => {
    if (state.hiring) session.current = { officeId: state.hiring.officeId, dept: state.hiring.dept };
  }, [state.hiring]);
  // After hiring, that office and department come on screen and focus goes to its Hire button (else the game
  // itself), so keyboard users never land on the bare page. The button is focused once it has rendered.
  const [focusHire, setFocusHire] = useState<{ dept: DeptKey } | null>(null);
  const returnFocus = useCallback(
    (dept: DeptKey) => {
      const officeId = session.current?.dept === dept ? session.current.officeId : null;
      if (officeId && store.getState().offices.some((o) => o.id === officeId)) reveal(officeId, dept);
      setFocusHire({ dept });
    },
    [store, reveal],
  );
  useEffect(() => {
    if (!focusHire) return;
    const root = rootRef.current;
    (root?.querySelector<HTMLElement>(`[data-hire-dept="${focusHire.dept}"]:not(:disabled)`) ?? root)?.focus({ preventScroll: true });
  }, [focusHire]);
  const focusRoot = useCallback(() => rootRef.current?.focus({ preventScroll: true }), []);
  const workHere = useCallback(
    (dept: DeptKey) => store.update((s) => moveOwner(s, dept, viewedOfficeId)),
    [store, viewedOfficeId],
  );
  // Pays for a job ad; an open session would be charged again and replaced, so there's never a second one.
  const postJobAd = useCallback(
    (officeId: string, dept: DeptKey) => {
      if (!officeId || store.getState().hiring) return;
      const r = runAction(store, (s) => startHiring(s, nextDayEffects(s), officeId, dept));
      setHireError(r.ok ? null : { officeId, dept, reason: r.reason });
      // A refusal is shown under that office's department, so it comes on screen.
      if (!r.ok) reveal(officeId, dept);
    },
    [store, reveal],
  );
  const hireHere = useCallback((dept: DeptKey) => postJobAd(viewedOfficeId, dept), [postJobAd, viewedOfficeId]);
  // Lets someone go; focus then goes to their department's Hire button, and a refusal shows under its header.
  const letGoHere = useCallback(
    (employeeId: string) => {
      const e = store.getState().employees.find((x) => x.id === employeeId);
      if (!e) return;
      const r = runAction(store, (s) => letGo(s, nextDayEffects(s), employeeId));
      // Only a refusal is shown; letting someone go leaves a job ad's refusal elsewhere on screen.
      if (!r.ok) setHireError({ officeId: e.officeId, dept: e.dept, reason: r.reason });
      setFocusHire({ dept: e.dept });
    },
    [store],
  );

  // The clock holds still while you pick a candidate, then comes back to the speed you had.
  useEffect(() => {
    if (!hiringOpen || !settings.autoPause) return;
    return pauseFor('hiring');
  }, [hiringOpen, settings.autoPause, pauseFor]);
  // Settings and the shortcut list are menus the player opened, so they hold the clock even with auto-pause off.
  useEffect(() => {
    if (!settingsOpen) return;
    return pauseFor('settings');
  }, [settingsOpen, pauseFor]);
  useEffect(() => {
    if (!helpOpen) return;
    return pauseFor('help');
  }, [helpOpen, pauseFor]);
  // The software screen holds the clock like hiring: only with "Pause for big moments" on.
  useEffect(() => {
    if (!softwareOpen || !settings.autoPause) return;
    return pauseFor('software');
  }, [softwareOpen, settings.autoPause, pauseFor]);
  // So does an event's card opened again; it adds no news pause.
  useEffect(() => {
    if (!reopenedShown || !settings.autoPause) return;
    return pauseFor('eventCard');
  }, [reopenedShown, settings.autoPause, pauseFor]);

  // Puts the front card away, and with See software opens the software screen. A card that stopped the clock lets
  // it play again once nothing else holds it; a year end still waiting brings its report up instead.
  const { autoPause } = settings;
  const { resume } = clock;
  const putCardAway = useCallback(
    (see: boolean) => {
      store.update((s) => {
        dismissCard(s);
        // See software shows a Software still hidden, already opened: no note, no dot.
        if (see) {
          revealPart(s, 'software', { note: false });
          markSeen(s, 'software');
        }
      });
      if (see) setSoftwareOpen(true);
      if (autoPause && store.getState().pauseReasons.length === 0) resume();
    },
    [store, autoPause, resume],
  );
  // The upgrade dialogs hold the clock like the hiring dialog: only with "Pause for big moments" on.
  useEffect(() => {
    if (!upgradesShown || !settings.autoPause) return;
    return pauseFor('upgrades');
  }, [upgradesShown, settings.autoPause, pauseFor]);
  const buy = useCallback(
    (id: UpgradeId, officeId: string | null) => runAction(store, (s) => buyUpgrade(s, id, officeId)),
    [store],
  );
  const policy = useCallback((id: UpgradeId, on: boolean) => runAction(store, (s) => setPolicy(s, id, on)), [store]);

  // First-time guidance: the parts still hidden, and the new dot, which goes the first time its part is opened.
  const shown = (part: GuidePart) => isRevealed(state, part);
  // Settings reads the tutorial ticked while this run still has parts to show (even if the setting, which is for the
  // next new game, was switched off before continuing it), so unticking it shows them now.
  const partsHidden = state.guidance !== null && GUIDE_PARTS.some((p) => !shown(p));
  const tutorialShown = settings.tutorial || partsHidden;
  const fresh = (part: GuidePart) => isFresh(state, part);
  const seen = useCallback(
    (part: GuidePart) => {
      if (isFresh(store.getState(), part)) store.update((s) => markSeen(s, part));
    },
    [store],
  );
  // Opening the list the first time takes the ticker's new dot away.
  const toggleNews = () => {
    if (!newsOpen) seen('news');
    setNewsOpen((v) => !v);
  };
  const closeNews = useCallback(() => setNewsOpen(false), []);
  // A card opened from the list gives focus back to the ticker. The list can't put it there itself: it closes as the
  // card opens, when the page under the card no longer takes focus, so the card finds nothing to give it back to. One
  // opened from the map gives it back to its sign, which the map focuses first (the card does that), or to the game if
  // the sign has gone.
  const reopenedFromList = useRef(false);
  /**
   * Opens an event's card again, unless its own card still waits to be read: that one comes up instead, once
   * whatever holds it is gone. Nothing opens once the run has ended.
   */
  const openEvent = useCallback(
    (eventId: string, fromList = false) => {
      const s = store.getState();
      const ev = s.events?.live.find((e) => e.id === eventId);
      if (s.ended || !ev || cardWaiting(s, ev)) return;
      reopenedFromList.current = fromList;
      setReopened(ev);
    },
    [store],
  );
  // A GoFreight launch's row does what its card's main button does: it shows Software (even a hidden one, already
  // opened) and opens it.
  const seeSoftware = useCallback(() => {
    const s = store.getState();
    if (!isRevealed(s, 'software') || isFresh(s, 'software')) {
      store.update((x) => {
        revealPart(x, 'software', { note: false });
        markSeen(x, 'software');
      });
    }
    setSoftwareOpen(true);
  }, [store]);
  const openFromList = useCallback(
    (eventId: string | null) => {
      setNewsOpen(false);
      if (eventId === null) seeSoftware();
      else openEvent(eventId, true);
    },
    [seeSoftware, openEvent],
  );
  const reopenedClosed = useCallback(() => {
    const ticker = reopenedFromList.current ? tickerRef.current : null;
    (ticker?.isConnected ? ticker : rootRef.current)?.focus({ preventScroll: true });
  }, []);
  // A canal's ring with several events opens the list, as the ticker does.
  const openNewsFromMap = () => {
    if (frozen) return;
    seen('news');
    setNewsOpen(true);
  };
  const lines = useMemo(() => tickerLines(i18n, state), [i18n, state]);
  const ticker = newsShown && (
    <NewsTicker ref={tickerRef} lines={lines} open={listOpen} fresh={fresh('news')} onOpen={toggleNews} />
  );
  const openSoftware = () => {
    seen('software');
    setSoftwareOpen(true);
  };
  const openUpgrades = () => {
    seen('companyUpgrades');
    setUpgradesOpen(true);
  };
  const openOfficeUpgrades = () => {
    seen('officeUpgrades');
    setOfficeUpgradesOpen(true);
  };
  const deptUpgradesSeen = useCallback(() => seen('deptUpgrades'), [seen]);
  /** On the phone, puts a guide target on screen: its tab, and for the owner's chip or Hire the owner's department. */
  const showTarget = useCallback(
    (target: GuideTargetId) => {
      const place = GUIDE_PLACES[target];
      if (!place) return;
      setPhoneTab(place.tab);
      const owner = place.dept === 'owner' ? store.getState().employees.find((e) => e.isOwner) : undefined;
      if (owner) reveal(owner.officeId, owner.dept);
    },
    [store, reveal],
  );
  const noteGuide = note ? noteOf(note.part) : undefined;
  // Before the bubble measures, so it finds its button there.
  useLayoutEffect(() => {
    if (narrow && noteGuide) showTarget(noteGuide.target);
  }, [narrow, noteGuide, showTarget]);
  // The reading-a-candidate note leaves the clock to the hiring dialog, which holds it (with "Pause for big moments" on) until it
  // closes and then comes back to the speed from before.
  const putNoteAway = () => (hiringTip ? store.update(dismissCard) : putCardAway(false));
  // The reading-a-candidate note lists the stats the hiring dialog's cards show, by the names they show them under.
  const candidateNote = note?.part === 'potential';
  const statLines = candidateNote
    ? cardStats(state.hiring?.dept ?? 'sales').map(({ name, about }) =>
        i18n.tx('guide.note.candidate.line', { name: <b>{t(name)}</b>, text: t(about) }),
      )
    : undefined;
  // On the phone each tour step first brings its target's tab (and for the owner's chip or Hire, their department).
  const tourTarget = tourShown ? ((narrow && tourGuide[tourAt].narrowTargets) || tourGuide[tourAt].targets)[0] : null;
  useLayoutEffect(() => {
    if (narrow && tourTarget) showTarget(tourTarget);
  }, [narrow, tourTarget, tourAt, showTarget]);
  // Starting the clock ends the tour, however it was started: Start, Space, 1 / 3 / 5 or a speed button.
  useEffect(() => {
    if (tourOpen && clock.speed !== 0) store.update(endTour);
  }, [tourOpen, clock.speed, store]);
  const skipTour = useCallback(() => store.update(endTour), [store]);
  // The tour's first step names the starter agents, so on the phone their pins come onto the map strip with the office.
  const agentsStep = tourShown && narrow && tourGuide[tourAt].id === 'map';
  const agentPorts = useMemo(
    () => state.agents.map((a) => a.portId).filter((p): p is PortId => p in PORTS),
    [state.agents],
  );
  const keepInView = agentsStep ? agentPorts : undefined;

  const play = (v: Speed) => () => {
    if (!clock.locked) clock.setSpeed(v);
  };
  // Resume, unless a card or report waits behind popovers with its pause stopping the clock: then the popovers go,
  // so it comes up, paused, and is dealt with first.
  const playOn = () => {
    if (!(heldBack && clock.locked)) return clock.resume();
    for (const close of [...popoverClosers.current]) close();
  };
  const moveTo = (dept: DeptKey) => () => {
    // Moving sends the owner's open tasks back to the queue, so the key for where they already are does nothing.
    const owner = store.getState().employees.find((e) => e.isOwner);
    if (owner?.dept !== dept || owner.officeId !== viewedOfficeId) workHere(dept);
  };
  /** Shows the previous or next office in office order; the office it went to, or null with one office. */
  const stepView = (step: 1 | -1) => {
    const id = stepOffice(store.getState(), viewedOfficeId, step);
    if (id) setViewedOfficeId(id);
    return id;
  };
  // The game's own keys; each dialog brings its own keys while it's open.
  useHotkeys(!frozen && !modalOpen && holds === 0, {
    space: () => {
      // A pause reason holding the clock is cleared the way the banner's Resume does it; either way
      // play comes back at the last speed played.
      if (clock.locked) playOn();
      else clock.setSpeed(clock.speed === 0 ? clock.lastSpeed : 0);
    },
    '1': play(1),
    '3': play(3),
    '5': play(5),
    s: moveTo('sales'),
    o: moveTo('ops'),
    a: moveTo('accounting'),
    h: () => {
      const owner = store.getState().employees.find((e) => e.isOwner);
      if (owner) postJobAd(owner.officeId, owner.dept);
    },
    'shift+s': () => hireHere('sales'),
    'shift+o': () => hireHere('ops'),
    'shift+a': () => hireHere('accounting'),
    '[': () => void stepView(-1),
    ']': () => void stepView(1),
    '?': () => setHelpOpen(true),
    // A hidden part's key does nothing.
    ...(shown('software') ? { w: openSoftware } : {}),
    ...(shown('companyUpgrades') ? { u: openUpgrades } : {}),
    // Bound even while hidden, as the job-ad keys are, so it never falls back to U: it does nothing until its button shows.
    'shift+u': () => {
      if (shown('officeUpgrades')) openOfficeUpgrades();
    },
    ...(newsShown ? { n: toggleNews } : {}),
  });

  // The office upgrades window has the board's office row, and [ and ] like the board's; a key puts focus on the chip of
  // the office it went to, once that chip is the pressed one.
  const [chipFocus, setChipFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!chipFocus) return;
    const chip = rootRef.current?.querySelector<HTMLElement>(`.up-dialog .office-tab[data-office="${chipFocus}"]`);
    chip?.focus();
    // On the phone the row scrolls sideways; the whole chip comes into it, not just as much as focus scrolls.
    chip?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    setChipFocus(null);
  }, [chipFocus]);
  const officeUpgradesKeys = {
    '[': () => setChipFocus(stepView(-1)),
    ']': () => setChipFocus(stepView(1)),
  };
  const viewedPort = state.offices.find((o) => o.id === viewedOfficeId)?.portId;
  const viewedCity = viewedPort && viewedPort in PORTS ? t(PORTS[viewedPort as PortId].cityKey) : '';
  const officeUpgradesTitle = t('upgrades.officeTitle', { city: viewedCity });
  const switcher = (
    <OfficeSwitcher
      state={state}
      officeId={viewedOfficeId}
      onSelect={setViewedOfficeId}
      actions={
        shown('officeUpgrades') && (
          <Tooltip text={officeUpgradesTitle} keys={[OFFICE_UPGRADES_HOTKEY]} className="office-ups">
            <button
              type="button"
              className={fresh('officeUpgrades') ? 'btn btn-soft btn-small has-dot' : 'btn btn-soft btn-small'}
              aria-keyshortcuts={OFFICE_UPGRADES_HOTKEY.join('+')}
              onClick={openOfficeUpgrades}
              {...guideAttr('officeUpgrades')}
            >
              {t('upgrades.officeButton')}
              {fresh('officeUpgrades') && <NewDot />}
            </button>
          </Tooltip>
        )
      }
    />
  );
  const board = (
    <DepartmentBoard
      state={state}
      fx={fx}
      officeId={viewedOfficeId}
      onWorkHere={workHere}
      onHire={hireHere}
      onLetGo={letGoHere}
      onBuyUpgrade={shown('deptUpgrades') ? buy : undefined}
      onOpenDeptUpgrades={setSheetDept}
      upgradesFresh={fresh('deptUpgrades')}
      onUpgradesSeen={deptUpgradesSeen}
      onOpenSoftware={shown('software') ? openSoftware : undefined}
      hireError={hireError}
      scrollTasks={!narrow}
      layout={narrow ? 'tabs' : 'columns'}
      deptTab={deptTab}
      onDeptTab={setDeptTab}
    />
  );
  const sections: Record<PhoneTab, ReactNode> = {
    offices: (
      <>
        {switcher}
        {board}
      </>
    ),
    money: <MoneySection state={state} fx={fx} />,
    log: <LogSection state={state} />,
  };

  return (
    // The screen fills the window (or, on a short one, just the height the board needs, and the page scrolls), so
    // growing queues scroll in place instead of moving the page.
    <ScreenContexts hold={hold} popoverOpen={popoverOpen}>
      <div ref={rootRef} className={narrow ? 'game is-fixed-height is-narrow' : 'game is-fixed-height'} tabIndex={-1}>
        {/* Outside the board, which goes inert under dialogs and the end of the run; once frozen it sits above
            the celebration. Play goes on, and the next save that works clears it. */}
        {saveFailed && (
          <p className={frozen ? 'card save-warning is-raised' : 'card save-warning'} role="alert">
            {t('save.failed')}
          </p>
        )}
        {/* While a dialog is open everything behind it is inert: no clicks, no focus, hidden from screen readers. */}
        <div className="game-body" inert={(modalOpen && !tourPassThrough) || frozen}>
          <TopBar
            state={state}
            fx={fx}
            speed={clock.speed}
            onSpeed={clock.setSpeed}
            locked={clock.locked}
            onSettings={() => setSettingsOpen(true)}
            gearRef={gearRef}
            onHelp={touchOnly ? undefined : () => setHelpOpen(true)}
            onSoftware={shown('software') ? openSoftware : undefined}
            onUpgrades={shown('companyUpgrades') ? openUpgrades : undefined}
            softwareFresh={fresh('software')}
            upgradesFresh={fresh('companyUpgrades')}
          />
          {/* The end-of-run overlay carries the message, so the banner steps aside. */}
          {!frozen && <PauseBanner reasons={bannerReasons} onResume={playOn} />}
          {narrow ? (
            <main className="game-main">
              <WorldMap
                state={state}
                fraction={clock.fraction}
                compact
                store={store}
                viewedOfficeId={viewedOfficeId}
                onSelectOffice={showOffice}
                onOfficeOpened={showOffice}
                popupVariant="sheet"
                keepInView={keepInView}
                ticker={ticker}
                onOpenEvent={openEvent}
                onOpenNews={openNewsFromMap}
              />
              <PhoneTabs sections={sections} tab={phoneTab} onTab={setPhoneTab} />
            </main>
          ) : (
            <main className="game-main game-grid">
              <div className="game-left">
                <WorldMap
                  state={state}
                  fraction={clock.fraction}
                  store={store}
                  viewedOfficeId={viewedOfficeId}
                  onSelectOffice={showOffice}
                  onOfficeOpened={showOffice}
                  popupVariant="anchored"
                  ticker={ticker}
                  onOpenEvent={openEvent}
                  onOpenNews={openNewsFromMap}
                />
                {switcher}
                {board}
              </div>
              <SidePanel state={state} fx={fx} />
            </main>
          )}
          {!narrow && (
            <NewsList
              state={state}
              open={listOpen}
              variant="popover"
              tickerRef={tickerRef}
              onClose={closeNews}
              onOpen={openFromList}
            />
          )}
        </div>
        {!frozen && (
          <>
            <HiringDialog store={store} onClosed={returnFocus} noteOpen={hiringTip} />
            <SoftwareDialog
              store={store}
              open={softwareOpen}
              holdsClock={settings.autoPause}
              fx={fx}
              onClose={() => setSoftwareOpen(false)}
              onClosed={focusRoot}
            />
            <NewsCardDialog
              state={state}
              card={newsCard}
              autoPause={settings.autoPause}
              onSee={() => putCardAway(true)}
              onLater={() => putCardAway(false)}
              onClosed={focusRoot}
            />
            <EventCardDialog
              card={eventCard}
              autoPause={settings.autoPause}
              onGotIt={() => putCardAway(false)}
              onClosed={focusRoot}
            />
            {narrow && (
              <NewsList
                state={state}
                open={listOpen}
                variant="sheet"
                tickerRef={tickerRef}
                onClose={closeNews}
                onOpen={openFromList}
              />
            )}
            {/* After the sheet, so it takes focus after the sheet has given its own back as it closed. */}
            <EventCardDialog
              card={reopenedCard}
              reopened={reopened ? { day: reopened.announcedDay, ...eventNow(i18n, state, reopened) } : undefined}
              autoPause={settings.autoPause}
              onGotIt={() => setReopened(null)}
              onClosed={reopenedClosed}
            />
            {tourShown && (
              <GuidedTour
                state={state}
                step={tourAt}
                touchOnly={touchOnly}
                narrow={narrow}
                lastSpeed={clock.lastSpeed}
                onStep={setTourStep}
                onSkip={skipTour}
                onStart={clock.setSpeed}
                onClosed={focusRoot}
              />
            )}
            {note && noteGuide && (
              <GuideBubble
                key={note.part}
                targets={[noteGuide.target]}
                // Kept off every candidate, so the first one's Hire and the others' cards stay in sight.
                avoid={candidateNote ? '.hire .cands' : undefined}
                wide={candidateNote}
                label={t('guide.new')}
                onEscape={putNoteAway}
                keys={{ enter: putNoteAway }}
                onClosed={focusRoot}
                actions={
                  <button type="button" className="btn" onClick={putNoteAway}>
                    {t('guide.gotIt')}
                  </button>
                }
              >
                <NoteText text={t(noteGuide.textKey)} list={statLines} />
              </GuideBubble>
            )}
            <YearReportDialog
              report={report}
              nameLang={report?.raises ? nameLangOf(state, report.raises.topOfficeId, report.raises.topName) : undefined}
              onContinue={clock.resume}
              onClosed={focusRoot}
            />
            <HotkeyHelpDialog
              open={helpOpen}
              onClose={() => setHelpOpen(false)}
              onClosed={focusRoot}
              showSoftware={shown('software')}
              showUpgrades={shown('companyUpgrades')}
              showOfficeUpgrades={shown('officeUpgrades')}
              showNews={newsShown}
            />
            <UpgradesDialog
              open={upgradesOpen}
              title={t('upgrades.companyTitle')}
              onClose={() => setUpgradesOpen(false)}
              onClosed={focusRoot}
              held={settings.autoPause}
            >
              <CompanyUpgrades state={state} onBuy={buy} onPolicy={policy} />
            </UpgradesDialog>
            <UpgradesDialog
              open={officeUpgradesOpen}
              title={officeUpgradesTitle}
              onClose={() => setOfficeUpgradesOpen(false)}
              onClosed={focusRoot}
              held={settings.autoPause}
              // The window is for the office on screen: stepping in it changes that office, as [ and ] do on the board.
              top={<OfficeSwitcher state={state} officeId={viewedOfficeId} onSelect={setViewedOfficeId} />}
              keys={officeUpgradesKeys}
            >
              <UpgradeList state={state} ids={OFFICE_UPGRADES} officeId={viewedOfficeId} onBuy={buy} />
            </UpgradesDialog>
            <DeptUpgradesSheet
              dept={shownSheet}
              state={state}
              officeId={viewedOfficeId}
              onBuy={buy}
              onClose={() => setSheetDept(null)}
            />
            <SettingsDialog
              open={settingsOpen}
              onClose={() => setSettingsOpen(false)}
              returnFocus={gearRef}
              settings={{ ...settings, tutorial: tutorialShown }}
              onSettingsChange={(next) => {
                // Another setting changed: the stored tutorial setting stays as it is.
                if (next.tutorial === tutorialShown) return onSettingsChange({ ...next, tutorial: settings.tutorial });
                // Switching the tutorial off mid-run shows every hidden part at once, without notes or dots.
                if (!next.tutorial) store.update(endGuidance);
                onSettingsChange(next);
              }}
              onNewGame={onNewGame}
            />
          </>
        )}
      </div>
    </ScreenContexts>
  );
}

/** What the board's popovers report to the screen: holding the game's keys, and being open. */
function ScreenContexts({
  hold,
  popoverOpen,
  children,
}: {
  hold: (held: boolean) => void;
  popoverOpen: (close: () => void) => () => void;
  children: ReactNode;
}) {
  return (
    <HotkeyHoldContext.Provider value={hold}>
      <OpenPopoverContext.Provider value={popoverOpen}>{children}</OpenPopoverContext.Provider>
    </HotkeyHoldContext.Provider>
  );
}

/** A note's text, its first sentence ("New: department upgrades.") in bold. */
/** A note's text, its first sentence the bold lead; with `list`, the text is a bold title over the list. */
function NoteText({ text, list }: { text: string; list?: readonly ReactNode[] }) {
  if (list)
    return (
      <>
        <p>
          <b>{text}</b>
        </p>
        {/* Drawn without bullets; the role keeps it a list for Safari's screen reader, which drops it then. */}
        <ul className="guide-list" role="list">
          {list.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </>
    );
  const lead = /^(.+?(?:\.(?=\s)|。))(.*)$/su.exec(text);
  return (
    <p>
      {lead ? (
        <>
          <b>{lead[1]}</b>
          {lead[2]}
        </>
      ) : (
        text
      )}
    </p>
  );
}

function PhoneTabs({
  sections,
  tab,
  onTab: setTab,
}: {
  sections: Record<PhoneTab, ReactNode>;
  tab: PhoneTab;
  onTab: (tab: PhoneTab) => void;
}) {
  const { t } = useT();
  const board = tab === 'offices';
  const base = useId();
  const tabId = (id: PhoneTab) => `${base}-tab-${id}`;
  const panelId = (id: PhoneTab) => `${base}-panel-${id}`;

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = TABS[(TABS.findIndex((x) => x.id === tab) + step + TABS.length) % TABS.length].id;
    setTab(next);
    document.getElementById(tabId(next))?.focus();
  };

  return (
    <>
      <div className="tabs" role="tablist" aria-label={t('tab.label')} onKeyDown={onKeyDown}>
        {TABS.map(({ id, key }) => (
          <button
            key={id}
            id={tabId(id)}
            type="button"
            role="tab"
            data-tab={id}
            className="tab"
            aria-selected={tab === id}
            aria-controls={tab === id ? panelId(id) : undefined}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {t(key)}
          </button>
        ))}
      </div>
      {/* Under the fixed top bar, map and tabs, the panel is the scroll area, except on the board,
          where the department tabs and column header stay put and the task list scrolls. */}
      <div
        className={board ? 'tab-panel is-board' : 'tab-panel scroll'}
        role="tabpanel"
        id={panelId(tab)}
        aria-labelledby={tabId(tab)}
        tabIndex={board ? undefined : 0}
      >
        {sections[tab]}
      </div>
    </>
  );
}
