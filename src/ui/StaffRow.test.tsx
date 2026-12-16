import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nProvider } from '../i18n/I18nProvider';
import { nextDayEffects } from '../rules/effects';
import { createGame } from '../rules/newGame';
import type { Employee, GameState } from '../rules/types';
import { fitChips, StaffRow } from './StaffRow';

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
      hiredDay: 0, speed: 1, capacity: 3, winRate: 0.3 };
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
   * Lays the row out at `rowTop` (40 px tall) in jsdom's 1024×768 window and gives the card a height: 250 px of stats,
   * 450 with the confirm step, cut to its max-height (the rest scrolls inside it). A stand-in ResizeObserver lets the
   * test report the card's new size, as the browser does after the confirm step opens.
   */
  function layout(rowTop: number) {
    const content = (el: Element) => (el.querySelector('.let-go-ask') ? 450 : 250);
    const shown = (el: HTMLElement) => Math.min(content(el), parseFloat(el.style.maxHeight) || Infinity);
    const isCard = (el: Element) => el.matches('.staff-pop');
    const spies = [
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const r = this.matches('ul.staff')
          ? { top: rowTop, bottom: rowTop + 40, left: 30, width: 272 }
          : isCard(this)
            ? { top: 0, bottom: shown(this as HTMLElement), left: 30, width: 272 }
            : { top: 0, bottom: 0, left: 0, width: 0 };
        return { ...r, right: r.left + r.width, height: r.bottom - r.top, x: r.left, y: r.top, toJSON: () => r } as DOMRect;
      }),
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isCard(this) ? content(this) : 0;
      }),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
        return isCard(this) ? shown(this) : 0;
      }),
    ];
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
    return {
      resized: () => act(() => observers.forEach((fn) => fn())),
      restore: () => {
        spies.forEach((s) => s.mockRestore());
        vi.unstubAllGlobals();
      },
    };
  }

  /** The card's box as placed: from its top or bottom edge and its height, cut to its max-height. */
  function box(card: HTMLElement) {
    const h = Math.min(card.querySelector('.let-go-ask') ? 450 : 250, parseFloat(card.style.maxHeight) || Infinity);
    const top = card.style.top !== 'auto' ? parseFloat(card.style.top) : window.innerHeight - parseFloat(card.style.bottom) - h;
    return { top, bottom: top + h, up: card.style.top === 'auto' };
  }

  it.each([
    ['in the middle of the window: below it, capped and scrolling once it asks', 300, false],
    ['low in the window: above it, whole', 600, true],
    ['cut off by the bottom of the screen (a short laptop window): above it, inside the window', 780, true],
  ])('a row %s', (_where, rowTop, up) => {
    const { resized, restore } = layout(rowTop);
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
});
