import { B } from './balance';
import { growStaff, potentialOf } from './growth';
import { createGame } from './newGame';
import type { Employee, GameState, Task } from './types';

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
