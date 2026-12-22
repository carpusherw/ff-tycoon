import type { Shipment } from '../../rules/types';
import { pointOnCourse } from '../../rules/voyage';
import { LAND } from './land';
import { headingDeg, MAP, project, type Pose, type XY } from './projection';

/** km along the course over which a ship's heading is read. */
const HEADING_KM = 1;

/** A ship `km` from the end of its course, on the map, heading along it. */
export function poseAt(sh: Shipment, km: number): Pose {
  const here = project(...pointOnCourse(sh, km).lonLat);
  const angle =
    km >= HEADING_KM
      ? headingDeg(here, project(...pointOnCourse(sh, km - HEADING_KM).lonLat))
      : headingDeg(project(...pointOnCourse(sh, km + HEADING_KM).lonLat), here);
  return { x: here[0], y: here[1], angle };
}

/** Map units between two ships waiting in line, at pin scale 1, and about how many km a map unit is. */
export const QUEUE_GAP = 12;
export const KM_PER_UNIT = (180 / MAP.height) * 111.2;
/**
 * The group's grid, in map units at pin scale 1: rows `GROUP_DY` apart, each row's spots `GROUP_DX` apart and
 * halfway between the row above's. Ships are drawn upright and wider than tall, so the rows are closer than the spots
 * in a row; two neighbours are at least 7.8 units apart, nearly half a hull.
 */
const GROUP_DX = 10;
const GROUP_DY = 6;
/**
 * Map units, at pin scale 1, kept clear around a waiting ship and where a ship stopped: half a gap. A ship starts
 * its first day of waiting where it stopped, so no spot of the group is taken there.
 */
const CLEAR = QUEUE_GAP / 2;

/** Where a held ship is drawn: km left along its course, and how far off the course it stands, in map units. */
export interface QueuePlace {
  km: number;
  off: XY;
}

/**
 * The spot each ship in a group has: its line and its place on the group's grid. Passed back in the next time, so a
 * ship keeps its spot while it waits.
 */
export type Spots = ReadonlyMap<string, string>;

/** A spot of a group: its key, its point on the map and how early it fills. */
interface Spot {
  key: string;
  at: XY;
  rank: number;
}

/** A line of ships waiting at one spot: the entrance as drawn, and the way the course comes up to it. */
interface Line {
  key: string;
  place: string;
  ships: Shipment[];
  entrance: XY;
  /** A unit step along the course as it comes up to the entrance. */
  toward: XY;
}

/** The grid point `i`, `j` of the group around `centre`. */
function gridPoint(centre: XY, i: number, j: number, k: number): XY {
  return [centre[0] + (i + (Math.abs(j) % 2) / 2) * GROUP_DX * k, centre[1] + j * GROUP_DY * k];
}

/** Where a line's group gathers: half a gap back from the entrance, on the side the ships come from. */
function centreOf(line: Line, k: number): XY {
  const back = (QUEUE_GAP / 2) * k;
  return [line.entrance[0] - line.toward[0] * back, line.entrance[1] - line.toward[1] * back];
}

/**
 * The spots of a line's group, at least `count` of them, in the order ships take them: nearest the centre first, in
 * rings, a spot at sea before one on land as far as half a gap further out.
 */
function groupSpots(line: Line, k: number, count: number): Spot[] {
  const centre = centreOf(line, k);
  // Three times the spots asked for: some are too near the entrance, a stop or the other line at the place.
  const reach = Math.sqrt((3 * count * GROUP_DX * GROUP_DY) / Math.PI) + QUEUE_GAP;
  const rows = Math.ceil(reach / GROUP_DY);
  const cols = Math.ceil(reach / GROUP_DX);
  const out: Spot[] = [];
  for (let j = -rows; j <= rows; j++) {
    for (let i = -cols - 1; i <= cols; i++) {
      const at = gridPoint(centre, i, j, k);
      const d = Math.hypot(at[0] - centre[0], at[1] - centre[1]) / k;
      if (d > reach) continue;
      out.push({ key: `${line.key}|${i},${j}`, at, rank: d + (onLand(at) ? QUEUE_GAP / 2 : 0) });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || (a.key < b.key ? -1 : 1));
}

/**
 * Where ships wait, as each one is drawn. Ships waiting at the same spot form a line: the first to arrive stands at
 * the spot itself, on its course, and the others gather in a group beside it, as at an anchorage, around a point half
 * a gap back on the side they came from. They take its spots in rings, first come, first served, at sea before land,
 * clear of every other ship waiting at the place, the other line's too, and of where each ship stopped. A ship in the
 * group may stand a little behind where it stopped, and off its course; on its first day of waiting it is still
 * where it stopped, and it slides to its spot that day. A ship keeps its spot (`kept`) while it waits, unless a ship
 * that came later needs it (the other line's first ship, or a ship stopping there): then only that ship moves. When
 * one sails on, its spot goes to the next ship to arrive, and when the first sails on, the next in line moves up to
 * the spot. Returns where each held ship is drawn on `day`, for the ships at their spot that day, and every grouped
 * ship's spot, to pass in again.
 */
export function queuePlaces(
  ships: readonly Shipment[],
  day: number,
  k: number,
  kept: Spots = new Map(),
): { places: Map<string, QueuePlace>; spots: Map<string, string> } {
  const lines = new Map<string, Line>();
  const stops = new Map<string, XY[]>();
  for (const sh of ships) {
    const hold = sh.voyage?.hold;
    // On its last day the rules have let it go already: it sails on from the spot itself.
    if (!hold || day < hold.since || day >= hold.until) continue;
    const spot = pointOnCourse(sh, hold.atKm).lonLat;
    const place = String(hold.place);
    stops.set(place, [...(stops.get(place) ?? []), courseXY(sh, hold.fromKm)]);
    // On the day a hold is set the ship is still sailing to its spot.
    if (day === hold.since) continue;
    const key = `${place}@${spot[0].toFixed(2)},${spot[1].toFixed(2)}`;
    const line = lines.get(key);
    if (line) {
      line.ships.push(sh);
      continue;
    }
    const entrance = project(...spot);
    const before = project(...pointOnCourse(sh, hold.atKm + HEADING_KM).lonLat);
    const len = Math.hypot(entrance[0] - before[0], entrance[1] - before[1]) || 1;
    lines.set(key, {
      key,
      place,
      ships: [sh],
      entrance,
      toward: [(entrance[0] - before[0]) / len, (entrance[1] - before[1]) / len],
    });
  }
  const places = new Map<string, QueuePlace>();
  const spots = new Map<string, string>();
  const byPlace = new Map<string, Line[]>();
  for (const line of lines.values()) byPlace.set(line.place, [...(byPlace.get(line.place) ?? []), line]);
  for (const [place, group] of byPlace) {
    group.sort((a, b) => (a.key < b.key ? -1 : 1));
    // Ships held with no place (where they are) only keep clear of their own line: they are far apart anyway.
    const shared = place !== 'null';
    const taken = new Map<string, XY[]>();
    const takenBy = (line: Line) => {
      const id = shared ? place : line.key;
      let list = taken.get(id);
      if (!list) taken.set(id, (list = shared ? [...(stops.get(place) ?? [])] : []));
      return list;
    };
    const waiting: { line: Line; sh: Shipment }[] = [];
    for (const line of group) {
      line.ships.sort((a, b) => a.voyage!.hold!.since - b.voyage!.hold!.since || a.id.localeCompare(b.id));
      const [head, ...rest] = line.ships;
      places.set(head.id, { km: head.voyage!.hold!.atKm, off: [0, 0] });
      takenBy(line).push(line.entrance);
      if (!shared) for (const sh of line.ships) takenBy(line).push(courseXY(sh, sh.voyage!.hold!.fromKm));
      for (const sh of rest) waiting.push({ line, sh });
    }
    const set = (line: Line, sh: Shipment, key: string, spot: XY) => {
      spots.set(sh.id, key);
      takenBy(line).push(spot);
      places.set(sh.id, { km: sh.voyage!.hold!.atKm, off: [spot[0] - line.entrance[0], spot[1] - line.entrance[1]] });
    };
    const clearOf = (line: Line, p: XY) =>
      takenBy(line).every((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) >= CLEAR * k);
    // Ships that have a spot keep it while it is still clear: another line's first ship or a ship stopping today may
    // need it. Then each ship without one takes the first free spot of its line's group.
    const fresh: typeof waiting = [];
    for (const w of waiting) {
      const key = kept.get(w.sh.id);
      const ij = key?.startsWith(`${w.line.key}|`) ? key.slice(w.line.key.length + 1).split(',').map(Number) : null;
      const valid = key && ij?.length === 2 && ij.every(Number.isInteger);
      const spot = valid ? gridPoint(centreOf(w.line, k), ij[0], ij[1], k) : null;
      if (key && spot && clearOf(w.line, spot)) set(w.line, w.sh, key, spot);
      else fresh.push(w);
    }
    fresh.sort((a, b) => a.sh.voyage!.hold!.since - b.sh.voyage!.hold!.since || a.sh.id.localeCompare(b.sh.id));
    const lists = new Map<string, { spots: Spot[]; next: number }>();
    for (const { line, sh } of fresh) {
      let list = lists.get(line.key);
      if (!list) lists.set(line.key, (list = { spots: groupSpots(line, k, waiting.length), next: 0 }));
      // Spots before `next` were taken or too near when looked at, and nothing has left since.
      while (list.next < list.spots.length && !clearOf(line, list.spots[list.next].at)) list.next += 1;
      const spot = list.spots[list.next] ?? list.spots[list.spots.length - 1];
      set(line, sh, spot.key, spot.at);
    }
  }
  return { places, spots };
}

/** A ship's point `km` from the end of its course, on the map. */
function courseXY(sh: Shipment, km: number): XY {
  return project(...pointOnCourse(sh, km).lonLat);
}

/** The land as drawn, in map units. */
const LAND_XY: XY[][] = LAND.map((poly) => poly.map(([lon, lat]) => project(lon, lat)));

/** Whether a map point is on the land as drawn. */
export function onLand([x, y]: XY): boolean {
  return LAND_XY.some((poly) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  });
}
