import { DETOUR_EDGES, PORTS, route, SEA_EDGES, SEA_NODES, seaDistances, type PortId } from '../../rules/world';
import { LAND } from './land';
import { project, projectPath, type XY } from './projection';

function inside([x, y]: XY, poly: XY[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const PANAMA_CANAL = { minLon: -81, maxLon: -77, minLat: 6, maxLat: 10.5 };

function unproject([x, y]: XY): [number, number] {
  const lon = (x / 1000) * 360 - 25;
  return [lon > 180 ? lon - 360 : lon, 90 - (y / 500) * 180];
}

describe('land', () => {
  it('sea routes stay off the drawn land, apart from the Panama Canal', () => {
    const polys = LAND.map((poly) => poly.map(([lon, lat]) => project(lon, lat)));
    const ids = Object.keys(PORTS) as PortId[];
    const onLand: string[] = [];
    for (const a of ids) {
      for (const b of ids) {
        if (a >= b) continue;
        // Port pins sit on the coast, and some (Hamburg) a little inland, so skip a small circle around each end.
        const ends = [a, b].map((id) => project(PORTS[id].lon, PORTS[id].lat));
        for (const piece of projectPath(route(a, b).waypoints)) {
          for (let i = 1; i < piece.length; i++) {
            for (let k = 0; k <= 40; k++) {
              const p: XY = [
                piece[i - 1][0] + ((piece[i][0] - piece[i - 1][0]) * k) / 40,
                piece[i - 1][1] + ((piece[i][1] - piece[i - 1][1]) * k) / 40,
              ];
              if (ends.some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 6)) continue;
              const [lon, lat] = unproject(p);
              const c = PANAMA_CANAL;
              if (lon >= c.minLon && lon <= c.maxLon && lat >= c.minLat && lat <= c.maxLat) continue;
              if (polys.some((poly) => inside(p, poly))) onLand.push(`${a}-${b} at ${lon.toFixed(1)},${lat.toFixed(1)}`);
            }
          }
        }
      }
    }
    expect(onLand).toEqual([]);
  });

  it('Laem Chabang sits on the coast of the carved gulf', () => {
    const polys = LAND.map((poly) => poly.map(([lon, lat]) => project(lon, lat)));
    for (const id of ['lchOff', 'gulfThailandMouth']) {
      const [lon, lat] = SEA_NODES[id];
      expect(polys.some((poly) => inside(project(lon, lat), poly))).toBe(false);
    }
  });
  it('the detour lanes stay off the drawn land', () => {
    const polys = LAND.map((poly) => poly.map(([lon, lat]) => project(lon, lat)));
    const ids = Object.keys(PORTS) as PortId[];
    const onLand: string[] = [];
    const check = (name: string, lonLats: [number, number][], ends: XY[]) => {
      for (const piece of projectPath(lonLats)) {
        for (let i = 1; i < piece.length; i++) {
          for (let k = 0; k <= 40; k++) {
            const p: XY = [
              piece[i - 1][0] + ((piece[i][0] - piece[i - 1][0]) * k) / 40,
              piece[i - 1][1] + ((piece[i][1] - piece[i - 1][1]) * k) / 40,
            ];
            if (ends.some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < 6)) continue;
            const [lon, lat] = unproject(p);
            if (polys.some((poly) => inside(p, poly))) onLand.push(`${name} at ${lon.toFixed(1)},${lat.toFixed(1)}`);
          }
        }
      }
    };
    const at = (id: string): [number, number] =>
      id in PORTS ? [PORTS[id as PortId].lon, PORTS[id as PortId].lat] : SEA_NODES[id];
    for (const [a, b] of DETOUR_EDGES) check(`${a}-${b}`, [at(a), at(b)], []);
    // Every course with Malacca closed that takes the strait, from port to port.
    for (const to of ids) {
      const { next } = seaDistances(to, ['malacca']);
      for (const from of ids) {
        if (from === to) continue;
        const path = [from as string];
        while (path.at(-1) !== to) path.push(next.get(path.at(-1)!)!);
        if (!path.includes('sunda')) continue;
        const ends = [from, to].map((id) => project(PORTS[id as PortId].lon, PORTS[id as PortId].lat));
        check(`${from}-${to}`, path.map(at), ends);
      }
    }
    expect(onLand).toEqual([]);
  });

  it('a detour sails no lane but the usual ones and the detour lanes, so it draws no line over land they avoid', () => {
    // A ship that waits or turns sails only sea lanes and detour lanes, turning back or on along the lane it is on.
    // Every sea lane is on some port's usual route, checked above with the drawn land; the detour lanes are checked
    // above too. A sea lane added for detours alone would show up here.
    const ids = Object.keys(PORTS) as PortId[];
    const usual = new Set<string>();
    for (const a of ids) {
      for (const b of ids) {
        if (a === b) continue;
        const n = route(a, b).nodeIds;
        for (let i = 1; i < n.length; i++) usual.add(`${n[i - 1]}|${n[i]}`).add(`${n[i]}|${n[i - 1]}`);
      }
    }
    expect(SEA_EDGES.filter(([a, b]) => !usual.has(`${a}|${b}`))).toEqual([]);
  });
});
