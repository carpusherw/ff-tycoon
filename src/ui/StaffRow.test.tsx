import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { t } from '../i18n';
import { I18nProvider } from '../i18n/I18nProvider';
import { nextDayEffects } from '../rules/effects';
import { createGame } from '../rules/newGame';
import type { Employee, GameState } from '../rules/types';
import { fitChips, StaffRow } from './StaffRow';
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
  render(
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
  return { onLetGo };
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
