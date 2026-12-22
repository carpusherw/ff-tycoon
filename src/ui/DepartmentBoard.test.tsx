import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { I18nProvider } from '../i18n/I18nProvider';
import { B } from '../rules/balance';
import { effectTable, nextDayEffects, type ActiveEffect } from '../rules/effects';
import { daysLeft } from '../rules/eventStep';
import type { MarketEvent } from '../rules/marketEvents';
import { createGame } from '../rules/newGame';
import { winChance } from '../rules/sales';
import { dismissCard } from '../rules/software';
import { stepDay } from '../rules/step';
import { DEPTS, type DeptKey, type Employee, type GameState, type Task, type TaskKind } from '../rules/types';
import { PORTS } from '../rules/world';
import { DepartmentBoard, TASK_ROWS, type DepartmentBoardProps } from './DepartmentBoard';
import { popoverPlace } from './Upgrades';
import { visibleBox } from './visibleBox';
import css from './styles.css?raw';
import { noGrowth } from '../rules/testStaff';

const game = () => createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });

const DEPT_OF: Record<TaskKind, DeptKey> = {
  quote: 'sales', booking: 'ops', arrival: 'ops', invoice: 'accounting', charges: 'accounting', incident: 'ops',
};

let seq = 0;

/** Adds a customer, a TPE → LAX shipment and one task for it. */
function addTask(s: GameState, kind: TaskKind, over: Partial<Task> = {}): Task {
  seq += 1;
  const customerId = `c9${seq}`;
  const shipmentId = `s9${seq}`;
  s.customers.push({ id: customerId, name: 'Glimfrondle Crafts', officeId: 'o1', status: 'prospect' });
  s.shipments.push({
    id: shipmentId,
    kind: 'sale',
    customerId,
    sellingOfficeId: 'o1',
    direction: 'export',
    fromPortId: 'TPE',
    toPortId: 'LAX',
    origin: { kind: 'office', officeId: 'o1' },
    destination: { kind: 'agent', agentId: s.agents[0].id },
    status: 'quoting',
    margin: 1000,
    agentShare: 250,
    localCharges: 0,
    chargesPaid: false,
    departDay: null,
    arriveDay: null,
    agentReadyDay: null,
    arrived: false,
    paid: false,
    arrivalDone: false, voyage: null, readyDay: null,
  });
  const task: Task = {
    id: `t9${seq}`,
    kind,
    officeId: 'o1',
    dept: DEPT_OF[kind],
    shipmentId,
    workload: 2,
    progress: 0,
    minDuration: 1,
    createdDay: s.day,
    deadline: s.day + 5,
    assigneeId: null,
    late: false, what: null,
    ...over,
  };
  s.tasks.push(task);
  return task;
}

function mount(s: GameState, onWorkHere = vi.fn(), over: Partial<DepartmentBoardProps> = {}) {
  const onHire = vi.fn();
  const view = render(
    <I18nProvider lang="en">
      <DepartmentBoard state={s} officeId="o1" onHire={onHire} onWorkHere={onWorkHere} onLetGo={vi.fn()} {...over} />
    </I18nProvider>,
  );
  return { ...view, onWorkHere, onHire };
}

/** Adds an agent's handling shipment (the agent at the origin, Taipei at the destination) and its task. */
function addHandlingTask(s: GameState, kind: TaskKind, fee: number): Task {
  const task = addTask(s, kind);
  const sh = s.shipments.find((x) => x.id === task.shipmentId)!;
  Object.assign(sh, {
    kind: 'handling',
    customerId: null,
    sellingOfficeId: null,
    direction: 'import',
    fromPortId: 'LAX',
    toPortId: 'TPE',
    origin: { kind: 'agent', agentId: s.agents[0].id },
    destination: { kind: 'office', officeId: 'o1' },
    localCharges: fee,
  });
  return task;
}

/** Adds a charges task billing `amount`. */
function addChargesTask(s: GameState, amount: number): Task {
  const task = addTask(s, 'charges');
  s.shipments.find((x) => x.id === task.shipmentId)!.localCharges = amount;
  return task;
}

/** Adds a non-owner employee to a department. */
function addStaff(s: GameState, dept: DeptKey, name: string, over: Partial<Employee> = {}): Employee {
  seq += 1;
  const e: Employee = {
    id: `e9${seq}`,
    name,
    officeId: 'o1',
    dept,
    isOwner: false,
    salary: 2400,
    hiredDay: s.day,
    speed: 0.8,
    capacity: 2,
    winRate: 0.3,
    // Hired at the salary they are given.
    ...noGrowth(over.salary ?? 2400),
    ...over,
  };
  s.employees.push(e);
  return e;
}

const staffRow = (region: HTMLElement) => within(region).getByRole('list', { name: 'Staff' });

const column = (name: string) => screen.getByRole('region', { name });

describe('DepartmentBoard', () => {
  it('shows progress and capacity', () => {
    const s = game();
    const owner = s.employees[0];
    owner.capacity = 4;
    addTask(s, 'quote', { progress: 1.5, workload: 3, assigneeId: owner.id });
    addTask(s, 'quote', { assigneeId: owner.id });
    addTask(s, 'quote', { assigneeId: owner.id });
    mount(s);

    const sales = column('Sales');
    expect(within(sales).getByText('1.5 / 3.0')).toBeInTheDocument();
    const chip = within(staffRow(sales)).getByRole('button', { name: 'You, 3 of 4 tasks open' });
    expect(chip).toHaveTextContent('3/4');
    expect(chip).toHaveAttribute('title', 'You');
    expect(within(chip).getByText('★')).toBeInTheDocument();
    expect(within(sales).getAllByText('Quote · Glimfrondle Crafts — Taipei → Los Angeles')).toHaveLength(3);
  });

  it.each([
    { n: 4, label: 'due soon' },
    { n: 1, label: 'due soon' },
    { n: 0, label: 'due soon' },
    { n: -1, label: 'overdue' },
  ])('a 10-day booking shows "$label" in red when n = $n', ({ n, label }) => {
    const s = game();
    s.day = 10;
    addTask(s, 'booking', { deadline: s.day + n, createdDay: s.day + n - B.tasks.booking.deadlineDays });
    mount(s);

    const due = screen.getByText(label);
    expect(due).toHaveClass('is-due');
    expect(due.closest('.task')).toHaveClass('is-hot');
  });

  it('a 10-day booking with 5 days left shows "due in 5d" and is not red', () => {
    const s = game();
    s.day = 10;
    addTask(s, 'booking', { deadline: 15, createdDay: 5 });
    mount(s);

    const later = screen.getByText('due in 5d');
    expect(later).not.toHaveClass('is-due');
    expect(later.closest('.task')).not.toHaveClass('is-hot');
  });

  it('a 5-day quote two days in still shows "due in 3d"; it turns red with 2 days left', () => {
    const s = game();
    s.day = 12;
    addTask(s, 'quote', { createdDay: 10, deadline: 15 });
    const view = mount(s);
    const later = screen.getByText('due in 3d');
    expect(later.closest('.task')).not.toHaveClass('is-hot');
    view.unmount();

    const next = game();
    next.day = 13;
    addTask(next, 'quote', { createdDay: 10, deadline: 15 });
    mount(next);
    expect(screen.getByText('due soon').closest('.task')).toHaveClass('is-hot');
  });

  it('empty department hint', () => {
    mount(game());
    const hint = 'Nobody works here yet. Hire someone, or move yourself here.';
    expect(within(column('Operations')).getByText(hint)).toBeInTheDocument();
    expect(within(column('Accounting')).getByText(hint)).toBeInTheDocument();
    expect(within(column('Sales')).queryByText(hint)).not.toBeInTheDocument();
  });

  it('shows every task card, the most urgent first (the list scrolls)', () => {
    const s = game();
    for (let i = 0; i < 8; i++) addTask(s, 'quote', { deadline: 20 - i });
    mount(s);

    const sales = column('Sales');
    const dues = within(sales)
      .getAllByText(/^due in/)
      .map((el) => el.textContent);
    expect(dues).toEqual([13, 14, 15, 16, 17, 18, 19, 20].map((d) => `due in ${d}d`));
    expect(within(sales).queryByText(/more waiting/)).not.toBeInTheDocument();
  });

  it('renders a long column with its customer and ports', () => {
    const s = game();
    for (let i = 0; i < 400; i++) addTask(s, 'booking', { deadline: 30 + (i % 50) });
    mount(s);
    const ops = column('Operations');
    expect(within(ops).getAllByText('Booking · Glimfrondle Crafts — Taipei → Los Angeles')).toHaveLength(TASK_ROWS);
  });

  describe('a long column draws its most urgent tasks and says how many more', () => {
    const rows = (region: HTMLElement) => within(region).getAllByRole('listitem').filter((li) => li.matches('.task'));

    it('200 tasks: 80 rows, one "+120 more tasks" line, and the header still counts 200', () => {
      const s = game();
      for (let i = 0; i < 200; i++) addTask(s, 'quote', { deadline: 30 + (i % 40) });
      mount(s);

      const sales = column('Sales');
      expect(TASK_ROWS).toBe(80);
      expect(rows(sales)).toHaveLength(80);
      expect(within(sales).getAllByText('+120 more tasks')).toHaveLength(1);
      expect(sales.querySelector('.dept-queue')).toHaveTextContent('200tasks');
    });

    it('the late badge counts every late task, drawn or not', () => {
      const s = game();
      s.day = 50;
      for (let i = 0; i < 150; i++) addTask(s, 'booking', { deadline: 10 + (i % 30) });
      for (let i = 0; i < 50; i++) addTask(s, 'booking', { deadline: 60 });
      mount(s);

      const ops = column('Operations');
      expect(rows(ops)).toHaveLength(80);
      expect(within(ops).getByText('150 late')).toHaveClass('dept-late');
    });

    it('exactly 80 tasks: every row, and no "more" line', () => {
      const s = game();
      for (let i = 0; i < 80; i++) addTask(s, 'quote', { deadline: 30 + (i % 40) });
      mount(s);

      const sales = column('Sales');
      expect(rows(sales)).toHaveLength(80);
      expect(within(sales).queryByText(/more task/)).not.toBeInTheDocument();
    });

    it('81 tasks: the line reads "+1 more task"', () => {
      const s = game();
      for (let i = 0; i < 81; i++) addTask(s, 'quote', { deadline: 30 });
      mount(s);
      expect(within(column('Sales')).getByText('+1 more task')).toBeInTheDocument();
    });

    it('the rows drawn are the first 80 in urgency order: with 100 late among 200, every row is a late one', () => {
      const s = game();
      s.day = 50;
      // Interleaved, so the store's order is not the urgency order.
      for (let i = 0; i < 100; i++) {
        addTask(s, 'quote', { deadline: 70 + (i % 20) });
        addTask(s, 'quote', { deadline: 20 + (i % 20) });
      }
      mount(s);

      const sales = column('Sales');
      const dues = rows(sales).map((li) => li.querySelector('.due')!.textContent);
      expect(dues).toHaveLength(80);
      expect(dues.every((d) => d === 'overdue')).toBe(true);
    });

    it('the line uses the color tokens', () => {
      const rule = /\.tasks-more\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
      expect(rule).not.toBe('');
      expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    });
  });

  it("Work here leads the staff row; where the owner works, that first spot is the owner's own chip", () => {
    const s = game();
    addStaff(s, 'sales', 'Tilda Quenby');
    addStaff(s, 'ops', 'Orrin Vale');
    // The owner moved into Sales after Tilda was hired there, and still leads the row.
    const owner = s.employees.shift()!;
    s.employees.push(owner);
    const { onWorkHere } = mount(s);
    const first = (name: string) => within(staffRow(column(name))).getAllByRole('listitem')[0];

    expect(within(first('Sales')).getByRole('button', { name: /^You,/ }).querySelector('.star')).not.toBeNull();
    expect(within(column('Sales')).queryByRole('button', { name: 'Work here' })).not.toBeInTheDocument();
    for (const name of ['Operations', 'Accounting']) {
      const work = within(first(name)).getByRole('button', { name: 'Work here' });
      expect(work).toHaveClass('chip-work');
      // Not in the header's tools row any more.
      expect(work.closest('.dept-tools')).toBeNull();
    }
    // The old "You work here" text is gone everywhere.
    expect(screen.queryByText(/You work here/)).not.toBeInTheDocument();
    // An empty department keeps its row for Work here, with the hint under it.
    const accounting = staffRow(column('Accounting'));
    expect(within(accounting).getAllByRole('listitem')).toHaveLength(1);
    expect(accounting.nextElementSibling).toHaveTextContent('Nobody works here yet. Hire someone, or move yourself here.');

    fireEvent.click(within(column('Operations')).getByRole('button', { name: 'Work here' }));
    expect(onWorkHere).toHaveBeenCalledWith('ops');
  });

  it("the staff row's two-line cap counts Work here as its first slot", () => {
    const s = game();
    for (let i = 0; i < 12; i++) addStaff(s, 'ops', `Op ${i + 1}`);
    mount(s);
    const row = staffRow(column('Operations'));
    // A 272 px line holds Work here (84 px) and two chips, then three chips and the "+N": one chip fewer than
    // the same row would show without Work here.
    expect(within(row).getAllByRole('button', { name: /^Op / })).toHaveLength(5);
    expect(within(row).getByRole('button', { name: 'Show all 12 staff' })).toHaveTextContent('+7');
  });

  it("a handling task is labelled with the agent's name and an Agent job tag", () => {
    const s = game();
    const agent = s.agents[0];
    addHandlingTask(s, 'booking', 420);
    addChargesTask(s, 340);
    mount(s);

    const card = column('Operations').querySelector('li.task')!;
    expect(card.querySelector('.task-title')).toHaveTextContent(`Agent job +$420Booking · ${agent.name} — Los Angeles → Taipei`);
    expect(within(card as HTMLElement).getByText('Agent job +$420')).toHaveClass('task-tag', 'is-agent');

    const charges = within(column('Accounting')).getByText('Local charges +$340');
    expect(charges).toHaveClass('task-tag');
    expect(charges).not.toHaveClass('is-agent');
  });

  it.each([
    ['zh-Hant', '指定貨 +$420', 'Local Charge +$340'],
    ['zh-Hans', '指定货 +$420', '本地费用 +$340'],
  ] as const)('the task tags are translated (%s)', (lang, agentTag, chargesTag) => {
    const s = game();
    addHandlingTask(s, 'arrival', 420);
    addChargesTask(s, 340);
    render(
      <I18nProvider lang={lang}>
        <DepartmentBoard state={s} officeId="o1" onHire={vi.fn()} onWorkHere={vi.fn()} onLetGo={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.getByText(agentTag)).toHaveClass('task-tag');
    expect(screen.getByText(chargesTag)).toHaveClass('task-tag');
  });

  it('a sale task has no tag', () => {
    const s = game();
    addTask(s, 'quote');
    addTask(s, 'invoice');
    mount(s);
    expect(document.querySelector('.task-tag')).toBeNull();
  });

  it("shows only the given office's staff and tasks", () => {
    const s = game();
    s.offices.push({ id: 'o9', portId: 'LAX', regionId: s.agents[0].regionId, rent: 3600 });
    addStaff(s, 'ops', 'Mei');
    addStaff(s, 'ops', 'Ravi', { officeId: 'o9' });
    addTask(s, 'booking');
    addTask(s, 'booking', { officeId: 'o9' });
    addTask(s, 'arrival', { officeId: 'o9' });
    const view = mount(s);
    expect(column('Operations').querySelectorAll('li.task')).toHaveLength(1);
    expect(within(staffRow(column('Operations'))).getByRole('button', { name: /^Mei/ })).toBeInTheDocument();
    view.unmount();

    mount(s, vi.fn(), { officeId: 'o9' });
    const ops = column('Operations');
    expect(ops.querySelectorAll('li.task')).toHaveLength(2);
    expect(within(staffRow(ops)).getByRole('button', { name: /^Ravi/ })).toBeInTheDocument();
    expect(within(staffRow(ops)).queryByRole('button', { name: /^Mei/ })).not.toBeInTheDocument();
    // The owner works in the home office, so every column here offers Work here, and Sales is empty.
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      expect(within(staffRow(column(name))).getByRole('button', { name: 'Work here' })).toBeInTheDocument();
    }
    expect(within(column('Sales')).getByText('Nobody works here yet. Hire someone, or move yourself here.')).toBeInTheDocument();
  });

  it('each department header has a Hire button that posts for that department', () => {
    const { onHire } = mount(game());
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      const hire = within(column(name)).getByRole('button', { name: 'Hire · $800' });
      expect(hire).toHaveClass('btn', 'btn-small');
      expect(hire.closest('.tip')).toHaveClass('dept-hire');
      // Last in the group at the tools row's end, so the row's left side can change without moving it.
      expect(hire.closest('.dept-tools')?.lastElementChild?.lastElementChild).toBe(hire.closest('.tip'));
    }
    fireEvent.click(within(column('Accounting')).getByRole('button', { name: 'Hire · $800' }));
    expect(onHire).toHaveBeenCalledWith('accounting');
    expect(within(column('Accounting')).getByRole('button', { name: 'Hire · $800' })).toHaveAttribute('data-hire-dept', 'accounting');
  });

  it("the Hire button's tooltip is one line naming the department, the candidates and the keys, without the cost", () => {
    mount(game());
    const hire = within(column('Operations')).getByRole('button', { name: 'Hire · $800' });
    expect(hire).toHaveAttribute('aria-keyshortcuts', 'Shift+O');
    const tip = document.getElementById(hire.getAttribute('aria-describedby')!.split(' ').at(-1)!)!;
    expect(tip.querySelector('.tooltip-label')).toHaveTextContent(
      `Post a job ad for Operations: ${B.hiring.candidatesPerRoll} candidates (⇧O, or H when you work here)`,
    );
    expect(tip.querySelector('.tooltip-hint')).toBeNull();
    expect(tip).not.toHaveTextContent('$');
  });

  it("a refused job ad shows its reason under that department's header", () => {
    const view = mount(game(), vi.fn(), { hireError: { officeId: 'o1', dept: 'ops', reason: 'error.cannotAfford' } });
    const alert = within(column('Operations')).getByRole('alert');
    expect(alert).toHaveTextContent("You can't afford that.");
    expect(alert.closest('.dept-head')).not.toBeNull();
    for (const name of ['Sales', 'Accounting']) expect(within(column(name)).queryByRole('alert')).not.toBeInTheDocument();
    view.unmount();

    // Another office's refusal isn't shown here.
    mount(game(), vi.fn(), { hireError: { officeId: 'o9', dept: 'ops', reason: 'error.cannotAfford' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('the Hire buttons are off while a hiring session is open', () => {
    const s = game();
    s.hiring = { officeId: 'o1', dept: 'sales', candidates: [], hired: [], rollSize: 3 };
    mount(s);
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      expect(within(column(name)).getByRole('button', { name: 'Hire · $800' })).toBeDisabled();
    }
  });

  describe('double-click or double-tap on a column moves the owner there', () => {
    function mountColumns(s: GameState) {
      const onWorkHere = vi.fn();
      render(
        <I18nProvider lang="en">
          <DepartmentBoard state={s} officeId="o1" onHire={vi.fn()} onWorkHere={onWorkHere} onLetGo={vi.fn()} />
        </I18nProvider>,
      );
      return onWorkHere;
    }
    afterEach(() => {
      vi.useRealTimers();
    });

    it('a mouse double-click anywhere in another column', () => {
      const onWorkHere = mountColumns(game());
      const heading = screen.getByRole('heading', { name: 'Operations' });
      fireEvent.click(heading, { detail: 1 });
      expect(onWorkHere).not.toHaveBeenCalled();
      fireEvent.click(heading, { detail: 2 });
      expect(onWorkHere).toHaveBeenCalledExactlyOnceWith('ops');
    });

    it('two quick taps (each reported as a single click), but not two slow ones', () => {
      vi.useFakeTimers();
      const onWorkHere = mountColumns(game());
      const empty = within(screen.getByRole('region', { name: 'Accounting' })).getByText(/^Nobody works here yet/);
      fireEvent.click(empty, { detail: 1 });
      vi.advanceTimersByTime(500);
      fireEvent.click(empty, { detail: 1 });
      expect(onWorkHere).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      fireEvent.click(empty, { detail: 1 });
      expect(onWorkHere).toHaveBeenCalledExactlyOnceWith('accounting');
    });

    it("does nothing in the owner's own column, so their open tasks stay theirs", () => {
      const onWorkHere = mountColumns(game());
      const heading = screen.getByRole('heading', { name: 'Sales' });
      fireEvent.click(heading, { detail: 1 });
      fireEvent.click(heading, { detail: 2 });
      expect(onWorkHere).not.toHaveBeenCalled();
    });

    it("a double on a staff member's stats card is not the column's", () => {
      const s = game();
      s.employees.push({ ...s.employees[0], id: 'e8', dept: 'ops', isOwner: false, name: 'Ada', salary: 2000 });
      const onWorkHere = mountColumns(s);
      const ops = screen.getByRole('region', { name: 'Operations' });
      fireEvent.click(within(ops).getByRole('button', { name: /^Ada,/ }));
      const salary = within(ops).getByText('Salary');
      fireEvent.click(salary, { detail: 1 });
      fireEvent.click(salary, { detail: 2 });
      expect(onWorkHere).not.toHaveBeenCalled();
    });

    it('keyboard clicks and clicks on the column\'s own buttons are not a double', () => {
      const onWorkHere = mountColumns(game());
      const ops = screen.getByRole('region', { name: 'Operations' });
      fireEvent.click(ops, { detail: 0 });
      fireEvent.click(ops, { detail: 0 });
      expect(onWorkHere).not.toHaveBeenCalled();
      // Each press of Work here moves the owner once; the pair adds no third move.
      const button = within(ops).getByRole('button', { name: 'Work here' });
      fireEvent.click(button, { detail: 1 });
      fireEvent.click(button, { detail: 2 });
      expect(onWorkHere).toHaveBeenCalledTimes(2);
    });
  });

  it('counts, badges, progress, due labels and staff loads use tabular figures', () => {
    const s = game();
    s.day = 20;
    addTask(s, 'booking', { deadline: 18 });
    addTask(s, 'booking', { deadline: 30, progress: 1.5 });
    mount(s);
    const ops = column('Operations');
    expect(within(ops).getByText('1 late')).toHaveClass('num');
    expect(within(ops).getByText('2', { selector: '.dept-queue b' })).toHaveClass('num');
    expect(within(ops).getByText('1.5 / 2.0')).toHaveClass('num');
    expect(within(ops).getByText('due in 10d')).toHaveClass('num');
    expect(within(ops).getByText('overdue')).toHaveClass('num');
    const load = within(column('Sales')).getByText(`0/${B.owner.capacity}`);
    expect(load).toHaveClass('chip-load');
    expect(load).toHaveClass('num');
  });

  it('progress reserves its widest width; short labels and counts hug their text', () => {
    const s = game();
    s.day = 20;
    addTask(s, 'booking', { deadline: 18 });
    addTask(s, 'booking', { deadline: 30, progress: 1.5 });
    mount(s);
    const ops = column('Operations');
    // Progress changes all the time, so it keeps a box; always one decimal: 0 → 0.1 → 1.0 keeps its characters.
    expect(within(ops).getByText('1.5 / 2.0')).toHaveClass('num', 'num-progress');
    expect(within(ops).getByText('0.0 / 2.0')).toHaveClass('num', 'num-progress');
    // Badges and labels change now and then: same-width digits, but no reserved box.
    const hugs = [
      within(ops).getByText('1 late'),
      within(ops).getByText('2', { selector: '.dept-queue b' }),
      within(ops).getByText('due in 10d'),
      within(ops).getByText('overdue'),
      within(column('Sales')).getByText(`0/${B.owner.capacity}`),
    ];
    for (const el of hugs) {
      expect(el).toHaveClass('num');
      expect([...el.classList].filter((c) => c.startsWith('num-'))).toEqual([]);
    }
  });

  it('a column with overdue tasks shows "{n} late"; none hides the badge', () => {
    const s = game();
    s.day = 20;
    addTask(s, 'booking', { deadline: 18 });
    addTask(s, 'arrival', { deadline: 19 });
    addTask(s, 'booking', { deadline: 20 }); // due today is not late yet
    addTask(s, 'quote', { deadline: 25 });
    mount(s);

    const late = within(column('Operations')).getByText('2 late');
    expect(late).toHaveClass('dept-late');
    expect(within(column('Sales')).queryByText(/late$/)).not.toBeInTheDocument();
    expect(within(column('Accounting')).queryByText(/late$/)).not.toBeInTheDocument();
  });

  it('staff sit in one compact row per column, one chip per person', () => {
    const s = game();
    addStaff(s, 'sales', 'Bramwell Oakes');
    addStaff(s, 'sales', 'Tilda Quenby');
    addStaff(s, 'ops', 'Orrin Vale');
    mount(s);

    expect(within(staffRow(column('Sales'))).getAllByRole('button')).toHaveLength(3);
    // Work here, then Orrin; an empty department's row holds only Work here.
    expect(within(staffRow(column('Operations'))).getAllByRole('button')).toHaveLength(2);
    expect(within(staffRow(column('Accounting'))).getAllByRole('button')).toHaveLength(1);
    // Names live in the tooltip and the stats card, not on the chip itself.
    const chip = within(staffRow(column('Operations'))).getByRole('button', { name: /^Orrin Vale/ });
    expect(chip).toHaveAttribute('title', 'Orrin Vale');
    expect(chip).toHaveTextContent('0/2');
  });

  it('a full staff row shows two lines of chips and a "+N" chip instead of scrolling', () => {
    const s = game();
    for (let i = 0; i < 12; i++) addStaff(s, 'sales', `Seller ${i + 1}`);
    mount(s);
    const row = staffRow(column('Sales'));
    expect(row).not.toHaveClass('scroll');
    // With no layout to measure, the row assumes a 272 px line: two lines hold 6 chips and the "+N".
    const more = within(row).getByRole('button', { name: 'Show all 13 staff' });
    expect(more).toHaveTextContent('+7');
    expect(within(row).getAllByRole('button')).toHaveLength(7);

    fireEvent.click(more);
    const list = screen.getByRole('dialog', { name: 'Sales staff' });
    expect(list.contains(document.activeElement)).toBe(true);
    // One entry per person (each card's win-chance breakdown is a list of its own inside it).
    const items = [...list.querySelectorAll<HTMLElement>(':scope > ul > li')];
    expect(items).toHaveLength(13);
    expect(within(items[0]).getByRole('heading', { name: 'You' })).toBeInTheDocument();
    expect(within(items[12]).getByRole('heading', { name: 'Seller 12' })).toBeInTheDocument();
    expect(within(items[12]).getByText('Salary').nextElementSibling).toHaveTextContent('/ mo');

    fireEvent.keyDown(list, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(more);
  });

  it.each([
    ['below the row when there is room', 300, { top: '346px', bottom: 'auto' }],
    ['above the row when it sits at the bottom of a short window', 700, { top: 'auto', bottom: '74px' }],
  ])("a person's stats card opens %s, inside the window", (_where, rowTop, vertical) => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      // The card is measured where it's placed: 200 px of stats.
      const r = this.matches('ul.staff')
        ? { top: rowTop, bottom: rowTop + 40, left: 30, width: 272 }
        : this.matches('.staff-pop')
          ? { top: 0, bottom: 200, left: 30, width: 272 }
          : { top: 0, bottom: 0, left: 0, width: 0 };
      return { ...r, right: r.left + r.width, height: r.bottom - r.top, x: r.left, y: r.top, toJSON: () => r } as DOMRect;
    });
    try {
      expect(window.innerHeight).toBe(768);
      mount(game());
      fireEvent.click(within(staffRow(column('Sales'))).getByRole('button', { name: /^You/ }));
      const card = document.querySelector<HTMLElement>('.staff-pop')!;
      expect(card).toHaveTextContent('Speed');
      expect(card.style.position).toBe('fixed');
      expect(card.style.left).toBe('30px');
      // As wide as the row lets it be, up to 280 px for the stats' sources.
      expect(card.style.width).toBe('272px');
      expect({ top: card.style.top, bottom: card.style.bottom }).toEqual(vertical);
    } finally {
      rect.mockRestore();
    }
  });

  it('a row that fits shows every chip and no "+N"', () => {
    const s = game();
    for (let i = 0; i < 5; i++) addStaff(s, 'ops', `Op ${i + 1}`);
    mount(s);
    const row = staffRow(column('Operations'));
    expect(within(row).getAllByRole('button', { name: /^Op / })).toHaveLength(5);
    expect(within(row).queryByRole('button', { name: /^Show all/ })).not.toBeInTheDocument();
  });

  it("clicking the owner's chip shows their stats; Escape closes and returns focus", () => {
    mount(game());
    const chip = within(staffRow(column('Sales'))).getByRole('button', { name: /^You,/ });
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-expanded', 'true');

    const card = document.getElementById(chip.getAttribute('aria-controls')!)!;
    expect(within(card).getByRole('heading', { name: 'You' })).toBeInTheDocument();
    const value = (label: string) => within(card).getByText(label).nextElementSibling?.textContent;
    expect(value('Speed')).toBe('1.2 / day');
    expect(value('Capacity')).toBe(`${B.owner.capacity} tasks`);
    expect(value('Win rate')).toBe('45%');
    expect(value('Salary')).toBe('No salary');

    fireEvent.keyDown(chip, { key: 'Escape' });
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: 'You' })).not.toBeInTheDocument();
    expect(document.activeElement).toBe(chip);
  });

  it("a hired operator's stats show salary and no win rate", () => {
    const s = game();
    addStaff(s, 'ops', 'Orrin Vale', { speed: 0.9, capacity: 4, salary: 2600 });
    mount(s);
    const chip = within(staffRow(column('Operations'))).getByRole('button', { name: /^Orrin Vale/ });
    fireEvent.click(chip);
    const card = document.getElementById(chip.getAttribute('aria-controls')!)!;
    const value = (label: string) => within(card).getByText(label).nextElementSibling?.textContent;
    expect(within(card).getByRole('heading', { name: 'Orrin Vale' })).toBeInTheDocument();
    expect(value('Speed')).toBe('0.9 / day');
    expect(value('Capacity')).toBe('4 tasks');
    expect(value('Salary')).toBe('$2,600 / mo');
    expect(within(card).queryByText('Win rate')).not.toBeInTheDocument();

    fireEvent.click(chip);
    expect(chip).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('DepartmentBoard: header upgrades', () => {
  const upgradesButton = (dept: string) => within(column(dept)).queryByRole('button', { name: `${dept} upgrades` });

  it('the Accounting header offers the printer and reminder letters, the Ops header the wall calendar', () => {
    const s = game();
    s.cash = 100_000;
    const onBuyUpgrade = vi.fn(() => ({ ok: true }) as const);
    mount(s, vi.fn(), { onBuyUpgrade });

    fireEvent.click(upgradesButton('Accounting')!);
    expect(upgradesButton('Accounting')).toHaveAttribute('aria-expanded', 'true');
    const pop = screen.getByRole('dialog', { name: 'Accounting upgrades' });
    const names = [...pop.querySelectorAll('.up-title')].map((n) => n.textContent);
    expect(names).toEqual(['Printer that never jams', 'Payment reminder letters']);
    expect(pop).toHaveTextContent('Accounting +8% faster');
    const invoiceFee = B.penalties.invoiceLateFee;
    expect(pop).toHaveTextContent(`Late-invoice fee $${invoiceFee} → $${invoiceFee + B.upgrades.reminderLetters.lateFeeAdd}`);
    fireEvent.click(within(pop).getAllByRole('button', { name: 'Buy' })[1]);
    expect(onBuyUpgrade).toHaveBeenCalledWith('reminderLetters', 'o1');
    // Escape closes it, back on its button.
    fireEvent.keyDown(pop, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(upgradesButton('Accounting'));

    fireEvent.click(upgradesButton('Operations')!);
    const ops = screen.getByRole('dialog', { name: 'Operations upgrades' });
    expect([...ops.querySelectorAll('.up-title')].map((n) => n.textContent)).toEqual(['Cut-off wall calendar']);
    const bookingFee = B.penalties.opsMissFee;
    expect(ops).toHaveTextContent(`Late-booking fee $${bookingFee} → $${bookingFee + B.upgrades.wallCalendar.lateFeeAdd}`);
    // A click elsewhere closes it.
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a header item bought in this office shows "Bought ✓" in the same place as its Buy', () => {
    const s = game();
    s.upgrades.push({ upgradeId: 'printer', officeId: 'o1', level: 1, startDay: 0, endDay: null });
    mount(s, vi.fn(), { onBuyUpgrade: vi.fn() });
    fireEvent.click(upgradesButton('Accounting')!);
    const printer = screen.getByText('Printer that never jams').closest('li')!;
    expect(within(printer).queryByRole('button', { name: 'Buy' })).not.toBeInTheDocument();
    const bought = within(printer).getByText('Bought ✓');
    // The stand-in takes the Buy button's classes, so it has its size.
    expect(bought).toHaveClass('btn', 'btn-small', 'is-bought');
  });

  it('the Sales header offers quote templates, headsets, the shared inbox and sales training', () => {
    const s = game();
    s.cash = 100_000;
    const onBuyUpgrade = vi.fn(() => ({ ok: true }) as const);
    mount(s, vi.fn(), { onBuyUpgrade });
    fireEvent.click(upgradesButton('Sales')!);
    const pop = screen.getByRole('dialog', { name: 'Sales upgrades' });
    const rows = [...pop.querySelectorAll('li.up-item')].map((li) => [
      li.querySelector('.up-title')!.textContent,
      li.querySelector('.up-effect')!.textContent,
      li.querySelector('.up-cost')!.textContent,
    ]);
    expect(rows).toEqual([
      ['Quote templates', 'Each quote needs 20% less work', '$2,500'],
      ['Headsets', 'Sales +8% faster', '$1,200'],
      ['Shared sales inbox', 'Quote deadline +1 d', '$1,000 + $150 / mo'],
      ['Sales training', 'Win chance +3 points', '$3,000 + $200 / mo'],
    ]);
    fireEvent.click(within(pop).getAllByRole('button', { name: 'Buy' })[3]);
    expect(onBuyUpgrade).toHaveBeenCalledWith('salesTraining', 'o1');
  });

  it("a popover that would open past the screen's left edge opens to the right of its button instead", () => {
    const s = game();
    mount(s, vi.fn(), { onBuyUpgrade: vi.fn() });
    // Under its button's right end (180 px from the screen's left edge), a 300 px popover would start 120 px off screen.
    let anchorRight = 180;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const right = this.classList.contains('dept-ups') ? anchorRight : 340;
      return { left: right - 300, right, top: 0, bottom: 30, width: 300, height: 300 } as DOMRect;
    });
    fireEvent.click(upgradesButton('Sales')!);
    expect(screen.getByRole('dialog', { name: 'Sales upgrades' })).toHaveClass('ups-pop', 'is-start');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    anchorRight = 700;
    fireEvent.click(upgradesButton('Operations')!);
    expect(screen.getByRole('dialog', { name: 'Operations upgrades' })).not.toHaveClass('is-start');
    rect.mockRestore();
    expect(css).toMatch(/\.ups-pop\.is-start \{[^}]*left: 0;[^}]*right: auto;/);
  });

  it("on a window wider than the screen, a popover that would start past the screen's left edge opens to the right of its button", () => {
    // A 1920 px window: the screen is 1280 px wide in its middle, from 320 to 1600, and clips there. The Sales
    // button's right end is at 538, so a 300 px list under it would start at 238, 82 px outside the screen.
    const button = { top: 553, bottom: 578, left: 468, right: 538, width: 70, height: 25 } as DOMRect;
    const list = { width: 300, height: 380 };
    const screenBox = { left: 320, top: 0, right: 1600, bottom: 1080 };
    expect(popoverPlace(button, list, screenBox).start).toBe(true);
    // The window alone would have had room for it.
    expect(popoverPlace(button, list, { ...screenBox, left: 0, right: 1920 }).start).toBe(false);
    // The Operations button, one column over, has room inside the screen.
    expect(popoverPlace({ ...button, left: 782, right: 852 } as DOMRect, list, screenBox).start).toBe(false);
  });

  it('the room a popover has is the window cut down by every ancestor that clips', () => {
    const outer = document.createElement('div');
    const inner = document.createElement('div');
    const el = document.createElement('span');
    // jsdom's computed style doesn't spread the `overflow` shorthand, so the two sides are set one by one.
    outer.style.overflowX = 'hidden';
    outer.style.overflowY = 'hidden';
    inner.style.overflowY = 'auto';
    outer.append(inner);
    inner.append(el);
    document.body.append(outer);
    outer.getBoundingClientRect = () => ({ left: 320, top: 0, right: 1600, bottom: 1080 }) as DOMRect;
    inner.getBoundingClientRect = () => ({ left: 300, top: 400, right: 700, bottom: 2000 }) as DOMRect;
    const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1920);
    const height = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(1080);
    try {
      // `inner` clips up and down only, so its sides don't count; `outer` clips all round.
      expect(visibleBox(el)).toEqual({ left: 320, top: 400, right: 1600, bottom: 1080 });
      outer.style.overflowX = 'visible';
      expect(visibleBox(el)).toEqual({ left: 0, top: 400, right: 1920, bottom: 1080 });
    } finally {
      width.mockRestore();
      height.mockRestore();
      outer.remove();
    }
  });

  it('a popover with too little room under its button opens above it, and one with room on neither side scrolls', () => {
    // The Sales button, low on the screen: its top at 553 px, its bottom at 578 px, the list 300 px wide.
    const button = { top: 553, bottom: 578, left: 140, right: 440, width: 300, height: 25 } as DOMRect;
    const list = (height: number) => ({ width: 300, height });
    const win = (height: number) => ({ left: 0, top: 0, right: 1280, bottom: height });
    // Room under it: stays under its button.
    expect(popoverPlace(button, list(380), win(1080))).toEqual({ start: false, up: false, maxHeight: undefined });
    // A 720 px window has 128 px under it and 539 px above: opens above it, whole.
    expect(popoverPlace(button, list(380), win(720))).toEqual({ start: false, up: true, maxHeight: undefined });
    // A list taller than either side opens on the roomier side, as tall as that room, and scrolls.
    expect(popoverPlace(button, list(700), win(720))).toEqual({ start: false, up: true, maxHeight: 539 });
    const high = { ...button, top: 100, bottom: 125 } as DOMRect;
    expect(popoverPlace(high, list(700), win(720))).toEqual({ start: false, up: false, maxHeight: 581 });
    // The room above counts from where the screen starts showing, not from the window's top.
    expect(popoverPlace(button, list(700), { left: 0, top: 100, right: 1280, bottom: 720 })).toEqual({ start: false, up: true, maxHeight: 439 });
    expect(css).toMatch(/\.ups-pop\.is-up \{[^}]*top: auto;[^}]*bottom: calc\(100% \+ 6px\);/);
    expect(css).toMatch(/\.ups-pop\.is-capped \{[^}]*overflow-y: auto;/);
  });

  it('an open popover is placed again when the window is resized or something scrolls its button', () => {
    const s = game();
    mount(s, vi.fn(), { onBuyUpgrade: vi.fn() });
    let anchorTop = 553;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('ups-pop')) return { width: 300, height: 380 } as DOMRect;
      return { top: anchorTop, bottom: anchorTop + 25, left: 140, right: 440, width: 300, height: 25 } as DOMRect;
    });
    const windowHeight = window.innerHeight;
    window.innerHeight = 1080;
    try {
      fireEvent.click(upgradesButton('Sales')!);
      const pop = screen.getByRole('dialog', { name: 'Sales upgrades' });
      expect(pop).not.toHaveClass('is-up');
      // The window gets shorter: no room under the button any more.
      window.innerHeight = 720;
      fireEvent(window, new Event('resize'));
      expect(pop).toHaveClass('is-up');
      expect(pop).not.toHaveClass('is-capped');
      // A short window whose page scrolls: the button moves up, leaving the list too little room above it.
      window.innerHeight = 450;
      anchorTop = 60;
      fireEvent.scroll(document.documentElement);
      expect(pop).not.toHaveClass('is-up');
      expect(pop).toHaveClass('is-capped');
      expect(pop.style.maxHeight).toBe(`${450 - 8 - (85 + 6)}px`);
      // Closed, it stops listening.
      const removed = vi.spyOn(window, 'removeEventListener');
      fireEvent.keyDown(pop, { key: 'Escape' });
      expect(removed.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(['resize', 'scroll']));
      removed.mockRestore();
    } finally {
      rect.mockRestore();
      window.innerHeight = windowHeight;
    }
  });

  it('the Hire button keeps its x position with header upgrades shown', () => {
    const s = game();
    mount(s, vi.fn(), { onBuyUpgrade: vi.fn() });
    for (const dept of ['Sales', 'Operations', 'Accounting']) {
      const tools = column(dept).querySelector('.dept-tools')!;
      const group = tools.lastElementChild!;
      // Upgrades and Hire are one group at the row's right end, Hire last, so Hire sits at the same spot
      // in every column, with or without an Upgrades button on its left.
      expect(group).toHaveClass('dept-act');
      expect(group.lastElementChild).toHaveClass('dept-hire');
      expect(group.children).toHaveLength(2);
    }
    // The popover floats over the board, so opening it moves nothing.
    fireEvent.click(upgradesButton('Operations')!);
    expect(column('Operations').querySelector('.dept-act')!.lastElementChild).toHaveClass('dept-hire');
    expect(css).toMatch(/\.dept-act \{[^}]*margin-left: auto;/);
    expect(css).toMatch(/\.ups-pop \{[^}]*position: absolute;/);
  });

  it("the Hire tooltip counts the recruiter's extra candidate", () => {
    const s = game();
    s.upgrades.push({ upgradeId: 'recruiter', officeId: null, level: 1, startDay: 0, endDay: null });
    mount(s);
    const hire = within(column('Sales')).getByRole('button', { name: /^Hire/ });
    const tip = document.getElementById(hire.getAttribute('aria-describedby')!.split(' ').at(-1)!)!;
    expect(tip).toHaveTextContent('Post a job ad for Sales: 4 candidates');
  });
});

describe('DepartmentBoard as tabs (phone)', () => {
  function mountTabs(s: GameState) {
    return render(
      <I18nProvider lang="en">
        <DepartmentBoard state={s} officeId="o1" onHire={vi.fn()} onWorkHere={vi.fn()} onLetGo={vi.fn()} layout="tabs" />
      </I18nProvider>,
    );
  }
  const tabs = () => within(screen.getByRole('tablist', { name: 'Departments' })).getAllByRole('tab');

  it('shows three department tabs with task counts, and late counts only when there are some', () => {
    const s = game();
    s.day = 20;
    addTask(s, 'quote', { deadline: 25 });
    addTask(s, 'booking', { deadline: 18 });
    addTask(s, 'arrival', { deadline: 19 });
    addTask(s, 'booking', { deadline: 30 });
    mountTabs(s);
    expect(tabs().map((tab) => tab.querySelector('.dept-tab-counts')?.textContent)).toEqual(['1 task', '3 tasks2 late', '0 tasks']);
    for (const text of ['2 late', '3 tasks']) {
      const count = within(tabs()[1]).getByText(text);
      expect(count).toHaveClass('num');
      expect([...count.classList].filter((c) => c.startsWith('num-'))).toEqual([]);
    }
  });

  it('each tab shows how many staff work there, the owner included', () => {
    const s = game();
    const hire = (dept: DeptKey, id: string): Employee => ({ ...s.employees[0], id, dept, isOwner: false, name: id, salary: 2000 });
    s.employees.push(hire('ops', 'e8'), hire('ops', 'e9'));
    mountTabs(s);
    expect(tabs().map((tab) => tab.querySelector('.dept-tab-staff')?.textContent)).toEqual([
      '11 staff',
      '22 staff',
      '00 staff',
    ]);
    // The visible figure is a plain tabular number; the words are for screen readers.
    const shown = tabs()[1].querySelector('.dept-tab-staff .num')!;
    expect(shown).toHaveTextContent('2');
    expect(shown).toHaveAttribute('aria-hidden', 'true');
    expect(within(tabs()[1]).getByText('2 staff')).toHaveClass('sr-only');
  });

  it.each([
    ['zh-Hant', '1 位員工'],
    ['zh-Hans', '1 位员工'],
  ] as const)('the staff count is translated (%s)', (lang, text) => {
    render(
      <I18nProvider lang={lang}>
        <DepartmentBoard state={game()} officeId="o1" onHire={vi.fn()} onWorkHere={vi.fn()} onLetGo={vi.fn()} layout="tabs" />
      </I18nProvider>,
    );
    expect(within(screen.getAllByRole('tab')[0]).getByText(text)).toHaveClass('sr-only');
  });

  it("opens on the owner's department and shows only that column", () => {
    const s = game();
    s.employees[0].dept = 'ops';
    mountTabs(s);
    expect(tabs()[1]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Operations' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sales' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Accounting' })).not.toBeInTheDocument();
  });

  it('selecting a tab shows that column; arrow keys move between tabs', () => {
    mountTabs(game());
    fireEvent.click(tabs()[1]);
    expect(screen.getByRole('region', { name: 'Operations' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Sales' })).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel', { name: /^Operations/ })).toBeInTheDocument();

    fireEvent.keyDown(tabs()[1], { key: 'ArrowRight' });
    expect(tabs()[2]).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(tabs()[2]);
    fireEvent.keyDown(tabs()[2], { key: 'ArrowRight' });
    expect(tabs()[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(tabs()[0], { key: 'ArrowLeft' });
    expect(tabs()[2]).toHaveAttribute('aria-selected', 'true');
    expect(tabs().map((tab) => tab.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
  });

  it('a double-tap on a tab selects it and moves the owner there; Enter twice only selects', () => {
    const onWorkHere = vi.fn();
    render(
      <I18nProvider lang="en">
        <DepartmentBoard state={game()} officeId="o1" onHire={vi.fn()} onWorkHere={onWorkHere} onLetGo={vi.fn()} layout="tabs" />
      </I18nProvider>,
    );
    fireEvent.click(tabs()[2], { detail: 0 });
    fireEvent.click(tabs()[2], { detail: 0 });
    expect(tabs()[2]).toHaveAttribute('aria-selected', 'true');
    expect(onWorkHere).not.toHaveBeenCalled();

    fireEvent.click(tabs()[1], { detail: 1 });
    expect(tabs()[1]).toHaveAttribute('aria-selected', 'true');
    expect(onWorkHere).not.toHaveBeenCalled();
    fireEvent.click(tabs()[1], { detail: 1 });
    expect(onWorkHere).toHaveBeenCalledExactlyOnceWith('ops');

    // The owner's own tab: nothing to do.
    fireEvent.click(tabs()[0], { detail: 1 });
    fireEvent.click(tabs()[0], { detail: 2 });
    expect(onWorkHere).toHaveBeenCalledTimes(1);
  });

  it('taps on two different tabs are not a double', () => {
    const onWorkHere = vi.fn();
    render(
      <I18nProvider lang="en">
        <DepartmentBoard state={game()} officeId="o1" onHire={vi.fn()} onWorkHere={onWorkHere} onLetGo={vi.fn()} layout="tabs" />
      </I18nProvider>,
    );
    fireEvent.click(tabs()[1], { detail: 1 });
    fireEvent.click(tabs()[2], { detail: 1 });
    expect(onWorkHere).not.toHaveBeenCalled();
  });

  it('keeps the chosen tab when the owner moves', () => {
    const s = game();
    const view = mountTabs(s);
    fireEvent.click(tabs()[2]);
    const moved = structuredClone(s);
    moved.employees[0].dept = 'ops';
    view.rerender(
      <I18nProvider lang="en">
        <DepartmentBoard state={moved} officeId="o1" onHire={vi.fn()} onWorkHere={vi.fn()} onLetGo={vi.fn()} layout="tabs" />
      </I18nProvider>,
    );
    expect(tabs()[2]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('region', { name: 'Accounting' })).toBeInTheDocument();
  });
});

describe('DepartmentBoard: effects on the board', () => {
  /** `n` won shipments in Taipei, each with an unstarted booking: n active shipments for spreadsheet overhead. */
  function busy(s: GameState, n: number): void {
    for (let i = 0; i < n; i++) addTask(s, 'booking');
    for (const sh of s.shipments) sh.status = 'atSea';
  }

  /** Halfway from the free active-shipment count to the full one: half of the full overhead, +15%. */
  const halfway = B.overhead.free + (B.overhead.full - B.overhead.free) / 2;

  it('a chip shows the effective capacity and is full when cut below what the employee holds', () => {
    const s = game();
    const mei = addStaff(s, 'ops', 'Mei', { capacity: 3 });
    for (let i = 0; i < 3; i++) addTask(s, 'booking', { assigneeId: mei.id });
    // Kludgeport 2003 gives Ops more open tasks: room for more than the 3 she holds.
    s.subscriptions.push({ productId: 'legacyFms', startDay: 0, endDay: null, replaces: null });
    const view = mount(s);
    const chip = () => within(staffRow(column('Operations'))).getByRole('button', { name: /^Mei,/ });
    const withFms = 3 + B.software.products.legacyFms.capacityAdd;
    expect(chip()).toHaveAccessibleName(`Mei, 3 of ${withFms} tasks open`);
    expect(chip()).toHaveTextContent(`3/${withFms}`);
    expect(chip()).not.toHaveClass('is-full');
    view.unmount();

    // With no FMS and an open-plan office, Mei can keep 2 open, but she holds 3: shown as 3 of 2 and full, and
    // none of her tasks is dropped.
    s.subscriptions = [];
    s.upgrades.push({ upgradeId: 'openPlan', officeId: 'o1', level: 1, startDay: 0, endDay: null });
    mount(s);
    expect(chip()).toHaveAccessibleName('Mei, 3 of 2 tasks open');
    expect(chip()).toHaveTextContent('3/2');
    expect(chip()).toHaveClass('is-full');
    expect(s.tasks.filter((task) => task.assigneeId === mei.id)).toHaveLength(3);
  });

  it('the stats card lists each source of a changed speed', () => {
    const s = game();
    addStaff(s, 'ops', 'Mei', { speed: 1.2, capacity: 3, salary: 2600 });
    // GoFreight FMS and RMS bought today: each starts a 14-day cut-over on the departments it covers.
    s.subscriptions.push(
      { productId: 'gofreightFms', startDay: 0, endDay: null, replaces: null },
      { productId: 'gofreightRms', startDay: 0, endDay: null, replaces: null },
    );
    s.upgrades.push(
      { upgradeId: 'espresso', officeId: 'o1', level: 1, startDay: 0, endDay: null },
      { upgradeId: 'overtime', officeId: null, level: 1, startDay: 0, endDay: null },
      { upgradeId: 'officeEquipment', officeId: 'o1', level: 1, startDay: 0, endDay: null },
    );
    mount(s);
    const open = (dept: string, name: RegExp) => {
      fireEvent.click(within(staffRow(column(dept))).getByRole('button', { name }));
      return document.querySelector<HTMLElement>('.staff-pop')!;
    };
    const value = (card: HTMLElement, label: string) => within(card).getByText(label, { selector: 'dt' }).nextElementSibling!;
    const sources = (card: HTMLElement, label: string) =>
      [...value(card, label).nextElementSibling!.querySelectorAll('li')].map((li) => li.textContent);

    const mei = open('Operations', /^Mei,/);
    // 1.2 × 0.8 × 1.03 × 1.10 × 1.03 = 1.12
    expect(value(mei, 'Speed')).toHaveTextContent('1.1 / day');
    expect(sources(mei, 'Speed')).toEqual([
      '1.2 on their own',
      '−20% cut-over',
      '+3% Espresso machine',
      '+10% Overtime',
      '+3% Office equipment I',
    ]);
    const fmsAdd = B.software.products.gofreightFms.capacityAdd;
    expect(value(mei, 'Capacity')).toHaveTextContent(`${3 + fmsAdd} tasks`);
    expect(sources(mei, 'Capacity')).toEqual(['3 on their own', `+${fmsAdd} GoFreight FMS`]);
    // Overtime's pay shows as charged; salary has no sources list.
    expect(value(mei, 'Salary')).toHaveTextContent('$2,860 / mo');
    expect(value(mei, 'Salary').nextElementSibling).toBeNull();
    expect(within(staffRow(column('Operations'))).getByRole('button', { name: /^Mei,/ }))
      .toHaveTextContent(`0/${3 + fmsAdd}`);

    const owner = open('Sales', /^You,/);
    const rms = B.software.products.gofreightRms;
    // 1.2 × GoFreight RMS × the cut-over × 1.03 × 1.10 × 1.03.
    const ownerSpeed = 1.2 * rms.speedMul * B.software.cutover.speedMul * 1.03 * 1.1 * 1.03;
    expect(value(owner, 'Speed')).toHaveTextContent(`${ownerSpeed.toFixed(1)} / day`);
    expect(sources(owner, 'Speed')).toEqual([
      '1.2 on their own',
      `+${Math.round((rms.speedMul - 1) * 100)}% GoFreight RMS`,
      '−20% cut-over',
      '+3% Espresso machine',
      '+10% Overtime',
      '+3% Office equipment I',
    ]);
    // The owner's own win rate stays as hired; the win chance is what a quote of theirs wins at, by the game's rule:
    // 45% × 0.6 at rough rates = 27%, plus GoFreight RMS's points.
    const points = Math.round(rms.winBonus * 100);
    expect(value(owner, 'Win rate')).toHaveTextContent('45%');
    expect(value(owner, 'Win rate').nextElementSibling).toHaveTextContent('Win chance');
    expect(value(owner, 'Win chance')).toHaveTextContent(`${27 + points}%`);
    expect(sources(owner, 'Win chance')).toEqual(['45% win rate × 0.6 (rough rates)', `+${points} points GoFreight RMS`]);
    expect(winChance(s.employees[0], nextDayEffects(s), 'o1')).toBeCloseTo(0.27 + rms.winBonus, 12);
    // Nothing changes the owner's capacity, so it has no list.
    expect(value(owner, 'Capacity').nextElementSibling).toHaveTextContent('Win rate');
  });

  it("the card's win chance is clamped the way quotes are", () => {
    const s = game();
    // A weak seller: 5% × 0.6 = 3% at rough rates, raised to the 5% floor.
    const weak = addStaff(s, 'sales', 'Wren', { winRate: 0.05 });
    // A made-up star (no hire rolls this high): 170% × 0.6 = 102%, held to the 95% cap.
    const star = addStaff(s, 'sales', 'Stella', { winRate: 1.7 });
    mount(s);
    const card = (name: RegExp) => {
      fireEvent.click(within(staffRow(column('Sales'))).getByRole('button', { name }));
      return document.querySelector<HTMLElement>('.staff-pop')!;
    };
    const value = (el: HTMLElement, label: string) => within(el).getByText(label, { selector: 'dt' }).nextElementSibling!;
    const sources = (el: HTMLElement) => [...value(el, 'Win chance').nextElementSibling!.querySelectorAll('li')].map((li) => li.textContent);
    const fx = nextDayEffects(s);

    const low = card(/^Wren,/);
    expect(value(low, 'Win chance')).toHaveTextContent('5%');
    expect(sources(low)).toEqual(['5% win rate × 0.6 (rough rates)', 'raised to the 5% floor']);
    expect(winChance(weak, fx, 'o1')).toBe(0.05);

    const high = card(/^Stella,/);
    expect(value(high, 'Win chance')).toHaveTextContent('95%');
    expect(sources(high)).toEqual(['170% win rate × 0.6 (rough rates)', 'held to the 95% cap']);
    expect(winChance(star, fx, 'o1')).toBe(0.95);
  });

  it('the overhead tag shows the percentage and goes away with an FMS', () => {
    const s = game();
    busy(s, halfway);
    const view = mount(s);
    // +15% work on every task in the office.
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      expect(within(column(name)).getByText('Spreadsheet overhead +15%')).toHaveClass('fx-tag', 'is-overhead');
    }
    // Progress is measured against the effective workload, 2 × 1.15, on every row drawn.
    expect(within(column('Operations')).getAllByText('0.0 / 2.3')).toHaveLength(Math.min(halfway, TASK_ROWS));
    view.unmount();

    // Kludgeport 2003 bought today ends it from the next played day, with its cut-over on Ops only.
    s.subscriptions.push({ productId: 'legacyFms', startDay: s.day, endDay: null, replaces: null });
    mount(s);
    expect(screen.queryByText(/Spreadsheet overhead/)).not.toBeInTheDocument();
    expect(within(column('Operations')).getAllByText('0.0 / 2.0')).toHaveLength(Math.min(halfway, TASK_ROWS));
    expect(within(column('Operations')).getByText('Cut-over −20% · 14 d left')).toHaveClass('fx-tag', 'is-cutover');
    expect(within(column('Sales')).queryByText(/Cut-over/)).not.toBeInTheDocument();
  });

  const TIP = 'Every task in this office needs 15% more work while it runs on spreadsheets. Any FMS ends it.';

  it('with Software on screen the overhead tag is a button that opens it, its tooltip saying an FMS ends it', () => {
    const s = game();
    busy(s, halfway);
    const onOpenSoftware = vi.fn();
    mount(s, vi.fn(), { onOpenSoftware });
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      // The same pill and text, now a button, with the tooltip as its description.
      const tag = within(column(name)).getByRole('button', { name: 'Spreadsheet overhead +15%' });
      expect(tag).toHaveClass('fx-tag', 'is-overhead');
      expect(tag).toHaveAccessibleDescription(TIP);
      expect(tag.parentElement).toHaveClass('tip');
    }
    fireEvent.click(within(column('Operations')).getByRole('button', { name: 'Spreadsheet overhead +15%' }));
    expect(onOpenSoftware).toHaveBeenCalledTimes(1);
  });

  it('with Software not on screen yet the overhead tag stays a plain tag', () => {
    const s = game();
    busy(s, halfway);
    mount(s);
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      expect(within(column(name)).getByText('Spreadsheet overhead +15%').tagName).toBe('SPAN');
    }
    expect(screen.queryByRole('button', { name: /Spreadsheet overhead/ })).not.toBeInTheDocument();
  });

  it('below the noticeable overhead there is no tag, even with Software on screen', () => {
    const s = game();
    busy(s, B.overhead.free);
    mount(s, vi.fn(), { onOpenSoftware: vi.fn() });
    expect(screen.queryByText(/Spreadsheet overhead/)).not.toBeInTheDocument();
  });

  it.each([
    ['zh-Hant', '維護試算表的隱形成本 +15%'],
    ['zh-Hans', '维护电子表格的隐性成本 +15%'],
  ] as const)("the overhead tag uses the owner's term (%s)", (lang, text) => {
    const s = game();
    busy(s, halfway);
    render(
      <I18nProvider lang={lang}>
        <DepartmentBoard state={s} officeId="o1" onHire={vi.fn()} onWorkHere={vi.fn()} onLetGo={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.getAllByText(text)).toHaveLength(3);
  });

  it('the Hire button keeps its x position with an overhead tag shown', () => {
    const s = game();
    s.day = 20;
    busy(s, halfway);
    addTask(s, 'booking', { deadline: 18 });
    s.subscriptions.push({ productId: 'gofreightRms', startDay: s.day, endDay: null, replaces: null });
    mount(s, vi.fn(), { onBuyUpgrade: vi.fn() });
    for (const dept of ['Sales', 'Operations', 'Accounting']) {
      const head = column(dept).querySelector('.dept-head')!;
      const tools = head.querySelector('.dept-tools')!;
      // The tools row: the late badge on the left, then Upgrades and Hire as one group at the right end, Hire last.
      expect(tools.lastElementChild).toHaveClass('dept-act');
      expect(tools.lastElementChild!.lastElementChild).toHaveClass('dept-hire');
      // The tags take their own line under the tools row, never a place in it.
      const extras = head.querySelector<HTMLElement>('.dept-extras')!;
      expect(within(extras).getByText('Spreadsheet overhead +15%')).toBeInTheDocument();
      expect(tools.contains(extras)).toBe(false);
      expect(tools.compareDocumentPosition(extras) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(within(column('Operations')).getByText('1 late').parentElement).toHaveClass('dept-tools');
    expect(within(column('Sales')).getByText(/^Cut-over/).parentElement).toHaveClass('dept-extras');
    expect(css).toMatch(/\.dept-extras \{[^}]*flex-basis: 100%;/);
    expect(css).toMatch(/\.dept-act \{[^}]*margin-left: auto;/);
  });
});

describe('DepartmentBoard: market events', () => {
  it('an incident task shows its tag, the headline and the customer', () => {
    const s = game();
    addTask(s, 'incident', { what: { key: 'ev.pirates.head', params: { ship: 'Marigold Star', waters: 'aden' } } });
    addTask(s, 'booking');
    const view = mount(s);
    const ops = column('Operations');
    const tag = within(ops).getByText('Incident');
    expect(tag).toHaveClass('task-tag', 'is-incident');
    // The headline as the card read it, places in words, then the customer; the tag comes before the title.
    const title = tag.closest('.task-title')!;
    expect(title).toHaveTextContent(/^IncidentPirates board the Marigold Star in the Gulf of Aden — Glimfrondle Crafts$/);
    expect(title.firstElementChild).toBe(tag);
    // Only the incident carries it.
    expect(within(ops).getAllByText(/^Booking · /)[0].closest('.task-title')!.querySelector('.task-tag')).toBeNull();
    view.unmount();

    render(
      <I18nProvider lang="zh-Hant">
        <DepartmentBoard state={s} officeId="o1" onHire={vi.fn()} onWorkHere={vi.fn()} onLetGo={vi.fn()} />
      </I18nProvider>,
    );
    const zh = screen.getByText('異常');
    expect(zh).toHaveClass('task-tag', 'is-incident');
    expect(zh.closest('.task-title')).toHaveTextContent(/^異常海盜在亞丁灣登上 Marigold Star — Glimfrondle Crafts$/);
  });

  it("Operations carries the carrier tag with the days left, and other departments don't", () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
    s.cash = 10_000_000;
    s.day = 399;
    s.events!.schedule = [{ event: 'cyber', day: 400 }];
    // A second office: the attack is on the carrier, so every office's Operations waits.
    s.offices.push({ ...s.offices[0], id: 'o2', portId: 'RTM', regionId: PORTS.RTM.regionId });
    // Each holds as many tasks as they can, so new work waits in the queue and never takes their day.
    const capacity = B.effects.minCapacity;
    const mei = addStaff(s, 'ops', 'Mei', { speed: 1, capacity });
    const ana = addStaff(s, 'ops', 'Ana', { speed: 1, capacity });
    const hold = (kind: TaskKind, assigneeId: string) =>
      Array.from({ length: capacity }, () => addTask(s, kind, { workload: 50, minDuration: 1, deadline: 460, assigneeId }));
    const [held] = hold('booking', mei.id);
    const queued = addTask(s, 'booking', { workload: 50, deadline: 460, officeId: 'o2' });
    const [arrival] = hold('arrival', ana.id);

    /** The board's tag and booking looks for an office tonight, read from a copy so the board sees a new state. */
    const tonight = (officeId: string) => {
      const view = render(
        <I18nProvider lang="en">
          <DepartmentBoard state={structuredClone(s)} officeId={officeId} onHire={vi.fn()} onWorkHere={vi.fn()}
            onLetGo={vi.fn()} />
        </I18nProvider>,
      );
      const tag = within(column('Operations')).queryByText(/^Carrier systems down/);
      for (const other of ['Sales', 'Accounting']) {
        expect(within(column(other)).queryByText(/Carrier systems down/)).not.toBeInTheDocument();
      }
      const cards = [...column('Operations').querySelectorAll<HTMLElement>('.task')];
      const look = cards.map((li) => ({
        held: li.classList.contains('is-held'),
        // The title without its tag (an agent's booking carries one).
        kind: li.querySelector('.task-title')!.textContent!
          .slice(li.querySelector('.task-tag')?.textContent?.length ?? 0).split(' · ')[0],
        due: li.querySelector('.due')!.textContent,
        said: li.querySelector('.sr-only')?.textContent ?? null,
        faded: li.classList.contains('is-waiting'),
      }));
      if (tag) expect(tag).toHaveClass('fx-tag', 'is-carrier');
      if (tag) expect(tag.parentElement).toHaveClass('dept-extras');
      view.unmount();
      return { n: tag ? Number(/· (\d+) d left$/.exec(tag.textContent!)![1]) : 0, look };
    };

    let attack: MarketEvent | undefined;
    const seen: number[] = [];
    let before = { progress: held.progress, arrival: arrival.progress, left: held.deadline - s.day,
      queued: queued.deadline - s.day };
    // Each day from the one before the attack until two after it: play it, then look at the board that evening.
    for (let day = 399; day <= 410; day++) {
      if (day > 399) {
        stepDay(s);
        while (s.cards.length > 0) dismissCard(s);
      }
      attack ??= s.events!.live.find((ev) => ev.event === 'cyber');
      const here = tonight('o1');
      const there = tonight('o2');
      // The same in every office.
      expect(there.n).toBe(here.n);
      seen.push(here.n);
      // The tag counts the event's days as the ticker and the map do: its length on its first day, 1 on its last.
      const acting = attack !== undefined && attack.startDay <= s.day && s.day <= attack.endDay;
      expect(here.n).toBe(acting ? daysLeft(attack!, s.day) : 0);
      // Every booking looks held exactly while the tag shows, assigned or queued; an arrival never does.
      for (const look of [...here.look, ...there.look]) {
        expect(look.held).toBe(look.kind === 'Booking' && here.n > 0);
        // A screen reader is told, on the same days; a held card never takes the queue's fade.
        expect(look.said).toBe(look.held ? 'On hold: carrier systems down' : null);
        if (look.held) expect(look.faded).toBe(false);
      }
      // Mei's booking among them: a booking that comes in today may sort before it.
      expect(here.look.filter((l) => l.kind === 'Booking').map((l) => l.due)).toContain(`due in ${held.deadline - s.day}d`);

      if (day > 399) {
        // The tag shows on exactly the days the bookings stalled, the first and the last included.
        const stalled = held.progress === before.progress;
        expect(stalled).toBe(here.n > 0);
        // A stalled booking, assigned or queued, keeps its days left; otherwise a day goes by.
        expect(held.deadline - s.day).toBe(stalled ? before.left : before.left - 1);
        expect(queued.deadline - s.day).toBe(stalled ? before.queued : before.queued - 1);
        // Only bookings stall: the arrival moves on every day.
        expect(arrival.progress).toBeGreaterThan(before.arrival);
      }
      before = { progress: held.progress, arrival: arrival.progress, left: held.deadline - s.day,
        queued: queued.deadline - s.day };
    }
    // Announced and started on day 400; one fewer each evening down to 1 on its last day, and gone the day after.
    expect(attack).toBeDefined();
    const length = attack!.endDay - attack!.startDay + 1;
    expect(attack!.startDay).toBe(400);
    expect(length).toBeGreaterThanOrEqual(B.events.cyber.lasts[0]);
    expect(length).toBeLessThanOrEqual(B.events.cyber.lasts[1]);
    expect(seen).toEqual([0, ...Array.from({ length }, (_, i) => length - i), ...Array(11 - length).fill(0)]);
    // Held is greyed without fading any text: the page's background, a dashed muted edge, the muted title, a faded
    // bar. A due-soon pill stays red but still.
    const block = css.slice(css.indexOf('/* ===== Market events: the departments (M6)'));
    expect(block).toMatch(/\.task\.is-held,\n\.task\.is-held\.is-hot \{\n  background: var\(--bg\);\n  border: var\(--border\) dashed var\(--muted\);\n\}/);
    expect(block).toMatch(/\.task\.is-held \.task-title \{\n  color: var\(--muted\);\n\}/);
    expect(block).toMatch(/\.task\.is-held \.bar i \{\n  opacity: 0\.4;\n\}/);
    expect(block).toMatch(/\.task\.is-held \.due\.is-due \{\n  animation: none;\n\}/);
    // The only fade is the bar's.
    const ours = block.slice(0, block.indexOf('/* ===== First-time guidance'));
    expect([...ours.matchAll(/([^{}]+)\{[^}]*opacity/g)].map((m) => m[1].trim())).toEqual(['.task.is-held .bar i']);
    expect(css).toMatch(/\.fx-tag\.is-carrier \{[^}]*border: 1px dashed var\(--bad\);/);
  });

  it('two cyberattacks at once show one tag, with the larger count', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
    s.day = 402;
    const attack = (id: string, startDay: number, endDay: number, carrier: string): MarketEvent => ({
      id, event: 'cyber', announcedDay: startDay, startDay, endDay, turnDay: null, twist: null, gate: null,
      waters: null, portIds: [], shipmentIds: [], ship: null, carrier, form: 1, late: null,
      card: { head: { key: 'ev.cyber.name' }, body: { key: 'ev.cyber.name' }, you: { key: 'ev.cyber.name' } },
    });
    // One in its last two days, one just begun.
    const first = attack('ev1', 397, 403, 'Blue Gull Lines');
    const second = attack('ev2', 402, 407, 'Tidewick Lines');
    s.events!.live.push(first, second);
    const booking = addTask(s, 'booking');
    const soon = addTask(s, 'booking', { createdDay: s.day - 9, deadline: s.day + 1 });
    const arrival = addTask(s, 'arrival');
    mount(s);
    const card = (task: Task) =>
      [...column('Operations').querySelectorAll<HTMLElement>('.task')].find((li) =>
        li.querySelector('.task-title')!.textContent!.startsWith(`${task.kind === 'arrival' ? 'Arrival' : 'Booking'} · `) &&
        li.querySelector('.due')!.textContent === (task === soon ? 'due soon' : 'due in 5d'))!;
    // Held, queued or due soon alike; a due-soon pill keeps its red. A queued arrival keeps the queue's fade.
    for (const task of [booking, soon]) {
      expect(card(task)).toHaveClass('is-held');
      expect(card(task)).not.toHaveClass('is-waiting');
    }
    expect(card(soon)).toHaveClass('is-hot');
    expect(card(soon).querySelector('.due')).toHaveClass('is-due');
    expect(card(arrival)).toHaveClass('is-waiting');
    expect(card(arrival)).not.toHaveClass('is-held');
    const tags = within(column('Operations')).getAllByText(/^Carrier systems down/);
    expect(tags).toHaveLength(1);
    expect(daysLeft(first, s.day)).toBe(2);
    expect(daysLeft(second, s.day)).toBe(6);
    expect(tags[0]).toHaveTextContent('Carrier systems down · 6 d left');
  });

  it('an effect from an event is named for it wherever causes are listed', () => {
    const s = game();
    addStaff(s, 'sales', 'Mei', { speed: 1.2, capacity: 3, winRate: 0.45 });
    // Events act today on requests, margin and the bookings' progress, none of which a card lists; these stand in for
    // one acting on each lever the cards do list. A tariff has no known end, and nothing shows one.
    const effects: ActiveEffect[] = [
      { lever: 'speed', op: 'mul', amount: 1.3, source: { kind: 'event', event: 'peak' }, officeId: null,
        depts: DEPTS, untilDay: 459 },
      { lever: 'capacity', op: 'add', amount: 1, source: { kind: 'event', event: 'ecom' }, officeId: null,
        depts: DEPTS, untilDay: 519 },
      { lever: 'winChance', op: 'add', amount: -0.05, source: { kind: 'event', event: 'tariff' }, officeId: null,
        depts: DEPTS, untilDay: null },
    ];
    const fx = effectTable(s.day + 1, effects);
    const lines = (card: HTMLElement, label: string) =>
      [...within(card).getByText(label, { selector: 'dt' }).nextElementSibling!.nextElementSibling!.querySelectorAll('li')]
        .map((li) => li.textContent);
    const expectNamed = (card: HTMLElement) => {
      expect(lines(card, 'Speed')).toEqual(['1.2 on their own', '+30% Peak season']);
      expect(lines(card, 'Capacity')).toEqual(['3 on their own', '+1 E-commerce boom']);
      expect(lines(card, 'Win chance')).toEqual(['45% win rate × 0.6 (rough rates)', '−5 points Tariff']);
      // No end date anywhere, the tariff's included.
      expect(card).not.toHaveTextContent(/d left|day \d|until/i);
    };

    // A person's card.
    const view = mount(s, vi.fn(), { fx });
    fireEvent.click(within(staffRow(column('Sales'))).getByRole('button', { name: /^Mei,/ }));
    expectNamed(document.querySelector<HTMLElement>('.staff-pop')!);
    // The department headers tag only cut-overs, overhead and a carrier's attack, never these.
    for (const name of ['Sales', 'Operations', 'Accounting']) {
      expect(column(name).querySelector('.dept-extras')).toBeNull();
    }
    view.unmount();

    // The department's full list.
    for (let i = 0; i < 12; i++) addStaff(s, 'sales', `Seller ${i + 1}`, { speed: 1.2, capacity: 3, winRate: 0.45 });
    mount(s, vi.fn(), { fx });
    fireEvent.click(within(column('Sales')).getByRole('button', { name: /^Show all/ }));
    const list = screen.getByRole('dialog', { name: 'Sales staff' });
    const row = within(list).getByRole('heading', { name: 'Seller 12' }).closest('li')!;
    expectNamed(row);

    // In Chinese too.
    cleanup();
    render(
      <I18nProvider lang="zh-Hant">
        <DepartmentBoard state={s} fx={fx} officeId="o1" onHire={vi.fn()} onWorkHere={vi.fn()} onLetGo={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: /^Mei/ })[0]);
    const card = document.querySelector<HTMLElement>('.staff-pop')!;
    expect(card).toHaveTextContent('+30% 旺季');
    expect(card).toHaveTextContent('+1 電商熱潮');
    expect(card).toHaveTextContent('−5 個百分點 關稅');
  });
});
