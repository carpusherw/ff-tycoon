import { B } from './balance';
import { applyRaises, growStaff, potentialOf } from './growth';
import { createGame } from './newGame';
import { stepDay } from './step';
import type { Employee, GameState, Task } from './types';
import { recordYearReport } from './yearReport';

describe('potential', () => {
  it('is a whole number of stars from 1 to 5', () => {
    for (let i = 0; i < 1000; i++) {
      const p = potentialOf(7, `e${i}`);
      expect(Number.isInteger(p)).toBe(true);
      expect(p).toBeGreaterThanOrEqual(1);
      expect(p).toBeLessThanOrEqual(5);
    }
  });

  it('is the same for the same seed and id', () => {
    for (const [seed, id] of [[1, 'e2'], [42, 'k17'], [-99, 'e3005']] as const) {
      expect(potentialOf(seed, id)).toBe(potentialOf(seed, id));
    }
  });

  it('changes with the seed, so two runs give the same id different potentials', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `k${i}`);
    const differ = ids.filter((id) => potentialOf(1, id) !== potentialOf(2, id));
    expect(differ.length).toBeGreaterThan(100);
  });

  it.each([1, 2, 12345])('over 10,000 ids lands within 2 points of each starting chance (seed %i)', (seed) => {
    const n = 10_000;
    const counts = [0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) counts[potentialOf(seed, `${i % 2 ? 'e' : 'k'}${i}`) - 1]++;
    B.growth.potentialChance.forEach((chance, i) => {
      expect(Math.abs(counts[i] / n - chance), `${i + 1} stars`).toBeLessThanOrEqual(0.02);
    });
  });
});

function growthGame(): GameState {
  return createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
}

let nextTask = 0;

function addTask(s: GameState, assigneeId: string | null, over: Partial<Task> = {}): Task {
  const task: Task = {
    id: `gt${nextTask++}`, kind: 'booking', officeId: s.offices[0].id, dept: 'ops', shipmentId: 'sh1', workload: 2,
    progress: 0, minDuration: 4, createdDay: 0, deadline: 10, assigneeId, late: false, what: null, ...over,
  };
  s.tasks.push(task);
  return task;
}

function addStaff(s: GameState, id: string, over: Partial<Employee> = {}): Employee {
  const e: Employee = {
    id, name: `Person ${id}`, officeId: s.offices[0].id, dept: 'ops', isOwner: false, salary: 3000, hiredDay: 0,
    speed: 1, capacity: 3, winRate: 0.4, potential: 5, stars: 0, workedDays: 0, starDay: null, hiredSalary: 3000,
    raiseStars: 0, ...over,
  };
  s.employees.push(e);
  return e;
}

/** Grows the staff for `days` days, each a day of its own. */
function growDays(s: GameState, days: number): void {
  for (let i = 0; i < days; i++) {
    s.day += 1;
    growStaff(s);
  }
}

const starLogs = (s: GameState) => s.log.filter((l) => l.msg.key === 'log.starEarned' || l.msg.key === 'log.starsEarned');

describe('worked days and stars', () => {
  it('earns the first star on the 120th worked day, not the 119th', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1');
    addTask(s, e.id);
    growDays(s, 119);
    expect(e.workedDays).toBe(119);
    expect(e.stars).toBe(0);
    expect(e.starDay).toBeNull();
    growDays(s, 1);
    expect(e.workedDays).toBe(120);
    expect(e.stars).toBe(1);
    expect(e.starDay).toBe(s.day);
  });

  it('counts no day without a task on the desk', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1');
    const task = addTask(s, e.id);
    growDays(s, 119);
    task.assigneeId = null;
    growDays(s, 30);
    expect(e.workedDays).toBe(119);
    expect(e.stars).toBe(0);
    task.assigneeId = e.id;
    growDays(s, 1);
    expect(e.stars).toBe(1);
  });

  it('counts a day with several tasks as one day', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1');
    addTask(s, e.id, { progress: 0.5 });
    addTask(s, e.id);
    addTask(s, e.id);
    growDays(s, 3);
    expect(e.workedDays).toBe(3);
  });

  it('earns the stars at 120, 300, 540, 840 and 1,200 worked days', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1');
    addTask(s, e.id);
    const starAt: number[] = [];
    for (let day = 1; day <= 1300; day++) {
      const before = e.stars;
      growDays(s, 1);
      if (e.stars > before) starAt.push(e.workedDays);
    }
    expect(starAt).toEqual([120, 300, 540, 840, 1200]);
    expect(e.stars).toBe(5);
    expect(e.starDay).toBe(1200);
  });

  it('stops at their potential', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { potential: 2 });
    addTask(s, e.id);
    growDays(s, 1300);
    expect(e.stars).toBe(2);
    expect(e.starDay).toBe(300);
    expect(e.speed).toBeCloseTo(1.16, 10);
    expect(e.workedDays).toBe(1300);
  });

  it('takes a salesperson hired at 1.2 speed, capacity 4 and 45% to 1.68, 6 and 55% over five stars', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { dept: 'sales', speed: 1.2, capacity: 4, winRate: 0.45 });
    addTask(s, e.id, { dept: 'sales' });
    const capacities: number[] = [];
    for (let star = 0; star < 5; star++) {
      while (e.stars === star) growDays(s, 1);
      capacities.push(e.capacity);
      expect(e.speed).toBeCloseTo(1.2 * (1 + 0.08 * e.stars), 10);
      expect(e.winRate).toBeCloseTo(0.45 + 0.02 * e.stars, 10);
    }
    // One more capacity at the first and the third star.
    expect(capacities).toEqual([5, 5, 6, 6, 6]);
    expect(e.speed).toBeCloseTo(1.68, 10);
    expect(e.capacity).toBe(6);
    expect(e.winRate).toBeCloseTo(0.55, 10);
  });

  it("doesn't move an Operations person's win rate", () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { dept: 'ops', winRate: 0.4 });
    addTask(s, e.id);
    growDays(s, 1200);
    expect(e.stars).toBe(5);
    expect(e.winRate).toBe(0.4);
    expect(e.speed).toBeCloseTo(1.4, 10);
  });

  it('never changes the owner', () => {
    const s = growthGame();
    const owner = s.employees.find((e) => e.isOwner)!;
    // Even with stars to earn, the owner doesn't grow.
    owner.potential = 5;
    const before = { ...owner };
    addTask(s, owner.id, { dept: owner.dept });
    growDays(s, 1300);
    expect(owner).toEqual(before);
    expect(starLogs(s)).toEqual([]);
  });

  it('logs one line per person who earned a star, up to three in a day', () => {
    const s = growthGame();
    const people = ['e1', 'e2', 'e3'].map((id) => addStaff(s, id, { workedDays: 119 }));
    addStaff(s, 'idle', { workedDays: 119 });
    addStaff(s, 'full', { workedDays: 400, stars: 1, potential: 1 });
    for (const e of people) addTask(s, e.id);
    addTask(s, 'full');
    growDays(s, 1);
    expect(starLogs(s).map((l) => l.msg).sort((a, b) => String(a.params!.name).localeCompare(String(b.params!.name))))
      .toEqual(people.map((e) => ({ key: 'log.starEarned', params: { name: e.name, n: 1, max: 5 } })));
    expect(starLogs(s).every((l) => l.tone === 'good' && l.day === s.day)).toBe(true);
  });

  it('says how many stars of their potential in the line', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { workedDays: 299, stars: 1, potential: 3 });
    addTask(s, e.id);
    growDays(s, 1);
    expect(starLogs(s).map((l) => l.msg)).toEqual([{ key: 'log.starEarned', params: { name: e.name, n: 2, max: 3 } }]);
  });

  it('logs one shared line when four people in the company earn a star on one day', () => {
    const s = growthGame();
    const second = { ...s.offices[0], id: 'o-second' };
    s.offices.push(second);
    // Two in each office: the line is counted for the whole company.
    const people = ['e1', 'e2', 'e3', 'e4'].map((id, i) =>
      addStaff(s, id, { workedDays: 119, officeId: i < 2 ? s.offices[0].id : second.id }));
    for (const e of people) addTask(s, e.id, { officeId: e.officeId });
    growDays(s, 1);
    expect(people.every((e) => e.stars === 1)).toBe(true);
    expect(starLogs(s)).toEqual([{ day: s.day, tone: 'good', msg: { key: 'log.starsEarned', params: { count: 4 } } }]);
  });

  it('gives each of 300 people with 600 tasks between them exactly one worked day', () => {
    const s = growthGame();
    const people = Array.from({ length: 300 }, (_, i) => addStaff(s, `p${i}`));
    for (let i = 0; i < 600; i++) addTask(s, people[i % 300].id);
    // And some on nobody's desk yet.
    for (let i = 0; i < 50; i++) addTask(s, null);
    growDays(s, 1);
    expect(people.every((e) => e.workedDays === 1)).toBe(true);
  });
});

/** Ends year 1 the way the day loop does: its report first, then the raises. */
function endYear(s: GameState): void {
  s.day = B.daysPerYear;
  recordYearReport(s);
  applyRaises(s);
}

const raiseLogs = (s: GameState) => s.log.filter((l) => l.msg.key === 'log.raises');

describe('raises', () => {
  it('gives 2% to someone who earned no star that year', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { salary: 3000, stars: 1, raiseStars: 1 });
    endYear(s);
    expect(e.salary).toBe(3060);
  });

  it('gives 14% to someone who earned two stars that year, and 2% the next year', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { salary: 3000, stars: 2, raiseStars: 0 });
    endYear(s);
    expect(e.salary).toBe(3420);
    expect(e.raiseStars).toBe(2);

    s.day = 2 * B.daysPerYear;
    recordYearReport(s);
    applyRaises(s);
    // 3,420 × 1.02 = 3,488.4.
    expect(e.salary).toBe(3488);
    expect(e.raiseStars).toBe(2);
  });

  it('counts only the stars earned since the last year end', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { salary: 4000, stars: 3, raiseStars: 2 });
    endYear(s);
    expect(e.salary).toBe(4320);
    expect(e.raiseStars).toBe(3);
  });

  it('raises someone hired that year too', () => {
    const s = growthGame();
    const e = addStaff(s, 'e1', { salary: 2500, hiredDay: 300, hiredSalary: 2500 });
    endYear(s);
    expect(e.salary).toBe(2550);
  });

  it('never changes the owner or what anyone was hired at', () => {
    const s = growthGame();
    const owner = { ...s.employees[0] };
    const e = addStaff(s, 'e1', { salary: 3000, stars: 1, hiredSalary: 2800 });
    endYear(s);
    expect(s.employees[0]).toEqual(owner);
    expect(e.hiredSalary).toBe(2800);
  });

  it("fills the year's report with the monthly total and the biggest raise, and logs the same", () => {
    const s = growthGame();
    const second = { ...s.offices[0], id: 'o-second' };
    s.offices.push(second);
    addStaff(s, 'e1', { name: 'Nora Quill', salary: 3000 });
    addStaff(s, 'e2', { name: 'Ivo Brandt', salary: 2000, stars: 2, officeId: second.id });
    addStaff(s, 'e3', { name: 'Tess Arlen', salary: 5000 });
    const cash = s.cash;
    endYear(s);
    // 60 + 280 + 100.
    const raises = { total: 440, topName: 'Ivo Brandt', topOfficeId: second.id, topAmount: 280 };
    expect(s.yearReports).toHaveLength(1);
    expect(s.yearReports[0].raises).toEqual(raises);
    expect(raiseLogs(s)).toEqual([
      {
        day: B.daysPerYear, tone: 'info',
        msg: { key: 'log.raises', params: { total: 440, name: 'Ivo Brandt', amount: 280 } },
      },
    ]);
    // A raise is paid from the next month end: nothing leaves the cash now.
    expect(s.cash).toBe(cash);
  });

  it('names the first by id when two raises are the same', () => {
    const s = growthGame();
    addStaff(s, 'e7', { name: 'Later Hire', salary: 3000 });
    addStaff(s, 'e3', { name: 'Earlier Hire', salary: 3000 });
    endYear(s);
    expect(s.yearReports[0].raises).toMatchObject({ topName: 'Earlier Hire', topAmount: 60 });
  });

  it('records no raises and logs nothing for the owner alone', () => {
    const s = growthGame();
    endYear(s);
    expect(s.yearReports[0].raises).toBeNull();
    expect(raiseLogs(s)).toEqual([]);
  });
});

describe('raises in the day loop', () => {
  /** A game with one hire who can't earn a star, and cash enough to play on. */
  function loopGame(): { s: GameState; e: Employee } {
    const s = growthGame();
    s.cash = 1_000_000;
    s.yearStart.cash = s.cash;
    const e = addStaff(s, 'e-hire', { name: 'Nora Quill', salary: 3000, potential: 0 });
    return { s, e };
  }

  it("raises on a year's last day and logs it after the year end's line", () => {
    const { s, e } = loopGame();
    while (s.day < B.daysPerYear) stepDay(s);
    expect(e.salary).toBe(3060);
    expect(s.yearReports[0].raises).toEqual({
      total: 60, topName: 'Nora Quill', topOfficeId: e.officeId, topAmount: 60,
    });
    // The log is newest first: the raises come right after the year end's line.
    const today = s.log.filter((l) => l.day === s.day).map((l) => l.msg.key);
    expect(today.indexOf('log.raises')).toBe(today.indexOf('log.yearEnd') - 1);
    expect(raiseLogs(s)).toHaveLength(1);
  });

  it('gives no raise when the year\'s last month end bankrupts the company', () => {
    const { s, e } = loopGame();
    while (s.day < B.daysPerYear - 1) stepDay(s);
    s.offices[0].rent = 100_000_000;
    stepDay(s);
    expect(s.ended).toEqual({ reason: 'bankrupt', day: B.daysPerYear });
    expect(e.salary).toBe(3000);
    expect(e.raiseStars).toBe(0);
    expect(s.yearReports[0].raises).toBeNull();
    expect(raiseLogs(s)).toEqual([]);
  });

  it('gives no raise at the last year end, on day 3,600', () => {
    const { s, e } = loopGame();
    s.day = B.runDays - 1;
    stepDay(s);
    expect(s.ended).toEqual({ reason: 'completed', day: B.runDays });
    expect(e.salary).toBe(3000);
    expect(s.yearReports.at(-1)!.raises).toBeNull();
    expect(raiseLogs(s)).toEqual([]);
  });

  it('records no raises for the owner alone', () => {
    const s = growthGame();
    s.cash = 1_000_000;
    while (s.day < B.daysPerYear) stepDay(s);
    expect(s.ended).toBeNull();
    expect(s.yearReports[0].raises).toBeNull();
    expect(raiseLogs(s)).toEqual([]);
  });
});
