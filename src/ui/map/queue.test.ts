import type { Hold, Shipment } from '../../rules/types';
import { STRIP_PIN_SCALE } from './labels';
import type { XY } from './projection';
import { onLand, poseAt, queuePlaces, QUEUE_GAP, type QueuePlace, type Spots } from './queue';
import { FITTED_SCALE } from './WorldMap';

/** A ship's hull is 17 map units long at pin scale 1 (`.ship-hull` in WorldMap). */
const HULL = 17;
/** The pin scales the map draws ships at: the laptop, the phone strip, and the phone's map fitted to its width. */
const SCALES = [1, STRIP_PIN_SCALE, FITTED_SCALE];

/**
 * The line found in issue #57: Shanghai → Rotterdam ships stop 6655.68 km from Rotterdam, the next day's sail would
 * take them into the closed Suez Canal, whose south entrance is 6481.72 km out. 174 km of room, about 4 map units.
 */
const SUEZ_SOUTH = { fromKm: 6655.68, atKm: 6481.72 };
/** The other way, Rotterdam → Shanghai ships wait at the canal's north end, 370 km after where they stopped. */
const SUEZ_NORTH = { fromKm: 14050.89, atKm: 13680.45 };
const DAY = 404;

let n = 0;
/** A ship at sea on `lane`, held at Suez from `since` to `until` with the hold's places from `spot`. */
function held(
  since: number,
  spot: Pick<Hold, 'fromKm' | 'atKm'> = SUEZ_SOUTH,
  lane: [string, string] = ['SHA', 'RTM'],
  until = DAY + 6,
): Shipment {
  n += 1;
  return {
    id: `sh${String(n).padStart(4, '0')}`,
    fromPortId: lane[0],
    toPortId: lane[1],
    status: 'atSea',
    departDay: since - 10,
    arriveDay: until + 10,
    voyage: {
      path: null,
      speed: 720,
      dueDay: since,
      hold: { since, until, place: 'suez', eventId: 'ev1', ...spot },
      waited: ['ev1'],
      causes: ['stuck'],
    },
  } as unknown as Shipment;
}
/** `count` ships of one lane, arriving a day apart, the last on the day before `DAY`. */
const lineOf = (count: number, spot = SUEZ_SOUTH, lane?: [string, string]) =>
  Array.from({ length: count }, (_, i) => held(DAY - count + i, spot, lane));

/** Where a held ship is drawn: at its place, or where it stopped (its first day). */
function at(sh: Shipment, place: QueuePlace | undefined): XY {
  const p = poseAt(sh, place ? place.km : sh.voyage!.hold!.fromKm);
  return place ? [p.x + place.off[0], p.y + place.off[1]] : [p.x, p.y];
}
const entrance = (sh: Shipment) => at(sh, { km: sh.voyage!.hold!.atKm, off: [0, 0] });
const apart = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The least distance between two of `spots`, leaving out the pairs `skip` says. */
function closest(spots: XY[], skip = (_i: number, _j: number) => false): number {
  let least = Infinity;
  for (let i = 0; i < spots.length; i++) {
    for (let j = i + 1; j < spots.length; j++) if (!skip(i, j)) least = Math.min(least, apart(spots[i], spots[j]));
  }
  return least;
}

describe('queuePlaces', () => {
  it('the first to arrive stands at the entrance, on its course, as before', () => {
    for (const k of SCALES) {
      const line = lineOf(3);
      expect(queuePlaces(line, DAY, k).places.get(line[0].id)).toEqual({ km: SUEZ_SOUTH.atKm, off: [0, 0] });
      const alone = lineOf(1);
      expect(queuePlaces(alone, DAY, k).places.get(alone[0].id)).toEqual({ km: SUEZ_SOUTH.atKm, off: [0, 0] });
    }
  });

  for (const count of [2, 3, 5, 16]) {
    it(`${count} ships in a line with less room than one gap each have a spot of their own, close by`, () => {
      const line = lineOf(count);
      for (const k of SCALES) {
        const { places } = queuePlaces(line, DAY, k);
        const spots = line.map((sh) => at(sh, places.get(sh.id)));
        expect(closest(spots), `scale ${k}`).toBeGreaterThanOrEqual((HULL * k) / 4);
        // The group stays by the entrance: sixteen ships within two and a half gaps of it.
        const far = Math.max(...spots.map((p) => apart(p, entrance(line[0])))) / k;
        expect(far, `scale ${k}`).toBeLessThanOrEqual(2.5 * QUEUE_GAP);
        // None stands on the spot where the ships stopped: the next one to come starts its first day there.
        const stop = at(line[0], undefined);
        for (const p of spots.slice(1)) expect(apart(p, stop), `scale ${k}`).toBeGreaterThanOrEqual((HULL * k) / 4);
      }
    });
  }

  it('a ship on its first day, drawn where it stopped, sits on no ship but the one at the entrance', () => {
    const line = [...lineOf(3), held(DAY)];
    const newcomer = line[3];
    for (const k of SCALES) {
      const { places } = queuePlaces(line, DAY, k);
      expect(places.has(newcomer.id)).toBe(false);
      const stop = at(newcomer, undefined);
      // The rules stopped it 174 km from the entrance, where the first in line stands: about 4.35 map units at any
      // scale, under a quarter of a hull from pin scale 1.03 on.
      expect(apart(stop, entrance(line[0])) * 40.03).toBeCloseTo(174, -1);
      for (const sh of line.slice(1, 3)) {
        expect(apart(at(sh, places.get(sh.id)), stop), `${sh.id} at scale ${k}`).toBeGreaterThanOrEqual((HULL * k) / 4);
      }
      // The next day it has a spot in the group, clear of the others.
      const next = queuePlaces(line, DAY + 1, k).places;
      expect(closest(line.map((sh) => at(sh, next.get(sh.id))))).toBeGreaterThanOrEqual((HULL * k) / 4);
    }
  });

  it('a ship keeps its spot while it waits; a freed spot goes to the next ship to come', () => {
    const line = lineOf(5);
    // The third sails on after today.
    line[2].voyage!.hold!.until = DAY + 1;
    for (const k of SCALES) {
      const today = queuePlaces(line, DAY, k);
      const tomorrow = queuePlaces(line, DAY + 1, k, today.spots);
      expect(tomorrow.places.has(line[2].id)).toBe(false);
      for (const sh of [line[0], line[1], line[3], line[4]]) {
        expect(tomorrow.places.get(sh.id), `${sh.id} at scale ${k}`).toEqual(today.places.get(sh.id));
      }
      // A ship arriving the day after takes the freed spot, the nearest free one.
      const newcomer = held(DAY + 1);
      const after = queuePlaces([...line, newcomer], DAY + 2, k, tomorrow.spots);
      expect(after.spots.get(newcomer.id)).toBe(today.spots.get(line[2].id));
    }
  });

  it('when the first in line sails on, the next moves up to the entrance and the rest keep their spots', () => {
    const line = lineOf(4);
    line[0].voyage!.hold!.until = DAY + 1;
    for (const k of SCALES) {
      const today = queuePlaces(line, DAY, k);
      const tomorrow = queuePlaces(line, DAY + 1, k, today.spots);
      expect(tomorrow.places.get(line[1].id)).toEqual({ km: SUEZ_SOUTH.atKm, off: [0, 0] });
      for (const sh of line.slice(2)) expect(tomorrow.places.get(sh.id), sh.id).toEqual(today.places.get(sh.id));
      // Never further along than the entrance: the group's ships stand at the entrance's km, off the course.
      for (const sh of line.slice(1)) expect(tomorrow.places.get(sh.id)!.km).toBe(SUEZ_SOUTH.atKm);
    }
  });

  it('a spot kept for another line is dropped', () => {
    const line = lineOf(3);
    const kept: Spots = new Map([[line[1].id, 'elsewhere|0,0']]);
    const { spots } = queuePlaces(line, DAY, 1, kept);
    expect(spots.get(line[1].id)).not.toBe('elsewhere|0,0');
  });

  it('the group gathers on the side the ships come from, at sea before land', () => {
    // At the canal's north end the course comes in from the Mediterranean, along Egypt's coast.
    const line = lineOf(2, SUEZ_NORTH, ['RTM', 'SHA']);
    for (const k of SCALES) {
      const { places } = queuePlaces(line, DAY, k);
      const spot = at(line[1], places.get(line[1].id));
      expect(onLand(spot), `scale ${k}`).toBe(false);
      // West of the entrance, where the ships come from.
      expect(spot[0], `scale ${k}`).toBeLessThan(entrance(line[0])[0]);
    }
  });

  it("the two lines at one canal keep their groups apart, each on its own side", () => {
    const south = lineOf(16);
    const north = lineOf(16, SUEZ_NORTH, ['RTM', 'SHA']);
    const all = [...south, ...north];
    for (const k of SCALES) {
      const { places } = queuePlaces(all, DAY, k);
      const spots = all.map((sh) => at(sh, places.get(sh.id)));
      // The two entrances are 4.9 map units apart, so their first ships are as close as that at any scale.
      const heads = (i: number, j: number) => i === 0 && j === south.length;
      expect(closest(spots, heads), `scale ${k}`).toBeGreaterThanOrEqual((HULL * k) / 4);
    }
  });

  it("a kept spot the other line's first ship now needs is given up, and only its ship moves", () => {
    const south = lineOf(16);
    for (const k of SCALES) {
      const before = queuePlaces(south, DAY, k);
      // The first northbound ship stops today and stands at the north entrance from tomorrow.
      const north = held(DAY, SUEZ_NORTH, ['RTM', 'SHA']);
      const all = [...south, north];
      const first = queuePlaces(all, DAY, k, before.spots);
      const next = queuePlaces(all, DAY + 1, k, first.spots);
      for (const [day, { places }] of [[DAY, first], [DAY + 1, next]] as const) {
        const spots = all.map((sh) => at(sh, places.get(sh.id)));
        // The two entrances are 4.9 map units apart, so the two first ships are as close as that.
        const heads = (i: number, j: number) => i === 0 && j === south.length && day === DAY + 1;
        expect(closest(spots, heads), `day ${day} at scale ${k}`).toBeGreaterThanOrEqual((HULL * k) / 4);
      }
      // Every southbound ship but those in the way keeps its spot.
      const moved = south.filter((sh) => next.spots.get(sh.id) !== before.spots.get(sh.id));
      expect(moved.length, `scale ${k}`).toBeLessThanOrEqual(2);
    }
  });

  it('a mass hold of ships on one spot is laid out quickly', () => {
    const many = Array.from({ length: 300 }, () => held(DAY - 1, { fromKm: 3000, atKm: 3000 }));
    for (const sh of many) sh.voyage!.hold!.place = null;
    const t0 = performance.now();
    const { places } = queuePlaces(many, DAY, STRIP_PIN_SCALE);
    expect(performance.now() - t0).toBeLessThan(500);
    const first = many.slice(0, 40).map((sh) => at(sh, places.get(sh.id)));
    expect(closest(first)).toBeGreaterThanOrEqual((HULL * STRIP_PIN_SCALE) / 4);
  });
});
