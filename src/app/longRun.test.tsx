import { render } from '@testing-library/react';
import { carefulRun, inDownturn } from '../../scripts/save-fixtures';
import { PLAYERS } from '../../scripts/survival-players';
import { I18nProvider } from '../i18n/I18nProvider';
import { B } from '../rules/balance';
import { CATEGORY_OF, UPGRADE_IDS, UPGRADES, type GoFreightId, type UpgradeId } from '../rules/catalog';
import { deliveredSince } from '../rules/chain';
import { nextDayEffects } from '../rules/effects';
import { cashFlowPerMonth, fixedMonthlyCosts } from '../rules/money';
import { coveredRegions, lanesFor, openOffice, signAgent } from '../rules/network';
import { createGame } from '../rules/newGame';
import { pruneState } from '../rules/prune';
import { companyValue } from '../rules/score';
import { dismissCard, isLaunched, openSubscription, subscribe, subscribeCost } from '../rules/software';
import { cancelHiring, hireCandidate, startHiring } from '../rules/staff';
import { stepDay } from '../rules/step';
import { DEPTS, type DeptKey, type GameState } from '../rules/types';
import { buyUpgrade, nextLevel, upgradeCost } from '../rules/upgrades';
import { PORTS, type HomePortId, type PortId } from '../rules/world';
import { TopBar } from '../ui/TopBar';
import lateGameV6 from './__fixtures__/saves/v6/day-2000-late-game.json?raw';
import { loadGame, plainSaveText, SAVE_KEY, saveGame, serializeSave, storedSaveText } from './persistence';

// `stepDay` prunes through this module. The flag lets one run play without pruning, as the game did before.
const pruning = vi.hoisted(() => ({ on: true }));
vi.mock('../rules/prune', async (importOriginal) => {
  const real = await importOriginal<typeof import('../rules/prune')>();
  return { ...real, pruneState: (s: GameState) => (pruning.on ? real.pruneState(s) : undefined) };
});

/**
 * A guard on the uncompressed save text's growth, in characters: what loading parses and holds in memory. It is not
 * the storage limit; the stored, compressed save has its own, `STORED_BUDGET`. It was 1.5M before staff growth (M5)
 * raised the volume a late company handles.
 */
const SAVE_BUDGET = 1_750_000;
/**
 * The stored (compressed) save's limit in the stress run below, at month ends and the day before: twice the largest
 * measured when it was set (90,841 characters, Rotterdam; #50).
 */
const STORED_BUDGET = 182_000;

/**
 * Hires `n` staff into `dept` at an office (the home office unless named), topping cash up first so a job ad is
 * always affordable.
 */
function hire(s: GameState, dept: DeptKey, n: number, officeId = s.offices[0].id): void {
  while (n > 0) {
    if (s.cash < 10_000) s.cash += 50_000;
    startHiring(s, nextDayEffects(s), officeId, dept);
    while (n > 0 && s.hiring!.candidates.length > 0) {
      hireCandidate(s, s.hiring!.candidates[0].candidateId);
      n -= 1;
    }
    cancelHiring(s);
  }
}

/**
 * A busy company's 10 years: several staff per department from the start, more whenever a department's open
 * tasks pass 80% of its capacity, and cash topped up so it never goes bankrupt. Only reads what pruning keeps.
 */
const policy = {
  start(s: GameState): void {
    hire(s, 'sales', 4);
    hire(s, 'ops', 4);
    hire(s, 'accounting', 3);
  },
  beforeDay(s: GameState): void {
    const monthly = s.employees.reduce((a, e) => a + e.salary, 0) + s.offices.reduce((a, o) => a + o.rent, 0);
    if (s.cash < monthly * 2 + 10_000) s.cash += monthly * 3 + 20_000;
  },
  afterDay(s: GameState): void {
    s.pauseReasons = [];
    if (s.day % B.daysPerMonth !== 0) return;
    for (const dept of DEPTS) {
      const open = s.tasks.filter((t) => t.dept === dept).length;
      const capacity = s.employees.filter((e) => e.dept === dept).reduce((a, e) => a + e.capacity, 0);
      if (open > capacity * 0.8) hire(s, dept, Math.ceil((open - capacity * 0.8) / 3));
    }
  },
};

/** Hires into each office's departments whose open tasks pass 80% of their capacity. */
function hireToWorkload(s: GameState): void {
  for (const office of s.offices) {
    for (const dept of DEPTS) {
      const open = s.tasks.filter((t) => t.officeId === office.id && t.dept === dept).length;
      const capacity = s.employees
        .filter((e) => e.officeId === office.id && e.dept === dept)
        .reduce((a, e) => a + e.capacity, 0);
      if (open > capacity * 0.8) hire(s, dept, Math.ceil((open - capacity * 0.8) / 3), office.id);
    }
  }
}

/** Where the stress player opens its three other offices: the first three of these outside its home region. */
const STRESS_OFFICE_PORTS: PortId[] = ['LAX', 'RTM', 'SIN', 'SHA'];

const GOFREIGHT: readonly GoFreightId[] = ['gofreightFms', 'gofreightRms', 'gofreightAi'];

/** Whether `id` is the open product in its category. */
const owns = (s: GameState, id: GoFreightId) => openSubscription(s, CATEGORY_OF[id])?.productId === id;

/**
 * The upgrades the stress player buys: every one bought in an office or one of its departments, except the demand
 * upgrades. Those are left out because the stress player has unlimited cash: with them it grows far past what any
 * real player can afford.
 */
const DEMAND_UPGRADES: readonly UpgradeId[] = ['website', 'tradeShow', 'marketing'];
const OFFICE_UPGRADES = UPGRADE_IDS.filter((id) =>
  (UPGRADES[id].where === 'office' || UPGRADES[id].where === 'dept') && !DEMAND_UPGRADES.includes(id));

/**
 * Subscribes to each GoFreight product from the first month end after it launches, and buys each stress upgrade's
 * next level in each office, topping cash up for each.
 */
function buyEverything(s: GameState): void {
  for (const id of GOFREIGHT) {
    if (owns(s, id) || !isLaunched(s, id)) continue;
    s.cash += subscribeCost(s, id).upfront;
    subscribe(s, id);
  }
  for (const office of s.offices) {
    for (const id of OFFICE_UPGRADES) {
      const level = nextLevel(s, id, office.id);
      if (level === null) continue;
      s.cash += upgradeCost(id, level).price;
      buyUpgrade(s, id, office.id);
    }
  }
}

/**
 * The busy company growing a full network: an agent signed at a month end until every region is covered (by year
 * 3), then three more offices opened at the end of year 4, so four offices trade on 22 lanes for years 5 to 10, each
 * staffed and hiring to its own workload. It buys the GoFreight set and the stress upgrades as it goes. Cash is
 * topped up as for the busy company, counting software and upgrades in its monthly costs.
 */
const stress = {
  start: policy.start,
  beforeDay(s: GameState): void {
    const monthly = fixedMonthlyCosts(s, nextDayEffects(s)).total;
    if (s.cash < monthly * 2 + 10_000) s.cash += monthly * 3 + 20_000;
  },
  afterDay(s: GameState): void {
    s.pauseReasons = [];
    while (s.cards.length > 0) dismissCard(s);
    if (s.day % B.daysPerMonth !== 0) return;
    const covered = coveredRegions(s);
    const uncovered = (Object.keys(PORTS) as PortId[]).find((p) => !covered.has(PORTS[p].regionId));
    if (uncovered) {
      if (s.cash < B.agents.signCost) s.cash += 50_000;
      signAgent(s, uncovered);
    }
    if (s.day === B.daysPerYear * 4) {
      const home = s.offices[0].regionId;
      for (const port of STRESS_OFFICE_PORTS.filter((p) => PORTS[p].regionId !== home).slice(0, 3)) {
        if (s.cash < B.offices.openCost) s.cash += 100_000;
        openOffice(s, port);
        const officeId = s.offices[s.offices.length - 1].id;
        hire(s, 'sales', 2, officeId);
        hire(s, 'ops', 2, officeId);
        hire(s, 'accounting', 2, officeId);
      }
    }
    hireToWorkload(s);
    buyEverything(s);
  },
};

type Player = typeof policy;

function newGame(homePortId: HomePortId = 'TPE', player: Player = policy, events = false): GameState {
  const s = createGame({ seed: 1, homePortId, mode: 'normal', events });
  player.start(s);
  return s;
}

/** Plays one day of `s` with pruning on or off, and returns how long `stepDay` took in milliseconds. */
function playDay(s: GameState, prune: boolean, player: Player = policy): number {
  player.beforeDay(s);
  pruning.on = prune;
  const t0 = performance.now();
  stepDay(s);
  const ms = performance.now() - t0;
  pruning.on = true;
  player.afterDay(s);
  return ms;
}

/** What the top bar shows for `s`: cash, cash flow, date, win rate, shipments per operator, staff. */
function topBarText(s: GameState): string {
  const view = render(
    <I18nProvider lang="en">
      <TopBar state={s} speed={1} onSpeed={() => {}} />
    </I18nProvider>,
  );
  const text = view.container.textContent ?? '';
  view.unmount();
  return text;
}

/** Deliveries in the last 30 days, the count behind the top bar's shipments per operator. */
const deliveredThisMonth = (s: GameState) => deliveredSince(s, s.day - B.daysPerMonth);

const TOP_BAR_CHECKPOINTS = new Set([45, 360, 1234, 2520, 2999, 3600]);

describe('a 10-year run with heavy hiring', () => {
  it('scores the same with and without pruning, and plays faster with it', { timeout: 75_000 }, () => {
    const pruned = newGame();
    const full = newGame();
    let prunedMs = 0;
    let fullMs = 0;
    let checks = 0;
    for (let day = 1; day <= B.runDays; day++) {
      prunedMs += playDay(pruned, true);
      fullMs += playDay(full, false);
      expect(pruned.day).toBe(day);
      expect(pruned.ended?.reason ?? 'playing').not.toBe('bankrupt');
      expect(pruned.cash).toBe(full.cash);
      expect(pruned.stats.quotesWon).toBe(full.stats.quotesWon);
      expect(pruned.stats.quotesLost).toBe(full.stats.quotesLost);
      expect(companyValue(pruned)).toEqual(companyValue(full));
      expect(cashFlowPerMonth(pruned, nextDayEffects(pruned))).toEqual(cashFlowPerMonth(full, nextDayEffects(full)));
      expect(deliveredThisMonth(pruned)).toBe(deliveredThisMonth(full));
      expect(pruned.employees).toEqual(full.employees);
      expect(pruned.tasks).toEqual(full.tasks);
      expect(pruned.rngState).toBe(full.rngState);
      if (TOP_BAR_CHECKPOINTS.has(day)) {
        expect(topBarText(pruned)).toBe(topBarText(full));
        checks += 1;
      }
      if (day % B.daysPerYear === 0) {
        expect(pruned.yearReports).toEqual(full.yearReports);
        // Pruning removes entries and nothing else: the full run pruned now is the pruned run.
        const fullPrunedNow = structuredClone(full);
        pruneState(fullPrunedNow);
        expect(pruned).toEqual(fullPrunedNow);
      }
    }
    expect(checks).toBe(TOP_BAR_CHECKPOINTS.size);
    expect(pruned.ended?.reason).toBe('completed');
    expect(pruned.yearReports).toHaveLength(10);
    // The run was busy enough to matter: thousands of finished shipments without pruning.
    expect(full.shipments.length).toBeGreaterThan(10_000);
    expect(prunedMs).toBeLessThan(fullMs);
  });
});

describe('a 10-year run growing a full network', () => {
  it.each<HomePortId>(['TPE', 'RTM'])(
    'keeps the save within the budget at every month end through day 3600, and steps a day in under 20 ms, with market events on (%s)',
    { timeout: 60_000 },
    (port) => {
      const s = newGame(port, stress, true);
      let largest = 0;
      let largestStored = 0;
      const fullNetworkMs: number[] = [];
      for (let day = 1; day <= B.runDays; day++) {
        const ms = playDay(s, true, stress);
        if (s.offices.length === 4) fullNetworkMs.push(ms);
        if (day === B.daysPerYear * 3) expect(coveredRegions(s).size, 'regions covered by year 3').toBe(23);
        const monthDay = day % B.daysPerMonth;
        if (monthDay !== 0 && monthDay !== B.daysPerMonth - 1) continue;
        const stored = storedSaveText(s).length;
        largestStored = Math.max(largestStored, stored);
        expect(stored, `stored, day ${day}`).toBeLessThan(STORED_BUDGET);
        if (monthDay !== 0) continue;
        const size = serializeSave(s).length;
        largest = Math.max(largest, size);
        expect(size, `day ${day}`).toBeLessThan(SAVE_BUDGET);
      }
      expect(s.day).toBe(B.runDays);
      expect(s.agents).toHaveLength(22);
      expect(s.offices).toHaveLength(4);
      for (const office of s.offices) expect(lanesFor(s, office.id)).toHaveLength(22);
      expect(s.shipments.some((sh) => sh.kind === 'handling')).toBe(true);
      expect(GOFREIGHT.filter((id) => owns(s, id))).toEqual(GOFREIGHT);
      for (const office of s.offices) {
        for (const id of OFFICE_UPGRADES) {
          expect(nextLevel(s, id, office.id), `${id} in ${office.id}`).toBeNull();
        }
      }
      expect(largest).toBeGreaterThan(0);
      expect(largestStored).toBeGreaterThan(0);
      fullNetworkMs.sort((a, b) => a - b);
      expect(fullNetworkMs[Math.floor(fullNetworkMs.length / 2)]).toBeLessThan(20);
    },
  );
});

/** A storage holding only what is written to it. */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}

/**
 * The frozen late-game save grown to the scale of the owner's company in #50, mid-month: `open` open quotes, each with
 * its shipment, Sales task and prospect, and `lost` quotes lost since the month end. Every copy varies its numbers.
 */
function ownerScale(open: number, lost: number): GameState {
  const storage = memoryStorage();
  storage.setItem(SAVE_KEY, lateGameV6);
  const s = loadGame(storage)!;
  const task = s.tasks.find((t) => t.kind === 'quote')!;
  const shipment = s.shipments.find((sh) => sh.id === task.shipmentId)!;
  const names = s.customers.map((c) => c.name);
  const add = (i: number, status: 'quoting' | 'lost') => {
    const customer = { ...s.customers[0], id: `cx${i}`, name: names[(i * 7) % names.length], status: 'prospect' as const };
    s.customers.push(customer);
    s.shipments.push({
      ...shipment, id: `shx${i}`, customerId: customer.id, status, margin: 900 + ((i * 37) % 1100),
      localCharges: 100 + ((i * 13) % 300),
    });
    if (status === 'quoting') {
      s.tasks.push({
        ...task, id: `tx${i}`, shipmentId: `shx${i}`, workload: 0.5 + ((i * 7919) % 1000) / 1000,
        progress: ((i * 104729) % 1000) / 1000, createdDay: s.day - (i % 5), deadline: s.day + (i % 5) + 1,
      });
    }
  };
  for (let i = 0; i < open; i++) add(i, 'quoting');
  for (let i = open; i < open + lost; i++) add(i, 'lost');
  return s;
}

describe('the stored save at the scale of the owner\'s company (#50)', () => {
  it('a mid-month save with 6,000 open quotes and 30,000 lost ones leaves out the lost, is stored small and loads', () => {
    // The stress run above is milder than the owner's company, whose Sales held 5,000–7,000 open quotes: this is
    // that scale. Measured when it was set: 20.8 million characters as plain objects, 2.21 million as the pruned
    // rows `serializeSave` writes, 108,526 stored. The limit is twice that.
    const s = ownerScale(6_000, 30_000);
    const storage = memoryStorage();
    expect(saveGame(storage, s)).toBe(true);
    const stored = storage.getItem(SAVE_KEY)!;
    expect(stored.length).toBeLessThan(218_000);
    const pruned = structuredClone(s);
    pruneState(pruned);
    expect(pruned.shipments.length).toBe(s.shipments.length - 30_000);
    expect(plainSaveText(stored)).toBe(serializeSave(pruned));
    expect(loadGame(storage)).toEqual(pruned);
  });
});

/** The careful player's seeds and home ports for the 10-year checks. */
const CAREFUL_RUNS: [number, HomePortId][] = [
  [1, 'SHA'],
  [1, 'TPE'],
  [2, 'RTM'],
];

/** The careful player's 10-year runs, played once per seed, port and choice and shared by the tests below. */
const tenYearRuns = new Map<string, GameState>();
function tenYears(seed: number, port: HomePortId, software: boolean): GameState {
  const key = `${seed} ${port} ${software}`;
  if (!tenYearRuns.has(key)) tenYearRuns.set(key, carefulRun(seed, port, B.runDays, { software }));
  return tenYearRuns.get(key)!;
}

describe('a careful player over 10 years (§2)', () => {
  it.each(CAREFUL_RUNS)(
    'a careful player who never buys software still finishes 10 years (seed %i, %s)',
    { timeout: 60_000 },
    (seed, port) => {
      const s = tenYears(seed, port, false);
      expect(s.ended).toEqual({ reason: 'completed', day: B.runDays });
      expect(s.subscriptions).toEqual([]);
      expect(s.upgrades).toEqual([]);
      expect(s.yearTotals.software).toBe(0);
      expect(s.yearReports.every((r) => r.software === 0 && r.upgrades === 0)).toBe(true);
    },
  );

  it.each(CAREFUL_RUNS)(
    'a careful player who buys software finishes 10 years and ends worth more than without it (seed %i, %s)',
    { timeout: 60_000 },
    (seed, port) => {
      const s = tenYears(seed, port, true);
      expect(s.ended).toEqual({ reason: 'completed', day: B.runDays });
      expect(GOFREIGHT.filter((id) => owns(s, id))).toEqual(GOFREIGHT);
      for (const office of s.offices) {
        expect(nextLevel(s, 'officeEquipment', office.id), `office equipment in ${office.id}`).toBeNull();
        expect(nextLevel(s, 'wallCalendar', office.id), `wall calendar in ${office.id}`).toBeNull();
      }
      expect(companyValue(s).total).toBeGreaterThan(companyValue(tenYears(seed, port, false)).total);
    },
  );
});

describe("the fixture player's 10-year saves", () => {
  it.each(CAREFUL_RUNS)(
    'a careful player with a second office stays within the budget at day 3600 (seed %i, %s)',
    { timeout: 60_000 },
    (seed, port) => {
      const s = tenYears(seed, port, true);
      expect(s.day).toBe(B.runDays);
      expect(s.ended?.reason).toBe('completed');
      expect(s.offices).toHaveLength(2);
      expect(serializeSave(s).length).toBeLessThan(SAVE_BUDGET);
    },
  );
});

describe('market events (§12)', () => {
  it('a steady player mostly survives ten years of events', { timeout: 180_000 }, () => {
    // The main player of `npm run simulate-events`, at Shanghai and Los Angeles, seeds 1 to 5. Over 200 seeds it goes
    // bankrupt with events in 3% and 6.5% of runs, and at least 8 of 10 finish in every five-seed window of the check
    // (balance round 1, with its 10% lower margin; 0.5%, 4% and 9 of 10 at the full margin). Measured before the round:
    // 3.5% and 6%, and 8 of 10 finished in every window; with the slumps as they were before the check (tariff 0.6,
    // rate war 0.8) in 98% of them. Ten runs only notice a drastic change: with a tariff at 0.25 of requests, a rate
    // war and fuel at 0.5 and 0.6 of margin and a crash at 0.25, these seeds and 42% of windows fell short. Whether
    // events are fair is the script's question, not this test's.
    let downturnDays = 0;
    const ends: string[] = [];
    for (const port of ['SHA', 'LAX'] as const) {
      for (let seed = 1; seed <= 5; seed++) {
        const s = carefulRun(seed, port, B.runDays, {
          ...PLAYERS.steady.opts,
          events: true,
          everyDay(g) {
            if (inDownturn(g)) downturnDays += 1;
          },
        });
        expect(s.ended?.day, `${port} seed ${seed}`).toBe(s.day);
        ends.push(`${port} ${seed} ${s.ended?.reason}`);
      }
    }
    expect(ends.filter((e) => e.endsWith('completed')).length, ends.join(', ')).toBeGreaterThanOrEqual(8);
    // The runs went through downturns.
    expect(downturnDays).toBeGreaterThan(10 * 180);
  });
});
