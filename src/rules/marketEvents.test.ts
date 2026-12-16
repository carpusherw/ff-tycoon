import { B } from './balance';
import { drawSchedule, EVENT_IDS, FUN_EVENTS, type ScheduledEvent } from './marketEvents';

const E = B.events;
const SEEDS = Array.from({ length: 300 }, (_, i) => i + 1);
const schedules: [number, ScheduledEvent[]][] = SEEDS.map((seed) => [seed, drawSchedule(seed).schedule]);
const yearOf = (day: number) => Math.ceil(day / B.daysPerYear);

describe('drawSchedule', () => {
  it('no event before day 180 or in the last 30 days', () => {
    for (const [seed, schedule] of schedules) {
      expect(schedule.length, `seed ${seed}`).toBeGreaterThan(0);
      for (const { day } of schedule) {
        expect(day, `seed ${seed}`).toBeGreaterThanOrEqual(180);
        expect(day, `seed ${seed}`).toBeLessThanOrEqual(B.runDays - 30);
      }
    }
  });

  it('1 to 3 in the first half-year, then 3 to 5 a year', () => {
    for (const [seed, schedule] of schedules) {
      const firstHalf = schedule.filter((e) => e.day <= 360).length;
      expect(firstHalf, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(firstHalf, `seed ${seed}`).toBeLessThanOrEqual(3);
      for (let year = 2; year <= B.runDays / B.daysPerYear; year++) {
        const n = schedule.filter((e) => yearOf(e.day) === year).length;
        expect(n, `seed ${seed} year ${year}`).toBeGreaterThanOrEqual(3);
        expect(n, `seed ${seed} year ${year}`).toBeLessThanOrEqual(5);
      }
    }
  });

  it('announcements are at least 20 days apart, and 30 after pirates, who may wait 10 days for a ship', () => {
    for (const [seed, schedule] of schedules) {
      for (let i = 1; i < schedule.length; i++) {
        const gap = schedule[i].day - schedule[i - 1].day;
        expect(gap, `seed ${seed} slot ${i}`).toBeGreaterThanOrEqual(20);
        if (schedule[i - 1].event === 'pirates') expect(gap, `seed ${seed} slot ${i}`).toBeGreaterThanOrEqual(30);
      }
    }
  });

  it('pirates, who may wait 10 days for a ship, never reach into the last 30 days', () => {
    // About one run in a hundred draws pirates in its last slot, so this looks at more seeds than the others.
    const lastDay = B.runDays - E.quietEnd;
    for (let seed = 1; seed <= 2000; seed++) {
      for (const { event, day } of drawSchedule(seed).schedule) {
        if (event === 'pirates') expect(day + E.pirates.waitDays, `seed ${seed}`).toBeLessThanOrEqual(lastDay);
      }
    }
  });

  it('each real event but the pandemic comes up within 20% of their mean', () => {
    const counts = new Map<string, number>();
    for (const [, schedule] of schedules) {
      for (const { event } of schedule) counts.set(event, (counts.get(event) ?? 0) + 1);
    }
    const real = EVENT_IDS.filter((id) => !FUN_EVENTS.includes(id) && id !== 'pandemic');
    const mean = real.reduce((sum, id) => sum + (counts.get(id) ?? 0), 0) / real.length;
    for (const id of real) {
      expect(counts.get(id) ?? 0, id).toBeGreaterThanOrEqual(mean * 0.8);
      expect(counts.get(id) ?? 0, id).toBeLessThanOrEqual(mean * 1.2);
    }
  });

  it('the same event never returns within a year', () => {
    for (const [seed, schedule] of schedules) {
      const last = new Map<string, number>();
      for (const { event, day } of schedule) {
        const before = last.get(event);
        if (before !== undefined) expect(day - before, `seed ${seed} ${event}`).toBeGreaterThanOrEqual(360);
        last.set(event, day);
      }
    }
  });

  it('at most one pandemic, in years 3 to 8', () => {
    let runs = 0;
    for (const [seed, schedule] of schedules) {
      const pandemics = schedule.filter((e) => e.event === 'pandemic');
      expect(pandemics.length, `seed ${seed}`).toBeLessThanOrEqual(1);
      for (const { day } of pandemics) {
        expect(yearOf(day), `seed ${seed}`).toBeGreaterThanOrEqual(3);
        expect(yearOf(day), `seed ${seed}`).toBeLessThanOrEqual(8);
      }
      runs += pandemics.length;
    }
    // Most runs have one.
    expect(runs).toBeGreaterThan(SEEDS.length / 2);
  });

  it('about one event in ten is a fun one', () => {
    const all = schedules.flatMap(([, schedule]) => schedule);
    const share = all.filter((e) => FUN_EVENTS.includes(e.event)).length / all.length;
    expect(share).toBeGreaterThanOrEqual(0.07);
    expect(share).toBeLessThanOrEqual(0.13);
  });

  it('every event turns up', () => {
    const seen = new Set(schedules.flatMap(([, schedule]) => schedule.map((e) => e.event)));
    expect([...seen].sort()).toEqual([...EVENT_IDS].sort());
  });

  it('the same seed draws the same schedule', () => {
    expect(drawSchedule(42)).toEqual(drawSchedule(42));
    expect(drawSchedule(42).schedule).not.toEqual(drawSchedule(43).schedule);
  });

  it('draws the whole run, then drops what comes before `from`; its stream ends in the same place', () => {
    const whole = drawSchedule(7);
    const later = drawSchedule(7, 1000);
    expect(later.schedule).toEqual(whole.schedule.filter((e) => e.day >= 1000));
    expect(later.rngState).toBe(whole.rngState);
    expect(drawSchedule(7, E.firstDay)).toEqual(whole);
  });
});
