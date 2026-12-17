import { PORTS, type PortId } from '../../rules/world';
import { DOT_RADIUS, dotsUnderHeads, HEAD_RADIUS, HIT_RADIUS, hitRadius, hitTargets, nearestTarget, signAt, type RingTarget, type TagTarget } from './hits';
import { STRIP_PIN_SCALE } from './labels';
import { project } from './projection';

const CLUSTER: PortId[] = ['SIN', 'SGN', 'LCH', 'JKT'];

describe('nearestTarget', () => {
  it.each([
    ['laptop', false],
    ['phone', true],
  ])('each overlapping Southeast Asia pin wins a tap on its own head (%s)', (_name, compact) => {
    const k = compact ? STRIP_PIN_SCALE : 1;
    const r = HIT_RADIUS[compact ? 'compact' : 'laptop'];
    const targets = hitTargets(CLUSTER, [], k);
    // The hit areas really do overlap: some pair of heads is closer than one hit circle's diameter.
    const close = targets.some((a, i) => targets.slice(i + 1).some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 2 * r));
    expect(close).toBe(true);
    for (const t of targets) expect(nearestTarget(targets, t.x, t.y, r)).toBe(t.port);
  });

  it('a tap between two heads goes to the nearer one', () => {
    const targets = hitTargets(['SGN', 'LCH'], [], 1);
    const [a, b] = targets;
    const nearA = { x: a.x + (b.x - a.x) * 0.4, y: a.y + (b.y - a.y) * 0.4 };
    expect(nearestTarget(targets, nearA.x, nearA.y, HIT_RADIUS.laptop)).toBe(a.port);
    const nearB = { x: a.x + (b.x - a.x) * 0.6, y: a.y + (b.y - a.y) * 0.6 };
    expect(nearestTarget(targets, nearB.x, nearB.y, HIT_RADIUS.laptop)).toBe(b.port);
  });

  it('a tap outside every hit circle hits nothing', () => {
    const targets = hitTargets(['SYD'], ['DUR'], 1);
    expect(nearestTarget(targets, 10, 40, HIT_RADIUS.laptop)).toBeNull();
  });

  it('a plain port is hit at its dot, a pin at its head', () => {
    const [pin, port] = hitTargets(['SYD'], ['DUR'], 1);
    const [sx, sy] = project(PORTS.SYD.lon, PORTS.SYD.lat);
    const [dx, dy] = project(PORTS.DUR.lon, PORTS.DUR.lat);
    expect(pin.x).toBeCloseTo(sx);
    expect(pin.y).toBeLessThan(sy);
    expect(port).toMatchObject({ port: 'DUR', x: dx, y: dy });
  });

  it('hit circles are 36 map units across on a laptop and 62 on the phone', () => {
    expect(HIT_RADIUS.laptop * 2).toBe(36);
    expect(HIT_RADIUS.compact * 2).toBe(62);
  });
});

describe('dotsUnderHeads', () => {
  it.each([1, STRIP_PIN_SCALE])("finds Shanghai's dot under the Taipei pin's head, and no dot far from a head (k %s)", (k) => {
    expect(dotsUnderHeads(['TPE'], ['SHA', 'SYD', 'RTM'], k)).toEqual(['SHA']);
    expect(dotsUnderHeads(['SYD'], ['SHA', 'RTM'], k)).toEqual([]);
  });
});

describe('hitRadius', () => {
  it('keeps 62 units on a phone strip drawn big enough, and before layout', () => {
    expect(hitRadius(true, 0.54)).toBe(31);
    expect(hitRadius(true, null)).toBe(31);
  });

  it('grows on a smaller phone strip so a hit circle stays at least 32 px across', () => {
    for (const s of [0.5, 0.45, 0.341]) {
      const r = hitRadius(true, s);
      expect(r).toBeGreaterThan(31);
      expect(r * 2 * s, `s ${s}`).toBeGreaterThanOrEqual(32);
      expect(r * 2 * s, `s ${s}`).toBeLessThan(32.2);
    }
  });

  it('keeps 36 units on a laptop map drawn big enough, and before layout', () => {
    expect(hitRadius(false, 1)).toBe(18);
    expect(hitRadius(false, null)).toBe(18);
  });

  it('grows on a smaller laptop map so a hit circle stays at least 32 px across', () => {
    // About how the map is drawn at 1024 px and at 800 px, just above the phone layout.
    for (const s of [0.652, 0.428]) {
      const r = hitRadius(false, s);
      expect(r).toBeGreaterThan(18);
      expect(r * 2 * s, `s ${s}`).toBeGreaterThanOrEqual(32);
      expect(r * 2 * s, `s ${s}`).toBeLessThan(32.2);
    }
  });
});

describe('signAt', () => {
  const tag = (id: string, x: number, y: number, w = 80, h = 16): TagTarget => ({ id, eventId: `ev-${id}`, x, y, w, h });
  const ring = (place: string, x: number, y: number, eventIds = [`ev-${place}`]): RingTarget => ({ place, eventIds, x, y, r: 7 });

  it('a tap on a tag is that tag, at no distance; where two tags overlap the one drawn last, on top, wins', () => {
    const tags = [tag('a', 100, 100), tag('b', 150, 108)];
    expect(signAt(tags, [], 120, 105, 18)).toEqual({ tag: tags[0], gap: 0 });
    expect(signAt(tags, [], 160, 110, 18)).toEqual({ tag: tags[1], gap: 0 });
  });

  it('a tag reaches past its edge until it is `reach` × 2 tall, and a tap there is as far from it as from its edge', () => {
    const tags = [tag('a', 100, 100)];
    // 16 tall, so 10 more above and below for a 36-unit target.
    expect(signAt(tags, [], 140, 91, 18)).toEqual({ tag: tags[0], gap: 9 });
    expect(signAt(tags, [], 140, 125, 18)).toEqual({ tag: tags[0], gap: 9 });
    expect(signAt(tags, [], 140, 89, 18)).toBeNull();
    // Not beside it: it is wide enough already.
    expect(signAt(tags, [], 99, 108, 18)).toBeNull();
  });

  it("a gate ring is hit within `reach` of its centre, or its own radius if that's more, and counts from its edge", () => {
    const rings = [ring('suez', 300, 200)];
    expect(signAt([], rings, 300, 200, 18)).toEqual({ ring: rings[0], gap: 0 });
    expect(signAt([], rings, 315, 200, 18)).toEqual({ ring: rings[0], gap: 8 });
    expect(signAt([], rings, 319, 200, 18)).toBeNull();
    expect(signAt([], rings, 306, 200, 4)).toEqual({ ring: rings[0], gap: 0 });
  });

  it('the sign nearest a tap wins; a tag on top wins outright', () => {
    const tags = [tag('a', 100, 100)];
    const rings = [ring('suez', 140, 128)];
    expect(signAt(tags, rings, 140, 120, 18)).toEqual({ ring: rings[0], gap: 1 });
    expect(signAt(tags, rings, 140, 117, 18)).toEqual({ tag: tags[0], gap: 1 });
    expect(signAt(tags, [ring('suez', 140, 110)], 140, 110, 18)).toEqual({ tag: tags[0], gap: 0 });
  });
});

describe('hitTargets', () => {
  it("each target knows the radius of what is drawn there: a pin's head or a port's dot", () => {
    const [pin, port] = hitTargets(['SYD'], ['DUR'], 2);
    expect(pin.r).toBe(HEAD_RADIUS * 2);
    expect(port.r).toBe(DOT_RADIUS * 2);
  });
});
