import { B } from './balance';
import { drawSchedule } from './marketEvents';
import { createGame } from './newGame';
import { nextFloat } from './rng';
import { HOME_PORTS, PORTS, REGIONS, type PortId } from './world';

/** The main stream after `draws` draws from the seed: one per starter agent's name. */
function mainStreamAfter(seed: number, draws: number): number {
  const rng = { rngState: seed };
  for (let i = 0; i < draws; i++) nextFloat(rng);
  return rng.rngState;
}

describe('createGame', () => {
  it('starts with the owner only', () => {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
    expect(s.employees.length).toBe(1);
    expect(s.employees[0].isOwner).toBe(true);
    expect(s.employees[0].salary).toBe(0);
    expect(s.employees[0].dept).toBe('sales');
    expect(s.employees[0].officeId).toBe('o1');
    // The owner has no stars to earn and never grows.
    expect(s.employees[0]).toMatchObject({
      potential: 0, stars: 0, workedDays: 0, starDay: null, hiredSalary: 0, raiseStars: 0,
    });
    expect(s.offices).toEqual([{ id: 'o1', portId: 'TPE', regionId: 'TW', rent: B.homeRent }]);
    expect(s.day).toBe(0);
    expect(s.cash).toBe(B.startCash);
    expect(s.rngState).toBe(mainStreamAfter(1, B.starterAgents.normal));
  });

  it('signs one starter agent per port, none in the home country', () => {
    for (const homePortId of HOME_PORTS) {
      for (const mode of ['easy', 'normal', 'hardcore'] as const) {
        for (let seed = 1; seed <= 40; seed++) {
          const s = createGame({ seed, homePortId, mode });
          const ports = s.agents.map((a) => a.portId);
          expect(ports.length).toBe(B.starterAgents[mode]);
          expect(new Set(ports).size).toBe(ports.length);
          for (const a of s.agents) {
            expect(REGIONS[PORTS[a.portId as PortId].regionId].country).not.toBe(REGIONS[PORTS[homePortId].regionId].country);
            expect(a.regionId).toBe(PORTS[a.portId as PortId].regionId);
          }
        }
      }
    }
  });

  it('the starter agents depend on the seed', () => {
    const picks = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      picks.add(createGame({ seed, homePortId: 'TPE', mode: 'normal' }).agents.map((a) => a.portId).join(','));
    }
    expect(picks.size).toBeGreaterThan(1);
  });

  it('picking the starter ports uses its own stream; only their names draw from the main one', () => {
    expect(createGame({ seed: 7, homePortId: 'SHA', mode: 'easy' }).rngState).toBe(mainStreamAfter(7, B.starterAgents.easy));
  });

  it('a new game has no guidance unless the tutorial is on', () => {
    const opts = { seed: 1, homePortId: 'TPE', mode: 'normal' } as const;
    const off = createGame(opts);
    const on = createGame({ ...opts, tutorial: true });
    expect(off.guidance).toBeNull();
    expect(createGame({ ...opts, tutorial: false }).guidance).toBeNull();
    expect(on.guidance).toEqual({ tourPending: true, revealed: [], fresh: [] });
    // Turning the tutorial on draws nothing.
    expect(on.rngState).toBe(off.rngState);
  });

  it('a new game has no events unless asked, and drawing them leaves rngState as it was', () => {
    const opts = { seed: 5, homePortId: 'TPE', mode: 'normal' } as const;
    const off = createGame(opts);
    const on = createGame({ ...opts, events: true });
    expect(off.events).toBeNull();
    expect(createGame({ ...opts, events: false }).events).toBeNull();
    expect(on.events).toEqual({ ...drawSchedule(5), live: [], news: [], tipShown: false });
    expect(on.events!.schedule.length).toBeGreaterThan(0);
    expect(on.rngState).toBe(off.rngState);
    expect({ ...on, events: null }).toEqual(off);
  });

  it('is reproducible', () => {
    const opts = { seed: 1, homePortId: 'TPE', mode: 'normal' } as const;
    expect(createGame(opts)).toEqual(createGame(opts));
  });
});
