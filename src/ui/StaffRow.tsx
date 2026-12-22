import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from 'react';
import { useT, type I18n } from '../i18n/I18nProvider';
import { B } from '../rules/balance';
import { PRODUCTS, UPGRADES } from '../rules/catalog';
import {
  capacityOf,
  effectsOn,
  salaryOf,
  speedOf,
  winChanceAt,
  type ActiveEffect,
  type EffectContext,
  type EffectSource,
  type EffectTable,
  type Lever,
} from '../rules/effects';
import { letGoCost } from '../rules/letGo';
import { winChance } from '../rules/sales';
import type { DeptKey, Employee, GameState } from '../rules/types';
import { firstLetter, nameLangOf, oneDecimal, upgradeNameKey } from './format';
import { guideAttr } from './guide/GuideBubble';
import { PersonName } from './PersonName';
import { STAR, Stars } from './Stars';
import { Tooltip } from './Tooltip';
import { POPOVER_EDGE, POPOVER_GAP, popoverPlace, ROMAN } from './Upgrades';
import { useOpenPopover } from './openPopovers';
import { DEPT_HOTKEYS, useHoldHotkeys } from './useHotkeys';
import { useMediaQuery } from './useMediaQuery';

/** Chip widths in px, set on the row as CSS variables so the fit below matches what is drawn. */
const CHIP_W = 64;
const OWNER_CHIP_W = 76; // the owner's chip also has a star
const WORK_CHIP_W = 84; // Work here, the first slot wherever the owner doesn't work
const MORE_CHIP_W = 40;
const GAP = 6;
/** The line width assumed until the row has been measured (a laptop column's staff row). */
const DEFAULT_LINE_W = 272;
const LINES = 2;
/** A person's stats card's width, at most. */
const CARD_W = 280;
/** The whole department's list scrolls past this height. */
const LIST_H = 360;
/** The full list's "N more" bar, over the foot of the list; the list's padding there, which the bar covers too. */
const MORE_BAR_H = 32;
const LIST_PAD = 10;
/** The card or list is never cut shorter than this (a few lines of stats), unless the window itself is. */
const POP_MIN_H = 120;

function linesUsed(widths: number[], lineWidth: number, gap: number): number {
  let lines = 0;
  let x = 0;
  for (const w of widths) {
    if (lines === 0 || x + gap + w > lineWidth) {
      lines += 1;
      x = w;
    } else {
      x += gap + w;
    }
  }
  return lines;
}

/**
 * How many chips (from the start) fit in two wrapped lines. When they don't all fit, the count leaves
 * room for a `moreWidth` "+N" chip after them.
 */
export function fitChips(widths: number[], lineWidth: number, gap: number, moreWidth: number): number {
  if (linesUsed(widths, lineWidth, gap) <= LINES) return widths.length;
  for (let k = widths.length - 1; k > 0; k--) {
    if (linesUsed([...widths.slice(0, k), moreWidth], lineWidth, gap) <= LINES) return k;
  }
  return 0;
}

/** The row's inner width, kept up to date as the column resizes (never as tasks tick). */
function useLineWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(DEFAULT_LINE_W);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const inner = el.clientWidth - parseFloat(style.paddingLeft || '0') - parseFloat(style.paddingRight || '0');
      // No layout (tests, a hidden tab) keeps the default instead of hiding everyone.
      if (inner > 0) setWidth(inner);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

const ALL = 'all';

/** The day of the star a person's "↑" still marks, or null once `B.growth.markDays` have passed since it. */
function markDay(e: Employee, day: number): number | null {
  return e.starDay !== null && day - e.starDay < B.growth.markDays ? e.starDay : null;
}

/** A star earned, as the sparkle remembers it: the game (by its seed), the person and the day. */
const sparkleKey = (s: GameState, e: Employee) => `${s.seed}:${e.id}@${e.starDay}`;

/**
 * The stars a sparkle has played for, so it plays once: not again when the row is drawn anew the same day (another
 * office shown and back, a resize folding the person into "+N"). Kept for the page's life; a game holds a few hundred.
 */
const sparkled = new Set<string>();

/** For tests, which draw the same people on the same day again and again. */
export function forgetSparkles(): void {
  sparkled.clear();
}

/** Where each of the sparkle's small stars flies: its angle, how far, and a stagger. */
const SPARKS = Array.from({ length: 8 }, (_, i) => {
  const angle = 45 * i + 22.5;
  return {
    '--a': `${angle}deg`,
    '--r': `${Math.round(20 + 22 * Math.abs(Math.sin((angle * Math.PI) / 180)))}px`,
    '--d': `${(i % 2) * 70}ms`,
  } as CSSProperties;
});

/**
 * The sparkle over a chip for stars earned today: small gold stars fly out and a gold ring flashes, once. It plays
 * when it first appears for a star it hasn't played for yet, then stays as it ended (unseen) while it is drawn again.
 * Give it a `key` from `stars` so a new star mounts a new one.
 */
function Sparkle({ stars }: { stars: string[] }) {
  const [play] = useState(() => stars.some((k) => !sparkled.has(k)));
  const all = stars.join(' ');
  useEffect(() => {
    for (const k of all.split(' ')) sparkled.add(k);
  }, [all]);
  if (!play) return null;
  return (
    <span className="sparkle" aria-hidden="true">
      {SPARKS.map((style, i) => (
        <i key={i} style={style}>
          <svg viewBox="0 0 24 24" focusable="false">
            <path d={STAR} />
          </svg>
        </i>
      ))}
    </span>
  );
}

export interface StaffRowProps {
  staff: Employee[];
  state: GameState;
  /** The effects acting on the next played day: chips and cards show what they make of each person. */
  fx: EffectTable;
  /** The department's name, for the full list's title. */
  title: string;
  dept: DeptKey;
  /** Moves the owner here; offered as the row's first slot wherever the owner doesn't work. */
  onWorkHere: (dept: DeptKey) => void;
  /** Lets that employee go; offered, after a confirm step, on every card but the owner's. */
  onLetGo: (employeeId: string) => void;
}

/**
 * Up to two lines of staff chips (as many as fit) and a "+N" chip for the rest; it never scrolls. The first slot is
 * the owner's own chip where the owner works, and Work here everywhere else. A chip opens that person's stats; "+N"
 * opens the whole department's list, whose foot says how many people are still below.
 */
export function StaffRow({ staff: people, state, fx, title, dept, onWorkHere, onLetGo }: StaffRowProps) {
  const { t, tn } = useT();
  const [openId, setOpenId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLUListElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const popId = useId();
  const lineWidth = useLineWidth(rowRef);
  // The owner leads the row; everyone else keeps their order.
  const staff = [...people.filter((e) => e.isOwner), ...people.filter((e) => !e.isOwner)];
  const ownerId = staff[0]?.isOwner ? staff[0].id : null;
  const listOpen = openId === ALL;
  const open = staff.find((e) => e.id === openId) ?? null;
  // The list is a dialog of its own: the game's keys, cards and the year report wait until it closes.
  useHoldHotkeys(listOpen);
  useOpenPopover(listOpen, () => {
    setOpenId(null);
    moreRef.current?.focus();
  });

  // Work here takes the first slot where the owner isn't, so it counts toward the two lines too.
  const fit = fitChips(
    [...(ownerId ? [] : [WORK_CHIP_W]), ...staff.map((e) => (e.isOwner ? OWNER_CHIP_W : CHIP_W))],
    lineWidth,
    GAP,
    MORE_CHIP_W,
  );
  const shownCount = Math.max(0, fit - (ownerId ? 0 : 1));
  const shown = staff.slice(0, shownCount);
  const hidden = staff.length - shownCount;
  // Folded people who earned a star today: "+N" sparkles once for all of them.
  const foldedStars = staff
    .slice(shownCount)
    .filter((e) => e.starDay === state.day)
    .map((e) => sparkleKey(state, e));

  // Work here disappears once pressed and the owner's chip takes its place, so focus follows to that chip.
  const moved = useRef(false);
  useEffect(() => {
    if (ownerId && moved.current) wrapRef.current?.querySelector<HTMLElement>(`[data-chip="${ownerId}"]`)?.focus();
    moved.current = false;
  }, [ownerId]);

  // A click anywhere else closes the card or the list.
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpenId(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [openId]);

  useEffect(() => {
    if (listOpen) listRef.current?.focus({ preventScroll: true });
  }, [listOpen]);

  // The list and a person's card float over the page next to the row, below it or above it as the department
  // Upgrades popover does (`popoverPlace`): measured, so the whole of it stays in the window, scrolling inside itself
  // where there isn't room. They follow the row when the window resizes or the page scrolls. When only their content
  // grows (the Let go question), or the page scrolls while the question is open, they keep their side while the whole
  // of them fits there, so they don't jump across the row; when it no longer does they move to the other side if it
  // fits there, and otherwise keep their side and scroll while it has POP_MIN_H of room, else take the roomier one.
  // A resize always chooses again. Either is kept at least POP_MIN_H tall: with less room than that on its side, it
  // slides over the row rather than off the window.
  const [place, setPlace] = useState<{ style: CSSProperties; capped: boolean }>({ style: {}, capped: false });
  const isOpen = openId !== null;
  useLayoutEffect(() => {
    const pop = listOpen ? listRef.current : cardRef.current;
    const rowEl = rowRef.current;
    if (!isOpen || !pop || !rowEl) return;
    let up: boolean | undefined;
    const measure = (keepSide: boolean) => {
      const row = rowEl.getBoundingClientRect();
      // Fixed to the window, the card isn't cut by the panels it sits in (the phone's board clips at its own edges),
      // so its room is the whole window.
      const room = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: window.innerHeight };
      // Its width first, so its height (and its question's, unseen) is measured as it will be drawn: it may still have
      // the width of the list or card that was open before.
      const width = listOpen ? row.width : Math.min(CARD_W, row.width);
      pop.style.width = `${width}px`;
      const box = pop.getBoundingClientRect();
      const full = pop.scrollHeight + box.height - pop.clientHeight;
      const height = listOpen ? Math.min(LIST_H, full) : full;
      // A row the screen cuts off (a short laptop window) still gets its card inside the window.
      const anchor = {
        top: Math.min(row.top, room.bottom - POPOVER_EDGE + POPOVER_GAP),
        bottom: Math.max(row.bottom, room.top + POPOVER_EDGE - POPOVER_GAP),
        right: row.right,
      };
      const floor = Math.min(POP_MIN_H, height, room.bottom - room.top - 2 * POPOVER_EDGE);
      const below = room.bottom - POPOVER_EDGE - (anchor.bottom + POPOVER_GAP);
      const above = anchor.top - POPOVER_GAP - POPOVER_EDGE - room.top;
      // The side it keeps, if any: the one it's on while the whole of it fits there, or while neither side fits it
      // whole and its own still has the floor's room.
      let keepUp: boolean | undefined;
      if (keepSide && up !== undefined) {
        const [own, other] = up ? [above, below] : [below, above];
        if (height <= own || (height > other && own >= floor)) keepUp = up;
      } else if (!listOpen && !pop.querySelector('.let-go-ask')) {
        // A person's card takes a side with room for its Let go question too, so the card stays put when the question
        // opens: below if it fits there, else above. Where it fits on neither side the card is placed as it is.
        const shadow = pop.querySelector<HTMLElement>('.let-go-shadow');
        const button = pop.querySelector<HTMLElement>('.let-go');
        const asking = height + (shadow && button ? Math.max(0, shadow.offsetHeight - button.offsetHeight) : 0);
        if (asking > height && asking <= Math.max(below, above)) keepUp = asking > below;
      }
      const next = popoverPlace(anchor, { width: row.width, height }, room, keepUp);
      up = next.up;
      const capTo = next.maxHeight === undefined ? undefined : Math.max(floor, next.maxHeight);
      const maxHeight = listOpen ? Math.min(LIST_H, capTo ?? LIST_H) : capTo;
      // Its edge next to the row, moved over the row only as far as a floored card or list needs to stay inside the
      // room (`room.top + EDGE` to `room.bottom − EDGE`). Above the row that edge is a CSS `bottom`, measured from the
      // window's foot.
      const shown = Math.min(height, maxHeight ?? height);
      const style: CSSProperties = {
        position: 'fixed',
        left: row.left,
        width,
        maxHeight,
        ...(next.up
          ? {
              top: 'auto',
              bottom: Math.min(
                window.innerHeight - anchor.top + POPOVER_GAP,
                window.innerHeight - (room.top + POPOVER_EDGE) - shown,
              ),
            }
          : { top: Math.min(anchor.bottom + POPOVER_GAP, room.bottom - POPOVER_EDGE - shown), bottom: 'auto' }),
      };
      const capped = maxHeight !== undefined && full > maxHeight;
      setPlace((prev) =>
        JSON.stringify(prev.style) === JSON.stringify(style) && prev.capped === capped ? prev : { style, capped },
      );
    };
    measure(false);
    const onMove = () => measure(false);
    // Scrolling inside the list or card itself moves nothing; a page scroll tries to keep the side while the question
    // is open.
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && pop.contains(e.target))) measure(pop.querySelector('.let-go-ask') !== null);
    };
    window.addEventListener('resize', onMove);
    document.addEventListener('scroll', onScroll, true);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => measure(true));
    ro?.observe(pop);
    ro?.observe(rowEl);
    return () => {
      window.removeEventListener('resize', onMove);
      document.removeEventListener('scroll', onScroll, true);
      ro?.disconnect();
    };
  }, [isOpen, listOpen, openId]);
  // A card or list that scrolls brings the open question and its buttons into view: when the question opens (a list
  // already at its full height stays as it is), and again when its growing card is capped. A question taller than
  // the room shows its foot, where both buttons are.
  const showAsk = useCallback(() => {
    const pop = listOpen ? listRef.current : cardRef.current;
    const ask = pop?.querySelector<HTMLElement>('.let-go-ask');
    if (!pop || !ask || pop.scrollHeight <= pop.clientHeight) return;
    // The list's "N more" bar covers its foot.
    const seen = pop.clientHeight - (listOpen ? MORE_BAR_H : 0);
    const box = ask.getBoundingClientRect();
    const top = box.top - pop.getBoundingClientRect().top - pop.clientTop + pop.scrollTop;
    const bottom = top + box.height;
    if (bottom > pop.scrollTop + seen) pop.scrollTop = bottom - seen;
    if (top < pop.scrollTop && box.height <= seen) pop.scrollTop = top;
  }, [listOpen]);
  useLayoutEffect(() => {
    if (place.capped) showAsk();
  }, [place, showAsk]);

  // The card or list closes with them; where focus goes next is the board's call.
  const letGo = (employeeId: string) => {
    setOpenId(null);
    onLetGo(employeeId);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !openId) return;
    e.stopPropagation();
    const back = listOpen ? moreRef.current : wrapRef.current?.querySelector<HTMLElement>(`[data-chip="${openId}"]`);
    setOpenId(null);
    back?.focus();
  };

  const vars = {
    '--chip-w': `${CHIP_W}px`,
    '--chip-owner-w': `${OWNER_CHIP_W}px`,
    '--chip-work-w': `${WORK_CHIP_W}px`,
    '--chip-more-w': `${MORE_CHIP_W}px`,
    '--chip-gap': `${GAP}px`,
  } as CSSProperties;
  const listVars = { ...place.style, '--more-bar-h': `${MORE_BAR_H}px`, '--list-pad': `${LIST_PAD}px` } as CSSProperties;

  return (
    <div className="staff-wrap" ref={wrapRef} onKeyDown={onKeyDown}>
      <ul className="staff" aria-label={t('staff.row')} ref={rowRef} style={vars} data-own-clicks>
        {!ownerId && (
          <li>
            <Tooltip text={t('dept.workHere')} keys={[DEPT_HOTKEYS[dept]]} hint={t('dept.workHereHint')}>
              <button
                type="button"
                className="btn btn-soft btn-small chip-work"
                aria-keyshortcuts={DEPT_HOTKEYS[dept]}
                {...guideAttr('workHere')}
                onClick={() => {
                  moved.current = true;
                  onWorkHere(dept);
                }}
              >
                {t('dept.workHere')}
              </button>
            </Tooltip>
          </li>
        )}
        {shown.map((e) => {
          const name = e.isOwner ? t('staff.owner') : e.name;
          const busy = state.tasks.filter((x) => x.assigneeId === e.id).length;
          // What they can hold now, after software and upgrades: cut below what they hold, they're full.
          const capacity = capacityOf(fx, e);
          const isOpen = e.id === open?.id;
          const classes = ['chip', e.isOwner && 'is-owner', busy >= capacity && 'is-full'].filter(Boolean).join(' ');
          const marked = markDay(e, state.day);
          const markId = `${popId}-mark-${e.id}`;
          return (
            <li key={e.id}>
              <button
                type="button"
                className={classes}
                data-chip={e.id}
                {...(e.isOwner ? guideAttr('ownerChip') : {})}
                title={name}
                aria-label={tn('staff.chip', capacity, { name, open: busy, capacity })}
                aria-describedby={marked === null ? undefined : markId}
                aria-expanded={isOpen}
                aria-controls={isOpen ? popId : undefined}
                onClick={() => setOpenId(isOpen ? null : e.id)}
              >
                <span className="avatar" aria-hidden="true" lang={e.isOwner ? undefined : nameLangOf(state, e.officeId, e.name)}>
                  {firstLetter(name)}
                </span>
                {e.isOwner && (
                  <span className="star" aria-hidden="true">
                    ★
                  </span>
                )}
                <span className="chip-load num">{t('staff.load', { open: busy, capacity })}</span>
                {marked !== null && (
                  <>
                    {/* On the chip's corner, out of its width, so the chips fit as before. */}
                    <span className="star-mark" title={t('staff.starMark', { day: marked })} aria-hidden="true">
                      ↑
                    </span>
                    <span id={markId} hidden>
                      {t('staff.starMark', { day: marked })}
                    </span>
                  </>
                )}
                {e.starDay === state.day && <Sparkle key={sparkleKey(state, e)} stars={[sparkleKey(state, e)]} />}
              </button>
            </li>
          );
        })}
        {hidden > 0 && (
          <li>
            <button
              ref={moreRef}
              type="button"
              className="chip chip-more num"
              aria-label={tn('staff.showAll', staff.length)}
              title={tn('staff.showAll', staff.length)}
              aria-haspopup="dialog"
              aria-expanded={listOpen}
              aria-controls={listOpen ? popId : undefined}
              onClick={() => setOpenId(listOpen ? null : ALL)}
            >
              {t('staff.more', { n: hidden })}
              {foldedStars.length > 0 && <Sparkle key={foldedStars.join(' ')} stars={foldedStars} />}
            </button>
          </li>
        )}
      </ul>
      {staff.length === 0 && <p className="dept-empty">{t('dept.empty')}</p>}
      {open && (
        <StaffCard id={popId} ref={cardRef} employee={open} fx={fx} nameLang={nameLangOf(state, open.officeId, open.name)}
          style={place.style} capped={place.capped}>
          <LetGo key={open.id} employee={open} state={state} fx={fx} onLetGo={letGo} onAsk={showAsk} shadow />
        </StaffCard>
      )}
      {listOpen && (
        <div
          ref={listRef}
          id={popId}
          className={place.capped ? 'staff-pop staff-list scroll is-capped' : 'staff-pop staff-list scroll'}
          role="dialog"
          aria-label={t('staff.listTitle', { dept: title })}
          tabIndex={-1}
          style={listVars}
        >
          <ul>
            {staff.map((e) => (
              <li key={e.id}>
                <StaffStats employee={e} fx={fx} nameLang={nameLangOf(state, e.officeId, e.name)}
                  markDay={markDay(e, state.day)} />
                <LetGo employee={e} state={state} fx={fx} onLetGo={letGo} onAsk={showAsk} />
              </li>
            ))}
          </ul>
          <MoreBelow listRef={listRef} />
        </div>
      )}
    </div>
  );
}

/**
 * "↓ N more" over the foot of the full list while people are still below it, so it's plain that the list scrolls (a
 * Mac hides the scrollbar): N counts everyone whose name isn't in view yet. A click brings the next person to the
 * top. It's gone once the last name shows. For the eye and the pointer only: the list itself has everyone in it, and
 * the keyboard scrolls it.
 */
function MoreBelow({ listRef }: { listRef: RefObject<HTMLDivElement | null> }) {
  const { tn } = useT();
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [below, setBelow] = useState(0);
  const people = () => [...(listRef.current?.querySelectorAll<HTMLElement>(':scope > ul > li') ?? [])];
  // Not a layout effect: those run before the list around this has its ref.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const count = () => {
      // By the name, the top of a person's card: a whole card can be taller than the room above the bar.
      const foot = list.getBoundingClientRect().bottom - MORE_BAR_H;
      setBelow(people().filter((li) => li.querySelector('h3')!.getBoundingClientRect().bottom > foot).length);
    };
    count();
    list.addEventListener('scroll', count);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(count);
    ro?.observe(list);
    const rows = list.querySelector(':scope > ul');
    if (rows) ro?.observe(rows);
    return () => {
      list.removeEventListener('scroll', count);
      ro?.disconnect();
    };
  }, [listRef]);
  if (below === 0) return null;
  const next = () => {
    const list = listRef.current;
    if (!list) return;
    const top = list.getBoundingClientRect().top + list.clientTop + LIST_PAD;
    const li = people().find((x) => x.getBoundingClientRect().top > top + 1);
    if (li) list.scrollBy({ top: li.getBoundingClientRect().top - top, behavior: reducedMotion ? 'instant' : 'smooth' });
  };
  return (
    <button
      type="button"
      className="staff-below"
      tabIndex={-1}
      aria-hidden="true"
      // Never takes the focus: it goes away at the end of the list, and Esc would no longer reach the list.
      onMouseDown={(e) => e.preventDefault()}
      onClick={next}
    >
      {tn('staff.below', below)}
    </button>
  );
}

function StaffCard({ id, ref, employee, fx, nameLang, style, capped, children }: { id: string; ref: Ref<HTMLDivElement>;
  employee: Employee; fx: EffectTable; nameLang: string | undefined; style: CSSProperties; capped: boolean;
  children: ReactNode }) {
  return (
    <div id={id} ref={ref} className={capped ? 'staff-pop scroll is-capped' : 'staff-pop'} style={style} data-own-clicks>
      <StaffStats employee={employee} fx={fx} nameLang={nameLang} />
      {children}
    </div>
  );
}

/**
 * The foot of a person's card: "Let go · $X", then in its place the confirm step with the cost, the open tasks going
 * back (left out at 0) and the monthly saving. Cancel or Esc goes back to the button. Never on the owner's card.
 */
function LetGo({ employee: e, state, fx, onLetGo, onAsk, shadow = false }: { employee: Employee; state: GameState;
  fx: EffectTable;
  onLetGo: (employeeId: string) => void;
  /** The question has opened: the card or list around it brings it into view. */
  onAsk: () => void;
  /**
   * Also lays the question out unseen, in no height, so the card can measure how tall it will grow and take a side
   * with room for it before it opens.
   */
  shadow?: boolean }) {
  const { t, tn, money } = useT();
  const [asking, setAsking] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const askId = useId();
  // Focus moves with the step: to Cancel when it asks, back to the button after Cancel or Esc.
  const backedOut = useRef(false);
  const back = () => {
    backedOut.current = true;
    setAsking(false);
  };
  useEffect(() => {
    if (asking) {
      cancelRef.current?.focus();
      onAsk();
    } else if (backedOut.current) buttonRef.current?.focus();
    backedOut.current = false;
  }, [asking, onAsk]);
  if (e.isOwner) return null;
  const cost = money(letGoCost(fx, e));
  const tasks = state.tasks.filter((x) => x.assigneeId === e.id).length;
  const question = (
    <>
      <p id={shadow && !asking ? undefined : askId} className="confirm-text">
        {t('staff.letGoAsk', { name: e.name, cost })}
      </p>
      <ul className="confirm-list">
        {tasks > 0 && <li>{tn('staff.letGoTasks', tasks)}</li>}
        <li>{t('staff.letGoSave', { cost: money(salaryOf(fx, e)) })}</li>
      </ul>
    </>
  );
  if (!asking) {
    return (
      <>
        <button ref={buttonRef} type="button" className="btn btn-soft btn-small let-go" onClick={() => setAsking(true)}>
          {t('staff.letGoBtn', { cost })}
        </button>
        {shadow && (
          <div className="let-go-shade" aria-hidden="true" inert>
            <div className="let-go-shadow">
              {question}
              <div className="confirm-actions">
                <button type="button" className="btn btn-soft btn-small" tabIndex={-1}>
                  {t('staff.letGoNo')}
                </button>
                <button type="button" className="btn btn-small" tabIndex={-1}>
                  {t('staff.letGoYes')}
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }
  return (
    <div
      className="let-go-ask"
      role="group"
      aria-labelledby={askId}
      onKeyDown={(ev) => {
        if (ev.key !== 'Escape') return;
        // Backs out of the question only; the card or list stays open.
        ev.stopPropagation();
        back();
      }}
    >
      {question}
      <div className="confirm-actions">
        <button ref={cancelRef} type="button" className="btn btn-soft btn-small" onClick={back}>
          {t('staff.letGoNo')}
        </button>
        <button type="button" className="btn btn-small" onClick={() => onLetGo(e.id)}>
          {t('staff.letGoYes')}
        </button>
      </div>
    </div>
  );
}

/** Where an effect comes from, in plain words: a product, an upgrade (with its level on a track) or a state. */
export function sourceName(t: I18n['t'], source: EffectSource): string {
  switch (source.kind) {
    case 'software':
      return PRODUCTS[source.productId].name;
    case 'combo':
      return t('fx.combo');
    case 'cutover':
      return t('fx.cutover');
    case 'overhead':
    case 'ramp':
      return t('fx.overhead');
    case 'outage':
      return t('fx.outage', { product: PRODUCTS.legacyFms.name });
    case 'upgrade': {
      const name = t(upgradeNameKey(source.upgradeId));
      return UPGRADES[source.upgradeId].shape === 'track' ? `${name} ${ROMAN[source.level - 1]}` : name;
    }
    case 'event':
      return t(`ev.${source.event}.name`);
  }
}

/** A multiplier as a signed percentage: 1.1 is "+10%", 0.8 is "−20%". */
export function signedPct(mul: number): string {
  const pct = Math.round((mul - 1) * 100);
  return pct < 0 ? `−${-pct}%` : `+${pct}%`;
}

/** One line per effect on a lever, in plain words: "+1 Kludgeport 2003", "−20% cut-over", "+5 points GoFreight RMS". */
function sourceLines({ t, lang }: I18n, effects: readonly ActiveEffect[], lever: Lever): string[] {
  const signed = (n: string, negative: boolean) => (negative ? `−${n}` : `+${n}`);
  return effects.map((e) => {
    const source = sourceName(t, e.source);
    if (e.op === 'mul') return t('staff.source', { amount: signedPct(e.amount), source });
    if (lever === 'winChance') {
      return t('staff.sourcePoints', { amount: signed(String(Math.abs(Math.round(e.amount * 100))), e.amount < 0), source });
    }
    return t('staff.source', { amount: signed(oneDecimal(lang, Math.abs(e.amount)), e.amount < 0), source });
  });
}

/** Under a stat: where it starts from, then each source that changes it; nothing when none does. */
function Sources({ first, lines }: { first: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <dd className="src-list">
      <ul>
        <li>{first}</li>
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </dd>
  );
}

/**
 * How a quote's win chance comes about, always shown: the person's win rate and the rough rates' factor, each source that adds points,
 * and the floor or cap when the clamp holds it there. Quotes are answered at the office's Sales desk, so that's where
 * the effects are read.
 */
function WinChanceSources({ employee: e, fx }: { employee: Employee; fx: EffectTable }) {
  const i18n = useT();
  const { t, lang } = i18n;
  const pct = (v: number) => Math.round(v * 100);
  const base = e.winRate * B.roughRateFactor;
  const raw = winChanceAt(fx, e.officeId, base);
  const chance = winChance(e, fx, e.officeId);
  const lines = sourceLines(i18n, effectsOn(fx, 'winChance', { officeId: e.officeId, dept: 'sales' }), 'winChance');
  if (chance > raw) lines.push(t('staff.winFloor', { pct: pct(chance) }));
  if (chance < raw) lines.push(t('staff.winCap', { pct: pct(chance) }));
  return (
    <dd className="src-list">
      <ul>
        <li>{t('staff.winBase', { pct: pct(e.winRate), factor: oneDecimal(lang, B.roughRateFactor) })}</li>
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </dd>
  );
}

/**
 * The "↑" after a name in the department's list, for a star earned in the last `B.growth.markDays`; hovering it (a tap
 * on a phone) says the day.
 */
function StarMark({ day }: { day: number }) {
  const { t } = useT();
  const words = t('staff.starMark', { day });
  return (
    <Tooltip text={words} tap className="star-mark-tip">
      <span className="star-mark is-inline" role="img" aria-label={words}>
        ↑
      </span>
    </Tooltip>
  );
}

/**
 * Under a person's name: as many stars as they can earn, those earned solid. Its words say only how many are earned,
 * never how far the next one is. The owner, who never grows, has none. It takes only the numbers it draws, so a long
 * list's rows skip it on the days nobody's stars change.
 */
const StaffStars = memo(function StaffStars({ isOwner, potential, stars }: { isOwner: boolean; potential: number;
  stars: number }) {
  const { t } = useT();
  if (isOwner || potential === 0) return null;
  const words =
    stars === 0
      ? t('staff.starsNone', { max: potential })
      : stars >= potential
        ? t('staff.starsFull')
        : t('staff.starsEarned', { n: stars, max: potential });
  return (
    <div className="staff-stars">
      {/* Its words are the stars' own name, so the tooltip needs to be in the page only while it shows. */}
      <Tooltip text={words} tap lazy>
        <Stars slots="potential" earned={stars} potential={potential} label={words} />
      </Tooltip>
    </div>
  );
});

/**
 * One person's name, stars and stats as they work now, each stat with its sources, for the chip's card and the
 * department's list. What their stars gave is inside their own figures, with no line of its own. `nameLang` is the
 * language their name is written in (`nameLangOf`); `markDay`, the list's "↑" after the name.
 */
function StaffStats({ employee: e, fx, nameLang, markDay: marked = null }: { employee: Employee; fx: EffectTable;
  nameLang: string | undefined; markDay?: number | null }) {
  const i18n = useT();
  const { t, tn, money, lang } = i18n;
  const name = e.isOwner ? t('staff.owner') : e.name;
  const ctx: EffectContext = { officeId: e.officeId, dept: e.dept, isOwner: e.isOwner };
  const capacity = capacityOf(fx, e);
  // Win rate only matters for whoever answers quotes: Sales staff, and the owner wherever they sit.
  const showWin = e.isOwner || e.dept === 'sales';
  const pct = (v: number) => t('hire.winRateValue', { pct: Math.round(v * 100) });
  return (
    <>
      <h3>
        {e.isOwner ? name : <PersonName name={name} lang={nameLang} />}
        {marked !== null && <StarMark day={marked} />}
      </h3>
      <StaffStars isOwner={e.isOwner} potential={e.potential} stars={e.stars} />
      <dl className="staff-stats">
        <dt>{t('hire.speed')}</dt>
        <dd>{t('hire.speedValue', { v: oneDecimal(lang, speedOf(fx, e)) })}</dd>
        <Sources
          first={t('staff.base', { v: oneDecimal(lang, e.speed) })}
          lines={sourceLines(i18n, effectsOn(fx, 'speed', ctx), 'speed')}
        />
        <dt>{t('hire.capacity')}</dt>
        <dd>{tn('hire.capacityValue', capacity)}</dd>
        <Sources
          first={t('staff.base', { v: String(e.capacity) })}
          lines={sourceLines(i18n, effectsOn(fx, 'capacity', ctx), 'capacity')}
        />
        {showWin && (
          <>
            {/* Their own skill, as hired; then the chance a quote of theirs is won, by the game's own rule. */}
            <dt>{t('hire.winRate')}</dt>
            <dd>{pct(e.winRate)}</dd>
            <dt>{t('staff.winChance')}</dt>
            <dd>{pct(winChance(e, fx, e.officeId))}</dd>
            <WinChanceSources employee={e} fx={fx} />
          </>
        )}
        <dt>{t('staff.salary')}</dt>
        <dd>{e.isOwner ? t('staff.noSalary') : t('money.perMonth', { amount: money(salaryOf(fx, e)) })}</dd>
        {/* What they were hired at, once raises have moved their pay from it. */}
        {!e.isOwner && e.salary !== e.hiredSalary && (
          <dd className="src-list">
            <ul>
              <li>{t('staff.hiredAt', { amount: t('money.perMonth', { amount: money(e.hiredSalary) }) })}</li>
            </ul>
          </dd>
        )}
      </dl>
    </>
  );
}
