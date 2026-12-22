import type { MsgKey } from '../i18n/en';
import { B } from './balance';
import { UPGRADES, type Upgrade, type UpgradeId } from './catalog';
import { overheadAdd } from './overhead';
import type { GameState } from './types';

/**
 * First-time guidance (§16): the parts of the screen that start hidden for a new player and appear on fixed days,
 * each with a note and a "new" dot. `deptUpgrades` covers every department header's items and the hiring dialog's
 * offers. With `guidance` null (the tutorial off, or a save from before guidance) every part shows, with no notes.
 * Nothing here draws a random number.
 */
export const GUIDE_PARTS = ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'software', 'news'] as const;
export type GuidePart = (typeof GUIDE_PARTS)[number];

/**
 * Tips: notes about something the player meets for the first time, not about a part of the screen. A tip hides
 * nothing and carries no "new" dot; it is listed in `revealed` once shown, so it shows once a run. The rule that
 * meets the moment queues it (`showTip`): the reading-a-candidate note, by the first job ad. (Its id is
 * `potential`, from when it was about the stars alone; saves hold it.)
 */
export const TIP_PARTS = ['potential'] as const;
export type TipPart = (typeof TIP_PARTS)[number];

/** What a note card is about: a part of the screen that has just appeared, or a tip. */
export type NotePart = GuidePart | TipPart;

/** What a bubble can point at: plain ids the UI puts in `data-guide` attributes. */
export type GuideTargetId =
  | 'map'
  | 'agentPin'
  | 'departments'
  | 'ownerChip'
  | 'workHere'
  | 'hire'
  | 'shortcuts'
  | 'speed'
  | 'deptUpgrades'
  | 'officeUpgrades'
  | 'companyUpgrades'
  | 'software'
  | 'news'
  // The first open candidate's stats in the hiring dialog, every row.
  | 'candidateStats'
  // The phone's Operations and Accounting department sub-tabs (tour step 3 on the phone).
  | 'deptTabOps'
  | 'deptTabAccounting';

/** When a part appears: from a day on, or the first day a moment holds. */
export type NoteWhen = { day: number } | { moment: (s: GameState) => boolean };

/** A part that starts hidden, its note and the button the note points at. Any `when` holding is enough. */
export interface GuideNote { part: GuidePart; textKey: MsgKey; target: GuideTargetId; when: readonly NoteWhen[] }

/**
 * Whether an office's department headers show the spreadsheet overhead tag now. The board draws its tags from the
 * next day's effects, so this reads the overhead of `s.day + 1`.
 */
export function overheadShows(s: GameState): boolean {
  return s.offices.some((o) => overheadAdd(s, o.id, s.day + 1) >= B.overhead.noticeable);
}

const DAY = B.guidance.revealDay;

/**
 * The notes, one per part in `GUIDE_PARTS` order. Software also appears the first day the overhead tag shows, so the
 * log never names an FMS the player can't buy. A later milestone adds a part id and a row here: the news (M6).
 */
export const GUIDE_NOTES: readonly GuideNote[] = [
  {
    part: 'deptUpgrades', textKey: 'guide.note.deptUpgrades', target: 'deptUpgrades',
    when: [{ day: DAY.deptUpgrades }],
  },
  {
    part: 'officeUpgrades', textKey: 'guide.note.officeUpgrades', target: 'officeUpgrades',
    when: [{ day: DAY.officeUpgrades }],
  },
  {
    part: 'companyUpgrades', textKey: 'guide.note.companyUpgrades', target: 'companyUpgrades',
    when: [{ day: DAY.companyUpgrades }],
  },
  {
    part: 'software', textKey: 'guide.note.software', target: 'software',
    when: [{ day: DAY.software }, { moment: overheadShows }],
  },
  {
    part: 'news', textKey: 'guide.note.news', target: 'news',
    when: [{ day: DAY.news }],
  },
];

/** A tip's note: its text and the place it points at. */
export interface TipNote { part: TipPart; textKey: MsgKey; target: GuideTargetId }

/** The tips' notes, one per part in `TIP_PARTS` order. */
export const TIP_NOTES: readonly TipNote[] = [
  { part: 'potential', textKey: 'guide.note.candidate', target: 'candidateStats' },
];

/** The note for a note card's part, a part of the screen's or a tip's. */
export function noteOf(part: NotePart): { textKey: MsgKey; target: GuideTargetId } | undefined {
  return GUIDE_NOTES.find((n) => n.part === part) ?? TIP_NOTES.find((n) => n.part === part);
}

/** Whether `part` shows: always with guidance off. */
export function isRevealed(s: GameState, part: GuidePart): boolean {
  return s.guidance === null || s.guidance.revealed.includes(part);
}

/** Whether `part` carries the "new" dot: it has appeared and hasn't been opened yet. Never with guidance off. */
export function isFresh(s: GameState, part: GuidePart): boolean {
  return s.guidance !== null && s.guidance.fresh.includes(part);
}

/**
 * Shows `part` with the "new" dot. With `note`, its note joins the cards and holds the news pause, as a launch card
 * does. Does nothing with guidance off or once the part shows.
 */
export function revealPart(s: GameState, part: GuidePart, opts: { note: boolean }): void {
  const g = s.guidance;
  if (!g || g.revealed.includes(part)) return;
  g.revealed.push(part);
  g.fresh.push(part);
  if (!opts.note) return;
  s.cards.push({ kind: 'note', part });
  holdNews(s);
}

const holdNews = (s: GameState) => {
  if (!s.pauseReasons.includes('news')) s.pauseReasons.push('news');
};

/**
 * Queues a tip's note once a run, with the news pause, first in line: it is about what has just opened (the hiring
 * dialog), and any card queued before it waits for that anyway. Does nothing with guidance off or once shown.
 */
export function showTip(s: GameState, part: TipPart): void {
  const g = s.guidance;
  if (!g || g.revealed.includes(part)) return;
  g.revealed.push(part);
  s.cards.unshift({ kind: 'note', part });
  holdNews(s);
}

const holds = (s: GameState, when: NoteWhen) => ('day' in when ? s.day >= when.day : when.moment(s));

/** Shows, each with its note, every hidden part whose time has come. Nothing once the run has ended. */
export function revealDue(s: GameState): void {
  if (s.ended || !s.guidance) return;
  for (const n of GUIDE_NOTES) {
    if (!isRevealed(s, n.part) && n.when.some((w) => holds(s, w))) revealPart(s, n.part, { note: true });
  }
}

/** The player opened `part`: its "new" dot goes. */
export function markSeen(s: GameState, part: GuidePart): void {
  if (s.guidance) s.guidance.fresh = s.guidance.fresh.filter((p) => p !== part);
}

/** The tour is over, finished or skipped. */
export function endTour(s: GameState): void {
  if (s.guidance) s.guidance.tourPending = false;
}

/**
 * The player switched the tutorial off: every part shows at once, without notes or dots. Queued notes go; other
 * cards stay, and the news pause with them.
 */
export function endGuidance(s: GameState): void {
  s.guidance = null;
  s.cards = s.cards.filter((c) => c.kind !== 'note');
  if (s.cards.length === 0) s.pauseReasons = s.pauseReasons.filter((r) => r !== 'news');
}

/** Where each upgrade is bought, as a part: department headers and the hiring dialog share the department upgrades. */
const PART_OF_PLACE: Record<Upgrade['where'], GuidePart> = {
  dept: 'deptUpgrades',
  hiring: 'deptUpgrades',
  office: 'officeUpgrades',
  company: 'companyUpgrades',
};

/** The part an upgrade is bought from. */
export function partOfUpgrade(id: UpgradeId): GuidePart {
  return PART_OF_PLACE[UPGRADES[id].where];
}
