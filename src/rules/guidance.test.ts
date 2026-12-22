import { B } from './balance';
import { UPGRADE_IDS } from './catalog';
import {
  GUIDE_NOTES,
  GUIDE_PARTS,
  endGuidance,
  endTour,
  isFresh,
  isRevealed,
  markSeen,
  overheadShows,
  partOfUpgrade,
  revealDue,
  revealPart,
  TIP_NOTES,
  type NotePart,
} from './guidance';
import { nextDayEffects } from './effects';
import { cancelHiring, startHiring } from './staff';
import { createGame } from './newGame';
import { dismissCard } from './software';
import { stepDay } from './step';
import { ship } from './testShips';
import type { GameState, NewsCard } from './types';
import { noGrowth } from './testStaff';

const opts = { seed: 1, homePortId: 'TPE', mode: 'normal' } as const;

/**
 * A run nobody manages, made to last past year 1 without the overhead tag: left alone, seed 1 TPE's bookings pile up
 * at the owner's office (the tag shows on day 206) and it goes bankrupt on day 360. So it gets cash and an Ops and an
 * Accounting hire, added by hand so the main random stream isn't touched.
 */
function staffed(s: GameState): GameState {
  s.cash = 10_000_000;
  for (const dept of ['ops', 'accounting'] as const) {
    s.employees.push({ id: `staff-${dept}`, name: 'Test Staff', officeId: 'o1', dept, isOwner: false, salary: 3000,
      hiredDay: 0, speed: 1, capacity: 3, winRate: 0.4, ...noGrowth(3000) });
  }
  return s;
}

/** A staffed, tutorial-on game with the tour finished, as the player pressing Start leaves it. */
function guided(): GameState {
  const s = createGame({ ...opts, tutorial: true });
  endTour(s);
  return staffed(s);
}

/** Acme Toys and its shipments booked at the home office: just enough for the overhead tag to show. */
function overheadTagShows(s: GameState): void {
  const { free, full, fullAdd, noticeable } = B.overhead;
  s.customers.push({ id: 'c1', name: 'Acme Toys', officeId: 'o1', status: 'active' });
  ship(s, Math.ceil(free + (noticeable * (full - free)) / fullAdd), 'origin');
}

/** Steps to `day`, resuming after each year end and putting away every card, as a player answering them would. */
function playAnswering(s: GameState, day: number): void {
  while (s.day < day && !s.ended) {
    stepDay(s);
    s.pauseReasons = s.pauseReasons.filter((r) => r !== 'yearEnd');
    while (s.cards.length > 0) dismissCard(s);
  }
}

const note = (part: NotePart): NewsCard => ({ kind: 'note', part });
const launch: NewsCard = { kind: 'launch', productId: 'gofreightFms', form: 'news', params: {} };

describe('the guide notes', () => {
  it('one note per part, in the order the parts appear, on the days from balance', () => {
    expect(GUIDE_NOTES.map((n) => n.part)).toEqual([...GUIDE_PARTS]);
    expect(GUIDE_NOTES.map((n) => [n.part, n.textKey, n.target])).toEqual([
      ['deptUpgrades', 'guide.note.deptUpgrades', 'deptUpgrades'],
      ['officeUpgrades', 'guide.note.officeUpgrades', 'officeUpgrades'],
      ['companyUpgrades', 'guide.note.companyUpgrades', 'companyUpgrades'],
      ['software', 'guide.note.software', 'software'],
      ['news', 'guide.note.news', 'news'],
    ]);
    expect(B.guidance.revealDay).toEqual({
      deptUpgrades: 60, officeUpgrades: 90, companyUpgrades: 120, software: 360, news: 150,
    });
    expect(GUIDE_NOTES.map((n) => n.when.filter((w) => 'day' in w))).toEqual([
      [{ day: 60 }], [{ day: 90 }], [{ day: 120 }], [{ day: 360 }], [{ day: 150 }],
    ]);
    expect(GUIDE_NOTES[3].when).toContainEqual({ moment: overheadShows });
  });

  it('department and hiring items belong to the department upgrades, office and company items to their own', () => {
    expect(partOfUpgrade('printer')).toBe('deptUpgrades');
    expect(partOfUpgrade('recruiter')).toBe('deptUpgrades');
    expect(partOfUpgrade('jobBoard')).toBe('deptUpgrades');
    expect(partOfUpgrade('espresso')).toBe('officeUpgrades');
    expect(partOfUpgrade('overtime')).toBe('companyUpgrades');
    expect(partOfUpgrade('standingDesk')).toBe('companyUpgrades');
    expect(UPGRADE_IDS.every((id) => GUIDE_PARTS.includes(partOfUpgrade(id)))).toBe(true);
  });
});

describe('parts that start hidden', () => {
  it('parts appear on days 60, 90, 120, 150 and 360, each with one note and the news pause', () => {
    const s = guided();
    const seen: Partial<Record<NotePart, number>> = {};
    while (s.day < 400) {
      stepDay(s);
      for (const c of s.cards) if (c.kind === 'note') seen[c.part] = s.day;
      if (s.cards.some((c) => c.kind === 'note')) expect(s.pauseReasons).toContain('news');
      s.pauseReasons = [];
      s.cards = [];
    }
    expect(seen).toEqual({ deptUpgrades: 60, officeUpgrades: 90, companyUpgrades: 120, news: 150, software: 360 });
  });

  it('every part is hidden until its day, then shows with a new dot', () => {
    const s = guided();
    expect(GUIDE_PARTS.map((p) => isRevealed(s, p))).toEqual([false, false, false, false, false]);
    playAnswering(s, 89);
    expect(GUIDE_PARTS.map((p) => isRevealed(s, p))).toEqual([true, false, false, false, false]);
    expect(GUIDE_PARTS.map((p) => isFresh(s, p))).toEqual([true, false, false, false, false]);
    playAnswering(s, 360);
    expect(s.guidance!.revealed).toEqual(['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'news', 'software']);
  });

  it('on day 360 the year report is written and the Software note waits with it', () => {
    const s = guided();
    playAnswering(s, 359);
    stepDay(s);
    expect(s.day).toBe(360);
    expect(s.yearReports.at(-1)!.year).toBe(1);
    expect(s.pauseReasons).toContain('yearEnd');
    expect(s.pauseReasons).toContain('news');
    expect(s.cards.at(-1)).toEqual({ kind: 'note', part: 'software' });
  });

  it('Software appears the first day an office shows the overhead tag', () => {
    const s = guided();
    playAnswering(s, 20);
    expect(overheadShows(s)).toBe(false);
    overheadTagShows(s);
    expect(overheadShows(s)).toBe(true);

    stepDay(s);
    expect(s.day).toBe(21);
    expect(isRevealed(s, 'software')).toBe(true);
    expect(s.cards).toEqual([note('software')]);
    expect(s.pauseReasons).toContain('news');
    expect(isRevealed(s, 'deptUpgrades')).toBe(false);

    let softwareNotes = 1;
    while (s.day < 361) {
      s.pauseReasons = s.pauseReasons.filter((r) => r !== 'yearEnd');
      while (s.cards.length > 0) dismissCard(s);
      stepDay(s);
      softwareNotes += s.cards.filter((c) => c.kind === 'note' && c.part === 'software').length;
    }
    expect(softwareNotes).toBe(1);
  });

  it('the overhead rule on day 60 queues both notes in table order', () => {
    const s = guided();
    playAnswering(s, 59);
    overheadTagShows(s);
    stepDay(s);
    expect(s.day).toBe(60);
    expect(s.cards.map((c) => (c.kind === 'note' ? c.part : c.kind))).toEqual(['deptUpgrades', 'software']);
    expect(s.pauseReasons.filter((r) => r === 'news')).toEqual(['news']);
  });

  it('a bankrupt month end reveals nothing', () => {
    const s = guided();
    playAnswering(s, 59);
    // A rent no company can pay makes the day-60 month end bankrupt it.
    s.offices[0].rent = 100_000_000;
    stepDay(s);
    expect(s.ended).toEqual({ reason: 'bankrupt', day: 60 });
    expect(s.guidance!.revealed).toEqual([]);
    expect(s.cards).toEqual([]);
    expect(s.pauseReasons).not.toContain('news');
  });

  it('guidance changes nothing but what can be bought', () => {
    const on = guided();
    const off = staffed(createGame(opts));
    playAnswering(on, 400);
    playAnswering(off, 400);
    expect(on.day).toBe(400);
    expect(on.rngState).toBe(off.rngState);
    expect(on.cash).toBe(off.cash);
    expect(on.tasks.map((t) => t.id)).toEqual(off.tasks.map((t) => t.id));
  });

  it('with guidance off nothing is due and every part shows', () => {
    const s = createGame({ ...opts });
    s.day = 400;
    revealDue(s);
    expect(s.guidance).toBeNull();
    expect(s.cards).toEqual([]);
    expect(GUIDE_PARTS.every((p) => isRevealed(s, p) && !isFresh(s, p))).toBe(true);
  });
});

describe('ending guidance', () => {
  it('switching guidance off reveals everything, drops queued notes and keeps launch cards', () => {
    const s = guided();
    revealPart(s, 'deptUpgrades', { note: true });
    s.cards.push(launch);
    expect(s.cards).toEqual([note('deptUpgrades'), launch]);
    endGuidance(s);
    expect(s.guidance).toBeNull();
    expect(GUIDE_PARTS.every((p) => isRevealed(s, p))).toBe(true);
    expect(s.cards).toEqual([launch]);
    expect(s.pauseReasons).toContain('news');

    const onlyNote = guided();
    revealPart(onlyNote, 'deptUpgrades', { note: true });
    onlyNote.pauseReasons.push('yearEnd');
    endGuidance(onlyNote);
    expect(onlyNote.cards).toEqual([]);
    expect(onlyNote.pauseReasons).toEqual(['yearEnd']);
  });

  it('revealPart without a note queues nothing; markSeen clears the dot; endTour ends the tour', () => {
    const s = createGame({ ...opts, tutorial: true });
    expect(s.guidance!.tourPending).toBe(true);
    endTour(s);
    expect(s.guidance).toEqual({ tourPending: false, revealed: [], fresh: [] });

    revealPart(s, 'software', { note: false });
    expect(s.guidance!.revealed).toEqual(['software']);
    expect(isFresh(s, 'software')).toBe(true);
    expect(s.cards).toEqual([]);
    expect(s.pauseReasons).toEqual([]);

    markSeen(s, 'software');
    expect(isFresh(s, 'software')).toBe(false);
    expect(isRevealed(s, 'software')).toBe(true);

    // Revealing it again changes nothing, the dot included.
    revealPart(s, 'software', { note: true });
    expect(s.guidance).toEqual({ tourPending: false, revealed: ['software'], fresh: [] });
    expect(s.cards).toEqual([]);
  });

  it('two notes hold one news pause; revealing with guidance off does nothing', () => {
    const s = guided();
    revealPart(s, 'deptUpgrades', { note: true });
    revealPart(s, 'officeUpgrades', { note: true });
    expect(s.cards).toEqual([note('deptUpgrades'), note('officeUpgrades')]);
    expect(s.pauseReasons).toEqual(['news']);

    const off = createGame(opts);
    revealPart(off, 'software', { note: true });
    markSeen(off, 'software');
    endTour(off);
    expect(off.guidance).toBeNull();
    expect(off.cards).toEqual([]);
  });
});

describe('the reading-a-candidate note (a tip: it hides nothing)', () => {
  const hire = (s: GameState) => startHiring(s, nextDayEffects(s), 'o1', 'ops');

  it("is its own part, pointing at a candidate's stats, and no part of the screen", () => {
    // Its part keeps the id `potential`, which saves hold.
    expect(TIP_NOTES).toEqual([{ part: 'potential', textKey: 'guide.note.candidate', target: 'candidateStats' }]);
    expect(GUIDE_PARTS).not.toContain('potential');
  });

  it("a guided run's first job ad queues the note first in line, with the news pause; the second queues nothing", () => {
    const s = guided();
    // A card waiting behind the board's popovers when the job ad is posted stays behind the note.
    s.cards.push(launch);
    expect(hire(s)).toEqual({ ok: true });
    expect(s.cards).toEqual([note('potential'), launch]);
    expect(s.pauseReasons).toEqual(['news']);
    // It shows nothing new and carries no dot: every hidden part stays hidden.
    expect(s.guidance).toEqual({ tourPending: false, revealed: ['potential'], fresh: [] });
    expect(GUIDE_PARTS.some((p) => isRevealed(s, p))).toBe(false);

    s.cards = [];
    s.pauseReasons = [];
    cancelHiring(s);
    expect(hire(s)).toEqual({ ok: true });
    expect(s.cards).toEqual([]);
    expect(s.pauseReasons).toEqual([]);
  });

  it('a job ad that fails, or a run with the tutorial off, queues nothing', () => {
    const poor = guided();
    poor.cash = 0;
    expect(hire(poor).ok).toBe(false);
    expect(poor.cards).toEqual([]);
    expect(poor.guidance!.revealed).toEqual([]);

    const off = staffed(createGame(opts));
    expect(hire(off)).toEqual({ ok: true });
    expect(off.cards).toEqual([]);
    expect(off.pauseReasons).toEqual([]);
  });

  it('a guided run from before staff depth, its parts all shown, gets the note at its next job ad', () => {
    const s = guided();
    for (const part of GUIDE_PARTS) revealPart(s, part, { note: false });
    for (const part of GUIDE_PARTS) markSeen(s, part);
    hire(s);
    expect(s.cards).toEqual([note('potential')]);
    expect(s.guidance!.revealed).toEqual([...GUIDE_PARTS, 'potential']);
    expect(s.guidance!.fresh).toEqual([]);
  });

  it('switching the tutorial off drops the queued note', () => {
    const s = guided();
    hire(s);
    endGuidance(s);
    expect(s.cards).toEqual([]);
    expect(s.pauseReasons).toEqual([]);
  });
});
