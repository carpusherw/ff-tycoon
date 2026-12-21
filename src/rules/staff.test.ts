import { B } from './balance';
import { foldEffects, nextDayEffects, rerollCostOf, rollSizeOf } from './effects';
import { potentialOf } from './growth';
import { createGame } from './newGame';
import { PERSON_NAMES } from './personNames';
import { nextFloat } from './rng';
import { cancelHiring, hireCandidate, hiringSlots, moveOwner, rerollCandidates, rollCandidate, startHiring } from './staff';
import { DEPTS, type Candidate, type DeptKey, type GameState, type Task } from './types';
import { COUNTRIES, REGIONS } from './world';

function newGame(): GameState {
  return createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
}

/** Mean position of each rolled stat within its range, as the brief defines quality. */
function quality(c: Candidate, dept: DeptKey, skillMult: number): number {
  const [sMin, sMax] = B.hiring.speed;
  const [cMin, cMax] = B.hiring.capacity[dept];
  const parts = [(c.speed / skillMult - sMin) / (sMax - sMin), (c.capacity - cMin) / (cMax - cMin)];
  if (dept === 'sales') {
    const [wMin, wMax] = B.hiring.winRate;
    parts.push((c.winRate / skillMult - wMin) / (wMax - wMin));
  }
  return parts.reduce((a, b) => a + b, 0) / parts.length;
}

describe('gacha hiring', () => {
  it('a job ad costs 800 and rolls 3 candidates', () => {
    const s = newGame();
    const before = s.cash;

    expect(startHiring(s, nextDayEffects(s), 'o1', 'ops')).toEqual({ ok: true });

    expect(s.cash).toBe(before - 800);
    expect(s.hiring).not.toBeNull();
    expect(s.hiring!.officeId).toBe('o1');
    expect(s.hiring!.dept).toBe('ops');
    expect(s.hiring!.candidates).toHaveLength(3);
    expect(new Set(s.hiring!.candidates.map((c) => c.candidateId)).size).toBe(3);
  });

  it("can't post a job ad without the cash", () => {
    const s = newGame();
    s.cash = 500;

    expect(startHiring(s, nextDayEffects(s), 'o1', 'ops')).toEqual({ ok: false, reason: 'error.cannotAfford' });

    expect(s.cash).toBe(500);
    expect(s.hiring).toBeNull();
  });

  it('a second job ad while a session is open is refused and charges nothing', () => {
    const s = newGame();
    expect(startHiring(s, nextDayEffects(s), 'o1', 'ops')).toEqual({ ok: true });
    const cash = s.cash;
    const session = s.hiring;

    expect(startHiring(s, nextDayEffects(s), 'o1', 'sales')).toEqual({ ok: false, reason: 'error.hiringOpen' });

    expect(s.cash).toBe(cash);
    expect(s.hiring).toBe(session);
  });

  it("candidate ids have a prefix of their own, apart from customers' c", () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    for (const c of s.hiring!.candidates) expect(c.candidateId).toMatch(/^k\d+$/);
  });

  it('re-roll costs 400 and replaces all candidates', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    const oldIds = s.hiring!.candidates.map((c) => c.candidateId);
    const before = s.cash;

    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: true });

    expect(s.cash).toBe(before - 400);
    expect(s.hiring!.dept).toBe('sales');
    expect(s.hiring!.candidates).toHaveLength(3);
    for (const c of s.hiring!.candidates) expect(oldIds).not.toContain(c.candidateId);
  });

  it('re-roll is refused without the cash', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    const candidates = s.hiring!.candidates;
    s.cash = 300;

    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: false, reason: 'error.cannotAfford' });

    expect(s.cash).toBe(300);
    expect(s.hiring!.candidates).toBe(candidates);
  });

  it("can't re-roll without a hiring session", () => {
    const s = newGame();
    const before = s.cash;

    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: false, reason: 'error.noHiring' });
    expect(s.cash).toBe(before);
  });

  it('hiring adds the employee and keeps the session open with the other candidates', () => {
    const s = newGame();
    s.day = 12;
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    const [first, pick, third] = s.hiring!.candidates;
    const pickId = pick.candidateId;

    expect(hireCandidate(s, pickId)).toEqual({ ok: true });

    expect(s.employees).toHaveLength(2);
    const hired = s.employees[1];
    expect(hired.id).toMatch(/^e\d+$/);
    expect(hired).toMatchObject({
      name: pick.name,
      officeId: 'o1',
      dept: 'sales',
      isOwner: false,
      salary: pick.salary,
      hiredDay: 12,
      speed: pick.speed,
      capacity: pick.capacity,
      winRate: pick.winRate,
    });
    // They bring their potential and have earned nothing yet; their pay is remembered as hired.
    expect(hired).toMatchObject({
      potential: pick.potential,
      stars: 0,
      workedDays: 0,
      starDay: null,
      hiredSalary: pick.salary,
      raiseStars: 0,
    });
    expect(s.hiring).not.toBeNull();
    expect(s.hiring!.candidates).toEqual([first, third]);
    expect(s.log[0].msg.key).toBe('log.hired');
    expect(s.log[0].msg.params).toEqual({ name: pick.name });
  });

  it('a hire marks its slot, so the roll keeps its order in the session', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    const [a, b, c] = s.hiring!.candidates;
    expect(s.hiring!.hired).toEqual([]);
    expect(hiringSlots(s.hiring!)).toEqual([
      { kind: 'open', candidate: a },
      { kind: 'open', candidate: b },
      { kind: 'open', candidate: c },
    ]);

    hireCandidate(s, b.candidateId);
    const bId = s.employees.at(-1)!.id;
    expect(s.hiring!.hired).toEqual([{ slot: 1, name: b.name, employeeId: bId }]);
    expect(hiringSlots(s.hiring!)).toEqual([
      { kind: 'open', candidate: a },
      { kind: 'hired', name: b.name, employeeId: bId },
      { kind: 'open', candidate: c },
    ]);

    hireCandidate(s, a.candidateId);
    expect(hiringSlots(s.hiring!).map((x) => x.kind)).toEqual(['hired', 'hired', 'open']);
    expect(s.hiring!.hired.map((h) => h.slot).sort()).toEqual([0, 1]);

    rerollCandidates(s, nextDayEffects(s));
    expect(s.hiring!.hired).toEqual([]);
    expect(hiringSlots(s.hiring!).map((x) => x.kind)).toEqual(['open', 'open', 'open']);
  });

  it('hiringSlots never hands out a missing candidate, even for an inconsistent session', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    const [a, b] = s.hiring!.candidates;
    const broken = [
      // More hired places than the roll leaves room for: the iterator would run out.
      { ...s.hiring!, candidates: [a, b], hired: [{ slot: 0, name: 'X', employeeId: 'e1' }, { slot: 1, name: 'Y', employeeId: 'e1' }] },
      // A slot outside the roll: its candidate would be pushed off the end.
      { ...s.hiring!, candidates: [a, b], hired: [{ slot: 5, name: 'X', employeeId: 'e1' }] },
      // Duplicate slots.
      { ...s.hiring!, candidates: [a], hired: [{ slot: 0, name: 'X', employeeId: 'e1' }, { slot: 0, name: 'Y', employeeId: 'e1' }] },
    ];
    for (const session of broken) {
      const slots = hiringSlots(session);
      const open = slots.flatMap((x) => (x.kind === 'open' ? [x.candidate] : []));
      expect(open.every((c) => c !== undefined)).toBe(true);
      // Every candidate still on offer can be hired, exactly once.
      expect(open).toEqual(session.candidates);
    }
  });

  it('two hires from one roll add two employees for a single job-ad fee', () => {
    const s = newGame();
    const before = s.cash;
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    const [a, b] = s.hiring!.candidates;

    expect(hireCandidate(s, a.candidateId)).toEqual({ ok: true });
    expect(hireCandidate(s, b.candidateId)).toEqual({ ok: true });

    expect(s.employees.map((e) => e.name).slice(1)).toEqual([a.name, b.name]);
    expect(s.employees.slice(1).every((e) => e.dept === 'ops' && e.officeId === 'o1')).toBe(true);
    expect(s.cash).toBe(before - B.hiring.jobAdCost);
    expect(s.hiring!.candidates).toHaveLength(1);
  });

  it('hiring the last remaining candidate keeps the session open with every slot hired', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'accounting');
    for (const c of [...s.hiring!.candidates]) {
      expect(hireCandidate(s, c.candidateId)).toEqual({ ok: true });
    }

    expect(s.employees).toHaveLength(1 + B.hiring.candidatesPerRoll);
    expect(s.hiring).not.toBeNull();
    expect(s.hiring!.candidates).toEqual([]);
    expect(hiringSlots(s.hiring!).map((x) => x.kind)).toEqual(['hired', 'hired', 'hired']);

    // Re-roll still works at its usual cost and refills every slot; only cancelling ends the session.
    const cash = s.cash;
    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: true });
    expect(s.cash).toBe(cash - B.hiring.rerollCost);
    expect(hiringSlots(s.hiring!).map((x) => x.kind)).toEqual(['open', 'open', 'open']);
    cancelHiring(s);
    expect(s.hiring).toBeNull();
  });

  it("a hired candidate can't be hired twice", () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    const id = s.hiring!.candidates[0].candidateId;
    hireCandidate(s, id);

    expect(hireCandidate(s, id)).toEqual({ ok: false, reason: 'error.noCandidate' });
    expect(s.employees).toHaveLength(2);
  });

  it('re-roll after a hire gives a full fresh set', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    hireCandidate(s, s.hiring!.candidates[0].candidateId);
    const leftIds = s.hiring!.candidates.map((c) => c.candidateId);
    const before = s.cash;

    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: true });

    expect(s.cash).toBe(before - B.hiring.rerollCost);
    expect(s.hiring!.candidates).toHaveLength(B.hiring.candidatesPerRoll);
    for (const c of s.hiring!.candidates) expect(leftIds).not.toContain(c.candidateId);
  });

  it("hiring without a session or with an unknown candidate doesn't add anyone", () => {
    const s = newGame();
    expect(hireCandidate(s, 'c999')).toEqual({ ok: false, reason: 'error.noHiring' });

    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    expect(hireCandidate(s, 'c999')).toEqual({ ok: false, reason: 'error.noCandidate' });
    expect(s.employees).toHaveLength(1);
    expect(s.hiring).not.toBeNull();
  });

  it('cancelling closes the session without a refund', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    const cash = s.cash;

    cancelHiring(s);

    expect(s.hiring).toBeNull();
    expect(s.cash).toBe(cash);
  });

  it('cancelling after a hire closes the session and keeps the hire', () => {
    const s = newGame();
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    hireCandidate(s, s.hiring!.candidates[0].candidateId);

    cancelHiring(s);

    expect(s.hiring).toBeNull();
    expect(s.employees).toHaveLength(2);
  });

  // TW has skillMult 1; SG (1.1) checks the pool scaling. Capacity is an integer range
  // that skillMult doesn't scale.
  it.each(['TW', 'SG'])('candidate stats stay in range (%s pool)', (regionId) => {
    const s = newGame();
    s.offices[0].regionId = regionId;
    const { skillMult, salaryMult } = COUNTRIES[REGIONS[regionId].country].pool;
    const [sMin, sMax] = B.hiring.speed;
    const [wMin, wMax] = B.hiring.winRate;

    for (const dept of DEPTS) {
      const [cMin, cMax] = B.hiring.capacity[dept];
      const base = B.hiring.baseSalary[dept] * salaryMult;
      for (let i = 0; i < 500; i++) {
        const c = rollCandidate(s, 'o1', dept);
        expect(c.speed).toBeGreaterThanOrEqual(sMin * skillMult);
        expect(c.speed).toBeLessThanOrEqual(sMax * skillMult);
        expect(Number.isInteger(c.capacity)).toBe(true);
        expect(c.capacity).toBeGreaterThanOrEqual(cMin);
        expect(c.capacity).toBeLessThanOrEqual(cMax);
        if (dept === 'sales') {
          expect(c.winRate).toBeGreaterThanOrEqual(wMin * skillMult);
          expect(c.winRate).toBeLessThanOrEqual(wMax * skillMult);
        } else {
          expect(c.winRate).toBe(0);
        }
        // Day 0: no yearly rise yet; potential adds up to 5 × 2%.
        expect(c.salary).toBeGreaterThanOrEqual(Math.round(base * 0.75 * (1 + B.growth.potentialSalary)));
        expect(c.salary).toBeLessThanOrEqual(Math.round(base * 1.25 * (1 + 5 * B.growth.potentialSalary)));
      }
    }
  });

  it('better candidates ask for more', () => {
    const s = newGame();
    const rolls = Array.from({ length: 500 }, () => rollCandidate(s, 'o1', 'sales'))
      .map((c) => ({ q: quality(c, 'sales', 1), salary: c.salary }))
      .sort((a, b) => a.q - b.q);
    const mean = (xs: { salary: number }[]) => xs.reduce((a, x) => a + x.salary, 0) / xs.length;

    expect(mean(rolls.slice(-50))).toBeGreaterThan(mean(rolls.slice(0, 50)));
  });

  it("a candidate's potential is the fixed rule's for their id, apart from their stats", () => {
    const s = newGame();
    const rolls = Array.from({ length: 300 }, () => rollCandidate(s, 'o1', 'ops'));
    for (const c of rolls) expect(c.potential).toBe(potentialOf(s.seed, c.candidateId));
    expect(new Set(rolls.map((c) => c.potential))).toEqual(new Set([1, 2, 3, 4, 5]));
  });

  it.each([0, 359, 360, 800, 3599])(
    'the asking salary is the stats-based ask, 2%% more a star of potential and 2%% more a year (day %i)',
    (day) => {
      const s = newGame();
      s.day = day;
      const years = Math.floor(day / B.daysPerYear);
      for (const dept of DEPTS) {
        for (let i = 0; i < 50; i++) {
          const c = rollCandidate(s, 'o1', dept);
          const ask = B.hiring.baseSalary[dept] * (0.75 + 0.5 * quality(c, dept, 1));
          const raw = ask * (1 + B.growth.potentialSalary * c.potential) * (1 + B.growth.askingPerYear) ** years;
          expect(Math.abs(c.salary - raw)).toBeLessThanOrEqual(0.5 + 1e-6);
          expect(Number.isInteger(c.salary)).toBe(true);
        }
      }
    },
  );

  it.each(DEPTS)('rolling a %s candidate draws from the main random stream exactly as before', (dept) => {
    const s = newGame();
    const replay = { rngState: s.rngState };
    const nextId = s.nextId;
    const id = rollCandidate(s, 'o1', dept).candidateId;
    // Speed, capacity, the win rate for Sales, and the name: the potential takes nothing from it.
    for (let i = 0; i < (dept === 'sales' ? 4 : 3); i++) nextFloat(replay);
    expect(s.rngState).toBe(replay.rngState);
    expect(id).toBe(`k${nextId}`);
    expect(s.nextId).toBe(nextId + 1);
  });

  it('the recruiter rolls 4 candidates and the session remembers it', () => {
    const s = newGame();
    s.upgrades.push({ upgradeId: 'recruiter', officeId: null, level: 1, startDay: 0, endDay: null });
    expect(rollSizeOf(nextDayEffects(s))).toBe(4);
    expect(startHiring(s, nextDayEffects(s), 'o1', 'ops')).toEqual({ ok: true });
    expect(s.hiring!.candidates).toHaveLength(4);
    expect(s.hiring!.rollSize).toBe(4);
    expect(hireCandidate(s, s.hiring!.candidates[1].candidateId)).toEqual({ ok: true });
    expect(hiringSlots(s.hiring!).map((x) => x.kind)).toEqual(['open', 'hired', 'open', 'open']);

    // Without the recruiter, the next roll is back to 3.
    s.upgrades = [];
    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: true });
    expect(s.hiring!.candidates).toHaveLength(3);
    expect(s.hiring!.rollSize).toBe(3);
  });

  it('the job board makes a re-roll cost 200', () => {
    const s = newGame();
    s.upgrades.push({ upgradeId: 'jobBoard', officeId: null, level: 1, startDay: 0, endDay: null });
    expect(rerollCostOf(nextDayEffects(s))).toBe(200);
    expect(rerollCostOf(foldEffects(newGame(), 1))).toBe(B.hiring.rerollCost);
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    s.cash = 200;
    const hiring = s.yearTotals.hiring;
    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: true });
    expect(s.cash).toBe(0);
    expect(s.yearTotals.hiring).toBe(hiring + 200);
    s.cash = 199;
    expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: false, reason: 'error.cannotAfford' });
    expect(s.cash).toBe(199);
  });
});

describe('candidate names', () => {
  /** Puts people with these names to work in the office, as if they had been hired there. */
  function employ(s: GameState, officeId: string, names: readonly string[]): void {
    const owner = s.employees[0];
    names.forEach((name, i) =>
      s.employees.push({ ...owner, id: `e-staff-${officeId}-${i}`, name, officeId, dept: 'ops', isOwner: false }),
    );
  }
  const namesOfRoll = (s: GameState) => s.hiring!.candidates.map((c) => c.name);

  it("a candidate gets a name from the office's own country", () => {
    const s = newGame();
    s.offices.push({ id: 'o9', portId: 'DXB', regionId: 'AE', rent: 0 }, { id: 'o8', portId: 'LCH', regionId: 'TH', rent: 0 });
    for (let i = 0; i < 50; i++) {
      expect(PERSON_NAMES.TW).toContain(rollCandidate(s, 'o1', 'ops').name);
      expect(PERSON_NAMES.AE).toContain(rollCandidate(s, 'o9', 'sales').name);
      expect(PERSON_NAMES.TH).toContain(rollCandidate(s, 'o8', 'accounting').name);
    }
  });

  it('a name takes one random draw, as before, so every other roll of the game stays the same', () => {
    const s = newGame();
    const replay = { rngState: s.rngState };
    rollCandidate(s, 'o1', 'ops');
    // Speed, capacity and the name.
    for (let i = 0; i < 3; i++) nextFloat(replay);
    expect(s.rngState).toBe(replay.rngState);
  });

  it("a roll never repeats a name, nor the name of anyone working in the office, while names are left", () => {
    const s = newGame();
    s.cash = 1e9;
    for (let round = 0; round < 60; round++) {
      if (round % 3 === 0) {
        cancelHiring(s);
        expect(startHiring(s, nextDayEffects(s), 'o1', DEPTS[round % DEPTS.length])).toEqual({ ok: true });
      } else {
        expect(rerollCandidates(s, nextDayEffects(s))).toEqual({ ok: true });
      }
      const names = namesOfRoll(s);
      const working = new Set(s.employees.filter((e) => e.officeId === 'o1').map((e) => e.name));
      expect(new Set(names).size).toBe(names.length);
      expect(names.filter((n) => working.has(n))).toEqual([]);
      // Hire two of each roll, so the office fills up as the rounds go on.
      for (const c of s.hiring!.candidates.slice(0, 2)) expect(hireCandidate(s, c.candidateId)).toEqual({ ok: true });
    }
    expect(s.employees.filter((e) => e.officeId === 'o1')).toHaveLength(121);
  });

  it('with only three names left, the roll is exactly those three', () => {
    const s = newGame();
    const left = PERSON_NAMES.TW.slice(-3);
    employ(s, 'o1', PERSON_NAMES.TW.slice(0, -3));
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    expect(namesOfRoll(s).sort()).toEqual([...left].sort());
  });

  it('the hired ones of the open roll are skipped by its re-roll', () => {
    const s = newGame();
    const left = PERSON_NAMES.TW.slice(-4);
    employ(s, 'o1', PERSON_NAMES.TW.slice(0, -4));
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    const hired = s.hiring!.candidates[0];
    hireCandidate(s, hired.candidateId);
    rerollCandidates(s, nextDayEffects(s));
    expect(namesOfRoll(s).sort()).toEqual(left.filter((n) => n !== hired.name).sort());
  });

  it("someone in another office doesn't use up a name here", () => {
    const s = createGame({ seed: 1, homePortId: 'SHA', mode: 'normal' });
    s.offices.push({ id: 'o9', portId: 'SZX', regionId: 'CN-S', rent: 0 });
    employ(s, 'o9', PERSON_NAMES.CN.slice(0, -3));
    employ(s, 'o1', PERSON_NAMES.CN.slice(-3));
    // Everyone in Shanghai has one of the last three names, so Shanghai rolls from the names Shenzhen uses.
    startHiring(s, nextDayEffects(s), 'o1', 'ops');
    for (const name of namesOfRoll(s)) expect(PERSON_NAMES.CN.slice(0, -3)).toContain(name);
  });

  it('once every name works in the office, names come again, but never twice in one roll', () => {
    const s = newGame();
    s.upgrades.push({ upgradeId: 'recruiter', officeId: null, level: 1, startDay: 0, endDay: null });
    employ(s, 'o1', PERSON_NAMES.TW);
    s.cash = 1e9;
    startHiring(s, nextDayEffects(s), 'o1', 'sales');
    for (let i = 0; i < 30; i++) {
      const names = namesOfRoll(s);
      expect(names).toHaveLength(4);
      expect(new Set(names).size).toBe(4);
      for (const name of names) expect(PERSON_NAMES.TW).toContain(name);
      rerollCandidates(s, nextDayEffects(s));
    }
  });
});

describe('owner moves', () => {
  it('moving the owner returns their tasks to the queue', () => {
    const s = newGame();
    const owner = s.employees.find((e) => e.isOwner)!;
    const task: Task = {
      id: 't1',
      kind: 'quote',
      officeId: 'o1',
      dept: 'sales',
      shipmentId: 'sh1',
      workload: 2,
      progress: 0.5,
      minDuration: 1,
      createdDay: 0,
      deadline: 5,
      assigneeId: owner.id,
      late: false, what: null,
    };
    s.tasks.push(task);

    moveOwner(s, 'ops');

    expect(owner.dept).toBe('ops');
    expect(task.assigneeId).toBeNull();
    expect(task.progress).toBe(0.5);
  });

  it('owner moves to another office and department; their tasks return to the queue with progress kept', () => {
    const s = newGame();
    s.offices.push({ id: 'o2', portId: 'RTM', regionId: 'NL', rent: 3200 });
    const owner = s.employees.find((e) => e.isOwner)!;
    const task: Task = {
      id: 't1',
      kind: 'quote',
      officeId: 'o1',
      dept: 'sales',
      shipmentId: 'sh1',
      workload: 2,
      progress: 0.5,
      minDuration: 1,
      createdDay: 0,
      deadline: 5,
      assigneeId: owner.id,
      late: false, what: null,
    };
    s.tasks.push(task);

    moveOwner(s, 'ops', 'o2');

    expect(owner.officeId).toBe('o2');
    expect(owner.dept).toBe('ops');
    expect(task.assigneeId).toBeNull();
    expect(task.progress).toBe(0.5);
    expect(task.officeId).toBe('o1');
  });

  it('without an office id the owner stays in their office', () => {
    const s = newGame();
    s.offices.push({ id: 'o2', portId: 'RTM', regionId: 'NL', rent: 3200 });
    const owner = s.employees.find((e) => e.isOwner)!;
    moveOwner(s, 'ops', 'o2');

    moveOwner(s, 'accounting');

    expect(owner.officeId).toBe('o2');
    expect(owner.dept).toBe('accounting');
  });

  it('an unknown office id does nothing', () => {
    const s = newGame();
    const owner = s.employees.find((e) => e.isOwner)!;
    const task: Task = {
      id: 't1',
      kind: 'quote',
      officeId: 'o1',
      dept: owner.dept,
      shipmentId: 'sh1',
      workload: 2,
      progress: 0.5,
      minDuration: 1,
      createdDay: 0,
      deadline: 5,
      assigneeId: owner.id,
      late: false, what: null,
    };
    s.tasks.push(task);
    const dept = owner.dept;

    moveOwner(s, 'ops', 'nowhere');

    expect(owner.officeId).toBe('o1');
    expect(owner.dept).toBe(dept);
    expect(task.assigneeId).toBe(owner.id);
  });
});
