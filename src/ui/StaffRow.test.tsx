import { fireEvent, render, screen, within } from '@testing-library/react';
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
