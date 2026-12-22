import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { t } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import { nextDayEffects } from '../rules/effects';
import { createGame } from '../rules/newGame';
import type { Employee, GameState } from '../rules/types';
import { fitChips, forgetSparkles, StaffRow } from './StaffRow';
import css from './styles.css?raw';
import { noGrowth } from '../rules/testStaff';

describe('fitChips', () => {
  // A 100 px line with a 10 px gap holds two 40 px chips, so two lines hold four.
  it('shows everything that fits in two lines', () => {
    expect(fitChips([40, 40, 40, 40], 100, 10, 30)).toBe(4);
    expect(fitChips([], 100, 10, 30)).toBe(0);
  });

  it('leaves room for the "+N" chip on the second line when the rest overflows', () => {
    // Line 1: 40 + 40; line 2: 40 + 40 — a fifth chip would need a third line, so the last
    // chip on line 2 makes way for the 30 px "+N".
    expect(fitChips([40, 40, 40, 40, 40], 100, 10, 30)).toBe(3);
  });

  it('wraps by the real widths, so a wider first chip takes more room', () => {
    expect(fitChips([90, 40, 40, 40], 100, 10, 30)).toBe(2);
    expect(fitChips([90, 40, 40], 100, 10, 30)).toBe(3);
  });

  it('never needs a third line, however wide the chips', () => {
    expect(fitChips([120, 120, 120], 100, 10, 30)).toBe(1);
  });
});

function salesWith(names: string[]): { s: GameState; people: Employee[] } {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  const people = names.map((name, i) => {
    const e: Employee = { id: `e9${i}`, name, officeId: 'o1', dept: 'sales', isOwner: false, salary: 3200,
      hiredDay: 0, speed: 1, capacity: 3, winRate: 0.3, ...noGrowth(3200) };
    s.employees.push(e);
    return e;
  });
  return { s, people };
}

/** Gives `n` open quotes to an employee. */
function holdTasks(s: GameState, e: Employee, n: number) {
  for (let i = 0; i < n; i++) {
    s.tasks.push({ id: `t${e.id}${i}`, kind: 'quote', officeId: 'o1', dept: 'sales', shipmentId: 'sx', workload: 1,
      progress: 0, minDuration: 1, createdDay: 0, deadline: 9, assigneeId: e.id, late: false, what: null });
  }
}

function mountRow(s: GameState) {
  const onLetGo = vi.fn();
  const { rerender } = render(
    <I18nProvider lang="en">
      <StaffRow
        staff={s.employees.filter((e) => e.dept === 'sales')}
        state={s}
        fx={nextDayEffects(s)}
        title="Sales"
        dept="sales"
        onWorkHere={vi.fn()}
        onLetGo={onLetGo}
      />
    </I18nProvider>,
  );
  return { onLetGo, rerender };
}

const chip = (name: RegExp) => within(screen.getByRole('list', { name: 'Staff' })).getByRole('button', { name });

describe('StaffRow: letting an employee go', () => {
  it('Let go asks first, with the cost, the tasks and the saving', () => {
    const { s, people } = salesWith(['Nora Quill', 'Tilda Quenby']);
    holdTasks(s, people[0], 2);
    const { onLetGo } = mountRow(s);

    fireEvent.click(chip(/^Nora Quill/));
    const card = document.getElementById(chip(/^Nora Quill/).getAttribute('aria-controls')!)!;
    fireEvent.click(within(card).getByRole('button', { name: 'Let go · $3,200' }));
    expect(onLetGo).not.toHaveBeenCalled();

    const ask = within(card).getByRole('group', { name: 'Let Nora Quill go? It costs $3,200, one month of salary.' });
    expect(within(ask).getByText('2 open tasks go back to the queue.')).toBeInTheDocument();
    expect(within(ask).getByText('You save $3,200 / mo.')).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Let go · $3,200' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(within(ask).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(ask).getByRole('button', { name: 'Let go' }));
    expect(onLetGo).toHaveBeenCalledExactlyOnceWith(people[0].id);
  });

  it('leaves the tasks line out when they hold none', () => {
    const { s } = salesWith(['Tilda Quenby']);
    mountRow(s);
    fireEvent.click(chip(/^Tilda Quenby/));
    fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
    const ask = screen.getByRole('group', { name: /^Let Tilda Quenby go\?/ });
    expect(within(ask).queryByText(/back to the queue/)).not.toBeInTheDocument();
    expect(within(ask).getByText('You save $3,200 / mo.')).toBeInTheDocument();
  });

  it('Cancel and Esc change nothing and give focus back', () => {
    const { s } = salesWith(['Nora Quill']);
    const { onLetGo } = mountRow(s);
    fireEvent.click(chip(/^Nora Quill/));

    fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Let go · $3,200' }));

    fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel' }), { key: 'Escape' });
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    // Esc backs out of the question only: the card stays open, with focus on its button.
    expect(chip(/^Nora Quill/)).toHaveAttribute('aria-expanded', 'true');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Let go · $3,200' }));
    expect(onLetGo).not.toHaveBeenCalled();
    expect(s.employees.map((e) => e.name)).toContain('Nora Quill');
  });

  it("the owner's card has no Let go", () => {
    const { s } = salesWith([]);
    mountRow(s);
    fireEvent.click(chip(/^You,/));
    expect(screen.getByRole('heading', { name: 'You' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Let go/ })).not.toBeInTheDocument();
  });

  it('it works from the full list too', () => {
    const { s, people } = salesWith(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
    holdTasks(s, people[9], 1);
    const { onLetGo } = mountRow(s);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 13 staff' }));
    const list = screen.getByRole('dialog', { name: 'Sales staff' });
    // Everyone but the owner has the button.
    expect(within(list).getAllByRole('button', { name: 'Let go · $3,200' })).toHaveLength(12);

    const row = within(list).getByRole('heading', { name: 'Seller 10' }).closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Let go · $3,200' }));
    const ask = within(row).getByRole('group', { name: /^Let Seller 10 go\?/ });
    expect(within(ask).getByText('1 open task goes back to the queue.')).toBeInTheDocument();
    fireEvent.keyDown(ask, { key: 'Escape' });
    // Esc leaves the list open.
    expect(screen.getByRole('dialog', { name: 'Sales staff' })).toBeInTheDocument();
    expect(document.activeElement).toBe(within(row).getByRole('button', { name: 'Let go · $3,200' }));

    fireEvent.click(within(row).getByRole('button', { name: 'Let go · $3,200' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Let go' }));
    expect(onLetGo).toHaveBeenCalledExactlyOnceWith(people[9].id);
    expect(screen.queryByRole('dialog', { name: 'Sales staff' })).not.toBeInTheDocument();
  });
});

describe("StaffRow: a person's card stays in the window while it asks to let them go", () => {
  /**
   * Lays the row out at `at.rowTop` (40 px tall) in a window `at.windowH` tall (jsdom's 768 unless set), and gives the
   * card and the list their content heights: the card 250 px of stats, 450 with the confirm step; the list 900, more
   * with the step. Each is cut to its max-height (the rest scrolls inside it). The open question sits at `askAt` in
   * the card's or list's content, `askH` tall. A stand-in ResizeObserver lets the test report a new size, as the
   * browser does after the confirm step opens; scrollTop is kept per element.
   */
  function layout(rowTop: number, windowH = 768, ask = { card: { at: 240, h: 210 }, list: { at: 840, h: 120 } }) {
    const at = { rowTop };
    const isList = (el: Element) => el.matches('.staff-list');
    const asking = (el: Element) => el.querySelector('.let-go-ask') !== null;
    const content = (el: Element) => {
      if (!isList(el)) return asking(el) ? ask.card.at + ask.card.h : 250;
      return asking(el) ? Math.max(1020, ask.list.at + ask.list.h + 60) : 900;
    };
    const shown = (el: HTMLElement) => Math.min(content(el), parseFloat(el.style.maxHeight) || Infinity);
    const isPop = (el: Element) => el.matches('.staff-pop');
    const scrolled = new WeakMap<Element, number>();
    const rect = (r: { top: number; bottom: number; left: number; width: number }) =>
      ({ ...r, right: r.left + r.width, height: r.bottom - r.top, x: r.left, y: r.top, toJSON: () => r }) as DOMRect;
    const spies = [
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.matches('ul.staff')) return rect({ top: at.rowTop, bottom: at.rowTop + 40, left: 30, width: 272 });
        if (isPop(this)) return rect({ top: 0, bottom: shown(this as HTMLElement), left: 30, width: 272 });
        if (this.matches('.let-go-ask')) {
          const pop = this.closest('.staff-pop')!;
          const { at: y, h } = isList(pop) ? ask.list : ask.card;
          const top = y - (scrolled.get(pop) ?? 0);
          return rect({ top, bottom: top + h, left: 30, width: 272 });
        }
        return rect({ top: 0, bottom: 0, left: 0, width: 0 });
      }),
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isPop(this) ? content(this) : 0;
      }),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isPop(this) ? shown(this) : 0;
      }),
      vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
        return scrolled.get(this) ?? 0;
      }),
      vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, v: number) {
        scrolled.set(this, v);
      }),
    ];
    vi.stubGlobal('innerHeight', windowH);
    const observers = new Set<() => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly fn: () => void;
        constructor(fn: () => void) {
          this.fn = fn;
          observers.add(this.fn);
        }
        observe() {}
        disconnect() {
          observers.delete(this.fn);
        }
      },
    );
    /** The card's or list's box as placed: from its top or bottom edge and its height, cut to its max-height. */
    const box = (el: HTMLElement) => {
      const h = shown(el);
      const top = el.style.top !== 'auto' ? parseFloat(el.style.top) : window.innerHeight - parseFloat(el.style.bottom) - h;
      return { top, bottom: top + h, height: h, up: el.style.top === 'auto' };
    };
    return {
      box,
      resized: () => act(() => observers.forEach((fn) => fn())),
      /** The page scrolls, and the row with it. */
      scrollTo: (top: number) => {
        at.rowTop = top;
        fireEvent.scroll(document);
      },
      /** The window is resized, with the row at `top`. */
      resizeTo: (top: number) => {
        at.rowTop = top;
        fireEvent(window, new Event('resize'));
      },
      scrollTopOf: (el: Element) => scrolled.get(el) ?? 0,
      restore: () => {
        spies.forEach((s) => s.mockRestore());
        vi.unstubAllGlobals();
      },
    };
  }

  it.each([
    ['in the middle of the window: below it, capped and scrolling once it asks', 300, false],
    ['low in the window: above it, whole', 600, true],
    ['cut off by the bottom of the screen (a short laptop window): above it, inside the window', 780, true],
  ])('a row %s', (_where, rowTop, up) => {
    const { box, resized, restore } = layout(rowTop);
    try {
      expect(window.innerHeight).toBe(768);
      const { s } = salesWith(['Nora Quill']);
      mountRow(s);
      fireEvent.click(chip(/^Nora Quill/));
      const card = document.querySelector<HTMLElement>('.staff-pop')!;
      const before = box(card);
      expect(before.up).toBe(up);
      expect(before.top).toBeGreaterThanOrEqual(0);
      expect(before.bottom).toBeLessThanOrEqual(768);

      fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
      resized();
      const after = box(card);
      // The same side as before, and the whole card in the window.
      expect(after.up).toBe(up);
      expect(after.top).toBeGreaterThanOrEqual(0);
      expect(after.bottom).toBeLessThanOrEqual(768);
      if (!up) expect(after.top).toBe(before.top);
      else expect(after.bottom).toBe(before.bottom);
    } finally {
      restore();
    }
  });

  it('a card opens on the side with room for its question too, so it stays put when the question opens', () => {
    // The question is 150 px where the Let go button was 10: the card grows from 250 to 390 px. With the row at 420,
    // 294 px are left below (room for the card, not its question) and 406 above (room for both).
    const { box, resized, restore } = layout(420, 768, { card: { at: 240, h: 150 }, list: { at: 840, h: 120 } });
    const heights = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.matches('.let-go-shadow')) return 150;
      if (this.matches('.let-go')) return 10;
      return 0;
    });
    try {
      const { s } = salesWith(['Nora Quill']);
      mountRow(s);
      fireEvent.click(chip(/^Nora Quill/));
      const card = document.querySelector<HTMLElement>('.staff-pop')!;
      const before = box(card);
      expect(before).toEqual({ top: 414 - 250, bottom: 414, height: 250, up: true });

      fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
      resized();
      expect(box(card)).toEqual({ top: 414 - 390, bottom: 414, height: 390, up: true });
    } finally {
      heights.mockRestore();
      restore();
    }
  });

  it('a page scroll while it asks keeps the card on its side while it fits there, and never out of the window', () => {
    const { box, resized, scrollTo, resizeTo, restore } = layout(300);
    try {
      const { s } = salesWith(['Nora Quill']);
      mountRow(s);
      fireEvent.click(chip(/^Nora Quill/));
      const card = document.querySelector<HTMLElement>('.staff-pop')!;
      // Without the question, a scroll chooses again: low in the window, the card goes above its row.
      scrollTo(600);
      expect(box(card).up).toBe(true);
      scrollTo(300);
      expect(box(card).up).toBe(false);

      fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
      resized();
      // 450 px fits neither side (414 below, 286 above): it stays below, capped.
      expect(box(card)).toEqual({ top: 346, bottom: 760, height: 414, up: false });
      // Scrolled a little, still neither: it keeps its side (314 px) rather than jump to the roomier one (386).
      scrollTo(400);
      expect(box(card)).toEqual({ top: 446, bottom: 760, height: 314, up: false });
      // Near the window's foot only 34 px are left below, and the whole card fits above: it moves there.
      scrollTo(680);
      expect(box(card)).toEqual({ top: 224, bottom: 674, height: 450, up: true });
      // Lower still, the row half off screen: above, whole, inside the window.
      scrollTo(760);
      expect(box(card)).toEqual({ top: 304, bottom: 754, height: 450, up: true });
      // Near the top only 26 px are left above: below, whole.
      scrollTo(40);
      expect(box(card)).toEqual({ top: 86, bottom: 536, height: 450, up: false });
      // Scrolling across the window and back, it's always whole or at least 120 px, inside the window.
      for (const top of [...Array.from({ length: 40 }, (_, k) => 780 - 20 * k), ...Array.from({ length: 40 }, (_, k) => 20 * k)]) {
        scrollTo(top);
        const b = box(card);
        expect(b.top, `row at ${top}`).toBeGreaterThanOrEqual(8);
        expect(b.bottom, `row at ${top}`).toBeLessThanOrEqual(760);
        expect(b.height, `row at ${top}`).toBeGreaterThanOrEqual(120);
      }
      // A resize chooses again: with the row at 600, above, whole.
      scrollTo(300);
      resizeTo(600);
      expect(box(card)).toEqual({ top: 600 - 6 - 450, bottom: 594, height: 450, up: true });
    } finally {
      restore();
    }
  });

  it('in a short window the asking card takes the roomier side when its own falls under 120 px, or slides to stay in', () => {
    const short = layout(330, 400);
    try {
      const { s } = salesWith(['Nora Quill']);
      mountRow(s);
      fireEvent.click(chip(/^Nora Quill/));
      const card = document.querySelector<HTMLElement>('.staff-pop')!;
      fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
      short.resized();
      // 16 px below, 316 above: above, capped.
      expect(short.box(card)).toEqual({ top: 8, bottom: 324, height: 316, up: true });
      // Neither fits and its own side still has 186 px: kept.
      short.scrollTo(200);
      expect(short.box(card)).toEqual({ top: 8, bottom: 194, height: 186, up: true });
      // Its own side down to 106 px, the other 226: below.
      short.scrollTo(120);
      expect(short.box(card)).toEqual({ top: 166, bottom: 392, height: 226, up: false });
    } finally {
      short.restore();
      cleanup();
    }

    // A 200 px window with the row in the middle: 66 px on either side. The card keeps 120 px and moves over its row.
    const tiny = layout(80, 200);
    try {
      const { s } = salesWith(['Nora Quill']);
      mountRow(s);
      fireEvent.click(chip(/^Nora Quill/));
      const card = document.querySelector<HTMLElement>('.staff-pop')!;
      fireEvent.click(screen.getByRole('button', { name: 'Let go · $3,200' }));
      tiny.resized();
      expect(tiny.box(card)).toEqual({ top: 72, bottom: 192, height: 120, up: false });
    } finally {
      tiny.restore();
    }
  });

  it('the full list keeps a floor of 120 px in a short window, moving over its row to stay inside the window', () => {
    // A 260 px window with the row in the middle: 96 px of room on either side.
    const short = layout(110, 260);
    try {
      const { s } = salesWith(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
      mountRow(s);
      fireEvent.click(screen.getByRole('button', { name: 'Show all 13 staff' }));
      const list = screen.getByRole('dialog', { name: 'Sales staff' });
      // Below the row, 120 px tall, its foot 8 px from the window's: it covers 24 px of the row.
      expect(short.box(list)).toEqual({ top: 132, bottom: 252, height: 120, up: false });
    } finally {
      short.restore();
      cleanup();
    }

    // With room enough the list keeps its place next to the row, at its full 360 px.
    const roomy = layout(300);
    try {
      const { s } = salesWith(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
      mountRow(s);
      fireEvent.click(screen.getByRole('button', { name: 'Show all 13 staff' }));
      expect(roomy.box(screen.getByRole('dialog', { name: 'Sales staff' }))).toEqual({ top: 346, bottom: 706, height: 360, up: false });
    } finally {
      roomy.restore();
    }
  });

  // The list shows 360 px, less its "N more" bar.
  it.each([
    ['a question that fits shows whole', 120, 840 + 120 - (360 - 32)],
    ['a question taller than the list shows its foot, where both buttons are', 420, 840 + 420 - (360 - 32)],
  ])('a list already at its full height brings the question into view when it opens: %s', (_what, askH, scrollTop) => {
    const { box, scrollTopOf, restore } = layout(300, 768, { card: { at: 240, h: 210 }, list: { at: 840, h: askH } });
    try {
      const { s } = salesWith(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
      mountRow(s);
      fireEvent.click(screen.getByRole('button', { name: 'Show all 13 staff' }));
      const list = screen.getByRole('dialog', { name: 'Sales staff' });
      const before = box(list);
      expect(before.height).toBe(360);
      expect(scrollTopOf(list)).toBe(0);

      const row = within(list).getByRole('heading', { name: 'Seller 10' }).closest('li')!;
      fireEvent.click(within(row).getByRole('button', { name: 'Let go · $3,200' }));
      // The list didn't move or grow; it scrolled inside itself to the question.
      expect(box(list)).toEqual(before);
      expect(scrollTopOf(list)).toBe(scrollTop);
    } finally {
      restore();
    }
  });
});

describe("StaffRow: names in their country's writing", () => {
  /** Sales staff with these names, working in a Dubai office. */
  function inDubai(names: string[]) {
    const { s, people } = salesWith(names);
    s.offices.push({ id: 'o9', portId: 'DXB', regionId: 'AE', rent: 0 });
    for (const e of people) e.officeId = 'o9';
    return s;
  }

  it('an Arabic name has a whole avatar letter, an isolated Arabic heading, and stays isolated in the question', () => {
    mountRow(inDubai(['فاطمة']));
    const button = chip(/فاطمة/);
    expect(button.getAttribute('aria-label')).toMatch(/^\u2068فاطمة\u2069, 0 of \d+ tasks open$/);
    expect(button.querySelector('.avatar')!.textContent).toBe('ف');
    expect(button.querySelector('.avatar')).toHaveAttribute('lang', 'ar');

    fireEvent.click(button);
    const card = document.getElementById(button.getAttribute('aria-controls')!)!;
    const name = card.querySelector('h3 bdi')!;
    expect(name.textContent).toBe('فاطمة');
    expect(name).toHaveAttribute('lang', 'ar');
    fireEvent.click(within(card).getByRole('button', { name: 'Let go · $3,200' }));
    expect(within(card).getByRole('group').querySelector('.confirm-text')!.textContent).toBe(
      'Let \u2068فاطمة\u2069 go? It costs $3,200, one month of salary.',
    );
  });

  it('the full list marks each name with its writing, and leaves a name from before the lists unmarked', () => {
    mountRow(inDubai(['محمد', 'Mia', 'سارة', 'خالد', 'ليلى', 'علي', 'مريم', 'يوسف', 'هند', 'عمر', 'نورة', 'سعيد']));
    fireEvent.click(screen.getByRole('button', { name: 'Show all 13 staff' }));
    const list = screen.getByRole('dialog', { name: 'Sales staff' });
    const langOf = (name: string) => within(list).getByRole('heading', { name }).querySelector('bdi')!.getAttribute('lang');
    expect(langOf('محمد')).toBe('ar');
    expect(langOf('سعيد')).toBe('ar');
    expect(langOf('Mia')).toBeNull();
  });
});

describe('StaffRow: Cancel has words of its own', () => {
  it.each([
    ['en', 'Cancel'],
    ['zh-Hant', '取消'],
    ['zh-Hans', '取消'],
  ] as const)('%s', (lang, cancel) => {
    expect(t(lang, 'staff.letGoNo')).toBe(cancel);
    const { s } = salesWith(['Nora Quill']);
    render(
      <I18nProvider lang={lang}>
        <StaffRow staff={s.employees} state={s} fx={nextDayEffects(s)} title="Sales" dept="sales" onWorkHere={vi.fn()}
          onLetGo={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: /^Nora Quill/ })[0]);
    fireEvent.click(document.querySelector<HTMLElement>('.let-go')!);
    expect(document.activeElement).toHaveTextContent(cancel);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: cancel }));
  });
});

describe('StaffRow: stars on the staff', () => {
  const DAY = 412;

  beforeEach(() => forgetSparkles());

  /** Gives a person stars to earn, some earned, the day they last earned one and a pay that may have risen. */
  function grow(e: Employee, potential: number, stars: number, starDay: number | null = null, salary = e.salary) {
    Object.assign(e, { potential, stars, starDay, salary });
  }

  function salesOn(names: string[]) {
    const made = salesWith(names);
    made.s.day = DAY;
    return made;
  }

  function mountIn(lang: 'en' | 'zh-Hant' | 'zh-Hans', s: GameState) {
    return render(
      <I18nProvider lang={lang}>
        <StaffRow staff={s.employees.filter((e) => e.dept === 'sales')} state={s} fx={nextDayEffects(s)} title="Sales"
          dept="sales" onWorkHere={vi.fn()} onLetGo={vi.fn()} />
      </I18nProvider>,
    );
  }

  const cardOf = (button: HTMLElement) => document.getElementById(button.getAttribute('aria-controls')!)!;
  const openCard = (name: RegExp) => {
    fireEvent.click(chip(name));
    return cardOf(chip(name));
  };

  describe('the stats card', () => {
    it.each([
      [5, 2, 'Has earned 2 of 5 stars'],
      [3, 3, 'Has earned every star they can'],
      [4, 0, 'No star yet, can earn 4'],
    ])('potential %i with %i earned: as many stars as the potential, earned ones solid, and "%s"', (potential, earned, words) => {
      const { s, people } = salesOn(['Nora Quill']);
      grow(people[0], potential, earned);
      mountRow(s);
      const card = openCard(/^Nora Quill/);
      const stars = within(card).getByRole('img', { name: words });
      expect(stars.querySelectorAll('svg')).toHaveLength(potential);
      expect(stars.querySelectorAll('.is-on')).toHaveLength(earned);
      expect(stars.querySelectorAll('.is-todo')).toHaveLength(potential - earned);
      // Under the name, before the stats.
      expect(card.querySelector('h3')!.nextElementSibling).toContainElement(stars);
      // Its tooltip (a tap on a phone) says the same words, and nothing about the next star.
      fireEvent.pointerDown(stars, { pointerType: 'touch' });
      const tip = screen.getByRole('tooltip');
      expect(tip).toHaveTextContent(new RegExp(`^${words}$`));
      expect(stars.getAttribute('aria-describedby')).toBe(tip.id);
    });

    it.each([
      ['zh-Hant', 5, 2, '已升到 2 星（最多 5 星）'],
      ['zh-Hant', 3, 3, '能升的星都升滿了'],
      ['zh-Hant', 4, 0, '還沒升星，最多 4 星'],
      ['zh-Hans', 5, 2, '已升到 2 星（最多 5 星）'],
      ['zh-Hans', 3, 3, '能升的星都升满了'],
      ['zh-Hans', 4, 0, '还没升星，最多 4 星'],
    ] as const)('%s: potential %i with %i earned reads "%s"', (lang, potential, earned, words) => {
      const { s, people } = salesOn(['Nora Quill']);
      grow(people[0], potential, earned);
      mountIn(lang, s);
      fireEvent.click(screen.getAllByRole('button', { name: /^Nora Quill/ })[0]);
      expect(screen.getByRole('img', { name: words })).toBeInTheDocument();
    });

    it("the owner's card has no stars", () => {
      const { s } = salesOn([]);
      mountRow(s);
      const card = openCard(/^You,/);
      expect(card.querySelector('.stars')).toBeNull();
      expect(within(card).queryByRole('img')).not.toBeInTheDocument();
    });

    it('the stat lists stay as they are: no line for stars, and no number tied to a star', () => {
      const { s, people } = salesOn(['Nora Quill', 'Tilda Quenby']);
      grow(people[0], 5, 3);
      mountRow(s);
      const grown = openCard(/^Nora Quill/);
      const terms = (card: HTMLElement) => [...card.querySelectorAll('dt')].map((dt) => dt.textContent);
      expect(terms(grown)).toEqual(['Speed', 'Capacity', 'Win rate', 'Win chance', 'Salary']);
      // The words about stars live only in the stars' label and tooltip; the card writes none.
      expect(grown.textContent).not.toMatch(/star/i);
      const grownSources = [...grown.querySelectorAll('.src-list li')].map((li) => li.textContent);
      fireEvent.click(chip(/^Nora Quill/));
      const plain = openCard(/^Tilda Quenby/);
      expect(terms(plain)).toEqual(terms(grown));
      expect(grownSources).toEqual([...plain.querySelectorAll('.src-list li')].map((li) => li.textContent));
    });

    it('nor in Chinese', () => {
      const { s, people } = salesOn(['Nora Quill']);
      grow(people[0], 5, 3, DAY - 2);
      mountIn('zh-Hant', s);
      fireEvent.click(screen.getAllByRole('button', { name: /^Nora Quill/ })[0]);
      const card = document.querySelector<HTMLElement>('.staff-pop')!;
      expect(card.textContent).not.toMatch(/星|級/);
    });

    it('a "hired at" line sits under the salary when the salary has moved from what they were hired at', () => {
      const { s, people } = salesOn(['Nora Quill', 'Tilda Quenby']);
      grow(people[0], 5, 2, null, 3800);
      mountRow(s);
      const card = openCard(/^Nora Quill/);
      const salary = [...card.querySelectorAll('dt')].find((dt) => dt.textContent === 'Salary')!;
      expect(salary.nextElementSibling).toHaveTextContent(/^\$3,800 \/ mo$/);
      expect(salary.nextElementSibling!.nextElementSibling).toHaveTextContent(/^hired at \$3,200 \/ mo$/);

      // A fresh hire's salary is what they were hired at: no second line with the same figure.
      fireEvent.click(chip(/^Nora Quill/));
      expect(openCard(/^Tilda Quenby/).textContent).not.toMatch(/hired at/);
    });

    it.each([
      ['zh-Hant', '錄用時 $3,200 / 月'],
      ['zh-Hans', '录用时 $3,200 / 月'],
    ] as const)('%s: the "hired at" line reads "%s"', (lang, words) => {
      const { s, people } = salesOn(['Nora Quill']);
      grow(people[0], 5, 2, null, 3800);
      mountIn(lang, s);
      fireEvent.click(screen.getAllByRole('button', { name: /^Nora Quill/ })[0]);
      expect(screen.getByText(words)).toBeInTheDocument();
    });

    it("the owner's card has no \"hired at\" line", () => {
      const { s } = salesOn([]);
      const owner = s.employees.find((e) => e.isOwner)!;
      owner.hiredSalary = 1;
      mountRow(s);
      expect(openCard(/^You,/).textContent).not.toMatch(/hired at/);
    });
  });

  describe('the "↑" mark', () => {
    it.each([
      [DAY, true],
      [DAY - 6, true],
      [DAY - 7, false],
      [null, false],
    ])('a star earned on day %s: a mark on the chip while %s', (starDay, marked) => {
      const { s, people } = salesOn(['Nora Quill']);
      grow(people[0], 5, 1, starDay);
      mountRow(s);
      const button = chip(/^Nora Quill/);
      if (!marked) {
        expect(button.querySelector('.star-mark')).toBeNull();
        expect(button).not.toHaveAccessibleDescription(/star/);
        return;
      }
      const mark = button.querySelector('.star-mark')!;
      expect(mark.textContent).toBe('↑');
      expect(mark).toHaveAttribute('title', `Earned a star on day ${starDay}`);
      expect(button).toHaveAccessibleDescription(`Earned a star on day ${starDay}`);
    });

    it('the mark sits on the chip\'s corner, so the chips fit as before', () => {
      const names = Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`);
      const plain = salesOn(names);
      mountRow(plain.s);
      const shown = within(screen.getByRole('list', { name: 'Staff' })).getAllByRole('button').length;
      cleanup();
      const marked = salesOn(names);
      for (const e of marked.people) grow(e, 5, 1, DAY - 1);
      mountRow(marked.s);
      expect(within(screen.getByRole('list', { name: 'Staff' })).getAllByRole('button')).toHaveLength(shown);
      expect(css).toMatch(/\.star-mark \{[^}]*position: absolute;/);
      expect(css).toMatch(/\.chip \{[^}]*position: relative;/);
    });

    it('a row of the "+N" list has the mark after the name while it lasts, with its words', () => {
      const { s, people } = salesOn(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
      grow(people[9], 5, 2, DAY - 3);
      grow(people[10], 5, 2, DAY - 7);
      mountRow(s);
      fireEvent.click(screen.getByRole('button', { name: 'Show all 13 staff' }));
      const list = screen.getByRole('dialog', { name: 'Sales staff' });
      const marks = within(list).getAllByRole('img', { name: /^Earned a star on day/ });
      expect(marks).toHaveLength(1);
      expect(marks[0]).toHaveAccessibleName(`Earned a star on day ${DAY - 3}`);
      expect(marks[0].textContent).toBe('↑');
      expect(marks[0].closest('h3')).toHaveTextContent(/^Seller 10/);
    });

    it.each([
      ['zh-Hant', '第 410 天升星'],
      ['zh-Hans', '第 410 天升星'],
    ] as const)('%s: the mark reads "%s"', (lang, words) => {
      const { s, people } = salesOn(['Nora Quill']);
      grow(people[0], 5, 2, 410);
      mountIn(lang, s);
      expect(screen.getAllByRole('button', { name: /^Nora Quill/ })[0]).toHaveAccessibleDescription(words);
    });
  });

  describe('"+N" list rows', () => {
    it('each row shows the person\'s stars with their stats; the owner\'s has none', () => {
      const { s, people } = salesOn(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
      people.forEach((e, i) => grow(e, 1 + (i % 5), i % 2));
      mountRow(s);
      fireEvent.click(screen.getByRole('button', { name: 'Show all 13 staff' }));
      const list = screen.getByRole('dialog', { name: 'Sales staff' });
      const rows = [...list.querySelectorAll<HTMLElement>(':scope > ul > li')];
      expect(rows[0].querySelector('.stars')).toBeNull();
      rows.slice(1).forEach((row, i) => {
        const stars = row.querySelector('.stars')!;
        expect(stars.querySelectorAll('svg')).toHaveLength(1 + (i % 5));
        expect(stars.querySelectorAll('.is-on')).toHaveLength(i % 2);
        expect(row.querySelector('.staff-stats')).not.toBeNull();
      });
    });

    it("a long list adds no hidden tooltips to the page: a row's stars put theirs there only while it shows", () => {
      const tips = () => document.querySelectorAll('body > [role="tooltip"]');
      const { s, people } = salesOn(Array.from({ length: 60 }, (_, i) => `Seller ${i + 1}`));
      people.forEach((e, i) => grow(e, 1 + (i % 5), i % 2));
      mountRow(s);
      const before = tips().length;
      fireEvent.click(screen.getByRole('button', { name: 'Show all 61 staff' }));
      const list = screen.getByRole('dialog', { name: 'Sales staff' });
      expect(list.querySelectorAll('.stars')).toHaveLength(60);
      expect(tips()).toHaveLength(before);

      // The words are the stars' own name; the tooltip says them again while it's open.
      const stars = within(list).getAllByRole('img', { name: 'Has earned 1 of 2 stars' })[0];
      expect(stars).not.toHaveAttribute('aria-describedby');
      fireEvent.pointerDown(stars, { pointerType: 'touch' });
      const tip = screen.getByRole('tooltip');
      expect(tip).toHaveTextContent(/^Has earned 1 of 2 stars$/);
      expect(stars.getAttribute('aria-describedby')).toBe(tip.id);
      expect(tips()).toHaveLength(before + 1);
      // A second tap puts it away (a tap outside would close the list too).
      fireEvent.pointerDown(stars, { pointerType: 'touch' });
      expect(stars.isConnected).toBe(true);
      expect(tips()).toHaveLength(before);
      expect(stars).not.toHaveAttribute('aria-describedby');
    });
  });

  describe('the sparkle', () => {
    it('plays once on the chip of someone who earned a star today: not again on a re-render, a card, or a remount', () => {
      const { s, people } = salesOn(['Nora Quill', 'Tilda Quenby']);
      grow(people[0], 5, 1, DAY);
      grow(people[1], 5, 1, DAY - 1);
      const { rerender } = mountRow(s);
      const sparkles = () => chip(/^Nora Quill/).querySelectorAll('.sparkle');
      expect(sparkles()).toHaveLength(1);
      const played = sparkles()[0];
      // Yesterday's star has the mark but no sparkle.
      expect(chip(/^Tilda Quenby/).querySelector('.sparkle')).toBeNull();

      rerender(<I18nProvider lang="en"><StaffRow staff={s.employees.filter((e) => e.dept === 'sales')}
        state={structuredClone(s)} fx={nextDayEffects(s)} title="Sales" dept="sales" onWorkHere={vi.fn()}
        onLetGo={vi.fn()} /></I18nProvider>);
      expect(sparkles()).toHaveLength(1);
      expect(sparkles()[0]).toBe(played);

      fireEvent.click(chip(/^Nora Quill/));
      fireEvent.click(chip(/^Nora Quill/));
      expect(sparkles()[0]).toBe(played);

      // Shown again (another office, back again), the day it already played: nothing more.
      cleanup();
      mountRow(s);
      expect(sparkles()).toHaveLength(0);
      expect(chip(/^Nora Quill/).querySelector('.star-mark')).not.toBeNull();
    });

    it('a later star plays again', () => {
      const { s, people } = salesOn(['Nora Quill']);
      grow(people[0], 5, 1, DAY);
      mountRow(s);
      cleanup();
      s.day = DAY + 200;
      grow(people[0], 5, 2, DAY + 200);
      mountRow(s);
      expect(chip(/^Nora Quill/).querySelectorAll('.sparkle')).toHaveLength(1);
    });

    it('someone folded into "+N" makes the "+N" chip sparkle, once however many of them earned one', () => {
      const { s, people } = salesOn(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
      grow(people[10], 5, 1, DAY);
      grow(people[11], 5, 1, DAY);
      mountRow(s);
      const more = screen.getByRole('button', { name: 'Show all 13 staff' });
      // Both are folded.
      expect(within(screen.getByRole('list', { name: 'Staff' })).queryByRole('button', { name: /^Seller 11/ })).toBeNull();
      expect(more.querySelectorAll('.sparkle')).toHaveLength(1);
      expect(document.querySelectorAll('.sparkle')).toHaveLength(1);
      const played = more.querySelector('.sparkle');

      fireEvent.click(more);
      fireEvent.click(more);
      expect(more.querySelector('.sparkle')).toBe(played);
      cleanup();
      mountRow(s);
      expect(document.querySelectorAll('.sparkle')).toHaveLength(0);
    });

    it('nobody folded earned one today: the "+N" chip stays still', () => {
      const { s, people } = salesOn(Array.from({ length: 12 }, (_, i) => `Seller ${i + 1}`));
      grow(people[10], 5, 1, DAY - 1);
      mountRow(s);
      expect(document.querySelectorAll('.sparkle')).toHaveLength(0);
    });

    it('with reduced motion the sparkle has no animation', () => {
      const reduced = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]);
      const rule = reduced.map((block) => /([^{}]*\.sparkle[^{}]*)\{([^}]*)\}/.exec(block)).find(Boolean);
      expect(rule, 'a reduced-motion rule for the sparkle').toBeTruthy();
      expect(rule![1]).toMatch(/\.sparkle i/);
      expect(rule![1]).toMatch(/\.sparkle::before/);
      expect(rule![2]).toMatch(/animation: none;/);
    });
  });
});
