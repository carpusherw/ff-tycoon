import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createGameStore, useGameState, type GameStore } from '../../app/store';
import { listOf, t, tn, type Lang } from '../../i18n';
import { I18nProvider } from '../../i18n/I18nProvider';
import { closuresOn } from '../../rules/eventStep';
import type { GateId, MarketEvent } from '../../rules/marketEvents';
import { addAgent, openOffice, signAgent } from '../../rules/network';
import { createGame } from '../../rules/newGame';
import { dismissCard } from '../../rules/software';
import { stepDay } from '../../rules/step';
import { ship } from '../../rules/testShips';
import type { GameState, Shipment, ShipmentStatus } from '../../rules/types';
import { departNow, holdShip, kmLeft, lateDays, passesGate, pointOnCourse } from '../../rules/voyage';
import { coords, HOME_PORTS, PORTS, route, type PortId } from '../../rules/world';
import { useHotkeys } from '../useHotkeys';
import { DOT_RADIUS, HEAD_RISE, hitTargets, laptopViewTop } from './hits';
import { DEFAULT_OBSTACLES, NEWS_OBSTACLE, STRIP_PIN_SCALE, type Box } from './labels';
import { pointAlong, project, projectPath } from './projection';
import { MAP_SHIPS, WorldMap, type WorldMapProps } from './WorldMap';

function shipment(id: string, status: ShipmentStatus, fromPortId: string, toPortId: string): Shipment {
  const atSea = status === 'atSea';
  return {
    id,
    kind: 'sale',
    customerId: 'c1',
    sellingOfficeId: 'o1',
    direction: 'export',
    fromPortId,
    toPortId,
    origin: { kind: 'office', officeId: 'o1' },
    destination: { kind: 'agent', agentId: 'a1' },
    status,
    margin: 500,
    agentShare: 0,
    localCharges: 0,
    chargesPaid: false,
    departDay: atSea ? 10 : null,
    arriveDay: atSea ? 30 : null,
    agentReadyDay: null,
    arrived: false,
    paid: false,
    arrivalDone: false, voyage: null, readyDay: null,
  };
}

function gameWithShipments(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.day = 15;
  s.shipments.push(
    shipment('s1', 'atSea', 'TPE', 'LAX'),
    shipment('s2', 'atSea', 'RTM', 'NYC'),
    shipment('s3', 'origin', 'TPE', 'SHA'),
  );
  return s;
}

function mount(state: GameState, lang: Lang = 'en', fraction = 0, compact = false, ticker?: WorldMapProps['ticker']) {
  return render(
    <I18nProvider lang={lang}>
      <WorldMap
        state={state}
        fraction={() => fraction}
        compact={compact}
        store={createGameStore(state)}
        viewedOfficeId={state.offices[0].id}
        onSelectOffice={() => {}}
        onOfficeOpened={() => {}}
        popupVariant={compact ? 'sheet' : 'anchored'}
        ticker={ticker}
      />
    </I18nProvider>,
  );
}

/** The text a port is named with on the map (pin bubble or plain label), or null when it has none. */
function portLabel(container: HTMLElement, port: string): string | null {
  return container.querySelector(`[data-port="${port}"] .pin-city, [data-port="${port}"] .port-label`)?.textContent ?? null;
}

describe('WorldMap', () => {
  it('one ship per shipment at sea', () => {
    const { container } = mount(gameWithShipments());
    expect(screen.getAllByTestId('ship')).toHaveLength(2);
    const svg = container.querySelector('svg.world-map');
    expect(svg).toHaveAttribute('viewBox', '0 30 1000 360');
    expect(svg).toHaveAttribute('preserveAspectRatio', 'xMidYMid meet');
    // A dashed route for each ship at sea (the Atlantic one is drawn in two pieces).
    expect(container.querySelectorAll('[data-route="s1"] .route-dots')).toHaveLength(1);
    expect(container.querySelectorAll('[data-route="s2"] .route-dots')).toHaveLength(2);
    expect(container.querySelectorAll('[data-route="s3"]')).toHaveLength(0);
  });

  it('a ship moves by its distance along the course, and an undisturbed one starts and ends where it did', () => {
    // Taipei to Los Angeles across the Pacific, and Rotterdam to New York across the map's seam.
    for (const [id, from, to] of [
      ['s1', 'TPE', 'LAX'],
      ['s2', 'RTM', 'NYC'],
    ] as const) {
      const s = gameWithShipments();
      const sh = s.shipments.find((x) => x.id === id)!;
      const shipEl = (day: number, fraction: number) => {
        s.day = day;
        const { unmount } = mount(s, 'en', fraction);
        const el = screen.getAllByTestId('ship').find((e) => e.getAttribute('data-ship') === id)!;
        const out = { move: el.getAttribute('transform'), turn: el.querySelector('.ship-turn')!.getAttribute('transform') };
        unmount();
        return out;
      };
      // Day 15.5 of a day-10 to day-30 voyage: halfway between day 15's and day 16's distance left, on its course.
      const km = (kmLeft(sh, 15) + kmLeft(sh, 16)) / 2;
      const [x, y] = project(...pointOnCourse(sh, km).lonLat);
      expect(shipEl(15, 0.5).move, `${from} → ${to}`).toBe(`translate(${x.toFixed(2)},${y.toFixed(2)})`);
      // Where the map drew it before ships knew their course: by time along the drawn lane, at its two ends.
      const lane = projectPath(route(from, to).waypoints);
      const before = (share: number) => {
        const pose = pointAlong(lane, share);
        const left = Math.abs(pose.angle) > 90;
        const norm = (deg: number) => ((((deg + 540) % 360) + 360) % 360) - 180;
        const tilt = Math.max(-20, Math.min(20, norm(left ? 180 - pose.angle : pose.angle)));
        return {
          move: `translate(${pose.x.toFixed(2)},${pose.y.toFixed(2)})`,
          turn: `scale(${left ? -1 : 1},1) rotate(${tilt.toFixed(1)})`,
        };
      };
      expect(shipEl(10, 0), `${from} → ${to} leaving`).toEqual(before(0));
      expect(shipEl(29, 1), `${from} → ${to} landing`).toEqual(before(1));
    }
  });

  it('labels follow the language', () => {
    mount(gameWithShipments(), 'zh-Hant');
    const office = screen.getByTestId('pin-office');
    expect(within(office).getByText('台北')).toBeInTheDocument();
    expect(screen.queryByText('Taipei')).not.toBeInTheDocument();
  });

  it('on the phone, a plain port with a ship at sea is named in the language', () => {
    const s = gameWithShipments();
    s.shipments.push(shipment('s4', 'atSea', 'TPE', 'SZX'));
    const { container } = mount(s, 'zh-Hant', 0, true);
    expect(portLabel(container, 'SZX')).toBe('深圳');
    // RTM and NYC are plain ports too, both with the Atlantic ship.
    expect(portLabel(container, 'RTM')).toBe('鹿特丹');
    expect(portLabel(container, 'NYC')).toBe('紐約');
  });

  it('on the phone, a quiet plain port has no label', () => {
    const { container } = mount(gameWithShipments(), 'en', 0, true);
    expect(container.querySelector('[data-port="SYD"] circle.port')).toBeInTheDocument();
    expect(portLabel(container, 'SYD')).toBeNull();
    // Office and agents are always named.
    expect(portLabel(container, 'TPE')).toBe('Taipei');
    expect(portLabel(container, 'LAX')).toBe('Los Angeles');
  });

  it('on a laptop, every port has its label', () => {
    const { container } = mount(gameWithShipments());
    for (const [id, port] of Object.entries(PORTS)) {
      expect(portLabel(container, id)).toBe(t('en', port.cityKey));
    }
  });

  it('shows the office and every agent as pins', () => {
    const s = gameWithShipments();
    mount(s);
    expect(screen.getAllByTestId('pin-office')).toHaveLength(1);
    expect(screen.getAllByTestId('pin-agent')).toHaveLength(s.agents.length);
    expect(screen.getByText('Ships at sea: 2')).toBeInTheDocument();
  });
});

/** The map over a live store, the way the game screen shows it. */
function LiveMap({ store, ...props }: { store: GameStore } & Partial<WorldMapProps>) {
  const state = useGameState(store, (x) => x);
  return (
    <WorldMap
      state={state}
      store={store}
      fraction={() => 0}
      viewedOfficeId={state.offices[0].id}
      onSelectOffice={() => {}}
      onOfficeOpened={() => {}}
      popupVariant={props.compact ? 'sheet' : 'anchored'}
      {...props}
    />
  );
}

function mountLive(store: GameStore, props: Partial<WorldMapProps> = {}, lang: Lang = 'en') {
  return render(
    <I18nProvider lang={lang}>
      <LiveMap store={store} {...props} />
    </I18nProvider>,
  );
}

function richGame(): GameState {
  const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' });
  s.cash = 1_000_000;
  return s;
}

/**
 * Draws the map at 1 CSS px per map unit from the page's top left corner, so a click's clientX is a map x and its
 * clientY a map y less the view's top (30 on a laptop, −2 on the phone strip), which it returns.
 */
function unitScale(container: HTMLElement): number {
  const svg = container.querySelector('svg.world-map')!;
  const [x, y, width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, right: width, bottom: height, width, height, x: 0, y: 0, toJSON: () => ({}) });
  expect(x).toBe(0);
  return y;
}

const pinButton = (container: HTMLElement, port: string) =>
  container.querySelector<SVGGElement>(`[role="button"][data-port="${port}"]`)!;

const uncovered = (s: GameState) =>
  (Object.keys(PORTS) as PortId[]).find((p) => !s.offices.some((o) => o.portId === p) && !s.agents.some((a) => a.portId === p))!;

describe('WorldMap pins and ports', () => {
  it("agent pin shows the agent's name", () => {
    for (const compact of [false, true]) {
      const s = richGame();
      const { unmount } = mount(s, 'en', 0, compact);
      const pins = screen.getAllByTestId('pin-agent');
      expect(pins).toHaveLength(s.agents.length);
      for (const agent of s.agents) {
        const pin = pins.find((p) => p.getAttribute('data-port') === agent.portId)!;
        expect(pin.querySelector('.pin-city'), `compact ${compact}`).toHaveTextContent(t('en', PORTS[agent.portId as PortId].cityKey));
        expect(pin.querySelector('.pin-sub'), `compact ${compact}`).toHaveTextContent(agent.name);
      }
      unmount();
    }
  });

  it('on a crowded phone strip an agent label shows the city and the name together, or not at all', () => {
    const s = richGame();
    s.cash = 10_000_000;
    for (const p of Object.keys(PORTS) as PortId[]) signAgent(s, p);
    mount(s, 'en', 0, true);
    const pins = screen.getAllByTestId('pin-agent');
    expect(pins).toHaveLength(Object.keys(PORTS).length - 1);
    for (const pin of pins) {
      const agent = s.agents.find((a) => a.portId === pin.getAttribute('data-port'))!;
      const city = pin.querySelector('.pin-city');
      const sub = pin.querySelector('.pin-sub');
      expect(Boolean(city), agent.portId).toBe(Boolean(sub));
      if (sub) expect(sub).toHaveTextContent(agent.name);
      // A hidden label leaves the pin a named button.
      expect(pin).toHaveAccessibleName(t('en', 'map.agentPin', { city: t('en', PORTS[agent.portId as PortId].cityKey), name: agent.name }));
    }
  });

  it('Space on a focused pin pauses the game and opens no popup; Enter opens it', () => {
    const s = richGame();
    expect(signAgent(s, 'SYD')).toEqual({ ok: true });
    const store = createGameStore(s);
    const onSpace = vi.fn();
    function PauseKey() {
      useHotkeys(true, { space: onSpace });
      return null;
    }
    const { container } = render(
      <I18nProvider lang="en">
        <PauseKey />
        <LiveMap store={store} />
      </I18nProvider>,
    );
    const plain = uncovered(store.getState());
    const agent = store.getState().agents.find((a) => a.portId === 'SYD')!.portId;
    for (const port of [plain, agent]) {
      pinButton(container, port).focus();
      fireEvent.keyDown(pinButton(container, port), { key: ' ', code: 'Space' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
    expect(onSpace).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(pinButton(container, plain), { key: 'Enter', code: 'Enter' });
    expect(screen.getByRole('dialog', { name: t('en', PORTS[plain].cityKey) })).toBeInTheDocument();
    expect(onSpace).toHaveBeenCalledTimes(2);
  });

  it('an own-office pin switches office without a popup', () => {
    const store = createGameStore(richGame());
    const second = uncovered(store.getState());
    store.update((s) => {
      openOffice(s, second);
    });
    const [home, opened] = store.getState().offices;
    const onSelectOffice = vi.fn();
    const { container } = mountLive(store, { onSelectOffice, viewedOfficeId: home.id });
    expect(screen.getAllByTestId('pin-office')).toHaveLength(2);
    expect(pinButton(container, home.portId)).toHaveClass('is-viewed');
    expect(pinButton(container, opened.portId)).not.toHaveClass('is-viewed');

    fireEvent.click(pinButton(container, opened.portId));
    expect(onSelectOffice).toHaveBeenCalledWith(opened.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.keyDown(pinButton(container, home.portId), { key: 'Enter' });
    expect(onSelectOffice).toHaveBeenLastCalledWith(home.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['laptop', false],
    ['phone', true],
  ])('pins and ports are focusable buttons with a hit area of at least 32 px (%s)', (_name, compact) => {
    const store = createGameStore(richGame());
    const { container } = mountLive(store, { compact });
    for (const port of Object.keys(PORTS)) {
      const buttons = container.querySelectorAll(`[role="button"][data-port="${port}"]`);
      expect(buttons, port).toHaveLength(1);
      expect(buttons[0]).toHaveAttribute('tabindex', '0');
      expect(buttons[0]).toHaveAccessibleName();
      // At least 36 map units on a laptop and 56 on the phone strip; both grow where the map is drawn too small for 32 px.
      const hit = container.querySelector(`.pin-hit[data-hit="${port}"]`);
      expect(Number(hit?.getAttribute('r')) * 2, port).toBeGreaterThanOrEqual(compact ? 56 : 36);
    }
    // Enter opens a plain port's popup.
    const plain = uncovered(store.getState());
    fireEvent.keyDown(pinButton(container, plain), { key: 'Enter' });
    expect(screen.getByRole('dialog', { name: t('en', PORTS[plain].cityKey) })).toBeInTheDocument();
  });

  it('the legend shows the office and agent counts and no region count', () => {
    const store = createGameStore(richGame());
    const { container } = mountLive(store);
    const legend = container.querySelector('.map-legend')!;
    expect(legend).toHaveTextContent('Your offices · 1');
    expect(legend).toHaveTextContent(`Agents · ${store.getState().agents.length}`);
    expect(legend.textContent).not.toMatch(/region/i);
    expect(legend.querySelectorAll(':scope > span')).toHaveLength(2);
  });

  it('the legend follows the language', () => {
    const store = createGameStore(richGame());
    const { container } = mountLive(store, {}, 'zh-Hant');
    expect(container.querySelector('.map-legend')).toHaveTextContent(`你的辦公室 · 1國外代理 · ${store.getState().agents.length}`);
  });

  it.each([
    ['laptop', false],
    ['phone', true],
  ])('each of the four overlapping Southeast Asia pins opens its own popup (%s)', (_name, compact) => {
    const store = createGameStore(richGame());
    const cluster: PortId[] = ['SIN', 'SGN', 'LCH', 'JKT'];
    store.update((s) => {
      for (const p of cluster) if (!s.agents.some((a) => a.portId === p)) signAgent(s, p);
    });
    const { container } = mountLive(store, { compact });
    const viewTop = unitScale(container);
    const targets = hitTargets(cluster, [], compact ? STRIP_PIN_SCALE : 1);
    // Where the four hit circles overlap, the last one drawn is on top and takes every click there.
    const top = [...container.querySelectorAll('.pin-hit')]
      .filter((c) => cluster.includes(c.getAttribute('data-hit') as PortId))
      .at(-1)!;
    for (const target of targets) {
      fireEvent.click(top, { clientX: target.x, clientY: target.y - viewTop });
      expect(screen.getByRole('dialog', { name: t('en', PORTS[target.port].cityKey) })).toBeInTheDocument();
    }
  });

  it.each([
    ['laptop', false],
    ['phone', true],
  ])("from every home port, a tap at each other port's own centre opens that port (%s)", (_name, compact) => {
    for (const home of HOME_PORTS) {
      const s = createGame({ seed: 1, homePortId: home, mode: 'normal' });
      s.cash = 1_000_000;
      const { container, unmount } = mountLive(createGameStore(s), { compact });
      const viewTop = unitScale(container);
      const svg = container.querySelector('svg.world-map')!;
      // Pins and plain ports alike are tapped where the port is.
      for (const port of (Object.keys(PORTS) as PortId[]).filter((p) => p !== home)) {
        const [x, y] = project(PORTS[port].lon, PORTS[port].lat);
        fireEvent.click(svg, { clientX: x, clientY: y - viewTop });
        expect(screen.getByRole('dialog', { name: t('en', PORTS[port].cityKey) }), `${home} game, ${port}`).toBeInTheDocument();
      }
      unmount();
    }
    // 5 home ports × 22 taps runs in about 1 s alone but can pass Vitest's 5 s default when every worker runs at once.
  }, 15_000);

  it.each([
    ['laptop', false],
    ['phone', true],
  ])('a port dot inside a pin head is drawn above the pin, and a tap on it opens that port (%s)', (_name, compact) => {
    // In a Taipei game Shanghai's dot falls inside the Taipei pin's head.
    const { container } = mountLive(createGameStore(richGame()), { compact });
    const viewTop = unitScale(container);
    const pin = pinButton(container, 'TPE');
    const over = container.querySelectorAll('.map-dots-over circle.port');
    const sha = container.querySelector('.map-dots-over circle.port[data-dot-for="SHA"]');
    expect(sha).toBeInTheDocument();
    expect(pin.compareDocumentPosition(sha!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const [x, y] = project(PORTS.SHA.lon, PORTS.SHA.lat);
    expect(sha).toHaveAttribute('cx', String(x));
    expect(sha).toHaveAttribute('cy', String(y));
    // Only dots a head covers are drawn again; the rest stay under the pins.
    expect(over.length).toBeLessThan(5);
    fireEvent.click(sha!, { clientX: x, clientY: y - viewTop });
    expect(screen.getByRole('dialog', { name: 'Shanghai' })).toBeInTheDocument();
  });

  it.each([
    ['laptop', false],
    ['phone', true],
  ])("from every home port, a tap on a pin's head opens that pin (%s)", (_name, compact) => {
    const k = compact ? STRIP_PIN_SCALE : 1;
    let tapped = 0;
    for (const home of HOME_PORTS) {
      const s = createGame({ seed: 1, homePortId: home, mode: 'normal' });
      s.cash = 1_000_000;
      const onSelectOffice = vi.fn();
      const { container, unmount } = mountLive(createGameStore(s), { compact, onSelectOffice });
      const viewTop = unitScale(container);
      const svg = container.querySelector('svg.world-map')!;
      const pins: [PortId, string | null][] = [
        [home, s.offices[0].id],
        ...s.agents.map((a): [PortId, null] => [a.portId as PortId, null]),
      ];
      for (const [port, officeId] of pins) {
        const [x, y] = project(PORTS[port].lon, PORTS[port].lat);
        const head: [number, number] = [x, y - HEAD_RISE * k];
        // A head right on another port's dot gives that spot to the dot.
        const onADot = (Object.keys(PORTS) as PortId[]).some((p) => {
          const [px, py] = project(PORTS[p].lon, PORTS[p].lat);
          return Math.hypot(px - head[0], py - head[1]) <= DOT_RADIUS * k;
        });
        if (onADot) continue;
        fireEvent.click(svg, { clientX: head[0], clientY: head[1] - viewTop });
        const where = `${home} game, ${port}`;
        if (officeId) expect(onSelectOffice, where).toHaveBeenLastCalledWith(officeId);
        else expect(screen.getByRole('dialog', { name: t('en', PORTS[port].cityKey) }), where).toBeInTheDocument();
        tapped++;
      }
      unmount();
    }
    // Only a head sitting right on another dot is skipped.
    expect(tapped).toBeGreaterThanOrEqual(HOME_PORTS.length * 3 - 1);
  });

  it('a touch on a port dot under a pin head opens the port, though the browser nudges the click toward the pin', () => {
    // In a Taipei game Shanghai's dot sits just under the Taipei pin's head.
    const store = createGameStore(richGame());
    const onSelectOffice = vi.fn();
    const { container } = mountLive(store, { compact: true, onSelectOffice });
    const viewTop = unitScale(container);
    const svg = container.querySelector('svg.world-map')!;
    const [x, y] = project(PORTS.SHA.lon, PORTS.SHA.lat);
    // Chrome's touch adjustment moved a real tap like this 9 map units up, onto the pin.
    fireEvent.pointerDown(svg, { pointerType: 'touch', clientX: x, clientY: y - viewTop });
    fireEvent.click(svg, { clientX: x, clientY: y - viewTop - 9 });
    expect(screen.getByRole('dialog', { name: 'Shanghai' })).toBeInTheDocument();
    expect(onSelectOffice).not.toHaveBeenCalled();
    // A mouse click is taken where it lands.
    fireEvent.pointerDown(svg, { pointerType: 'mouse', clientX: x, clientY: y - viewTop - 9 });
    fireEvent.click(svg, { clientX: x, clientY: y - viewTop - 9 });
    expect(onSelectOffice).toHaveBeenCalledWith(store.getState().offices[0].id);
  });

  it('clicking the open pin again or empty map closes the popup and focus goes back to the pin', () => {
    const s = richGame();
    expect(signAgent(s, 'SYD')).toEqual({ ok: true });
    const store = createGameStore(s);
    const { container } = mountLive(store);
    const agent = store.getState().agents.find((a) => a.portId === 'SYD')!;
    fireEvent.click(pinButton(container, agent.portId));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(pinButton(container, agent.portId));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pinButton(container, agent.portId)).toHaveFocus();

    fireEvent.click(pinButton(container, agent.portId));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(container.querySelector('.map-sea')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(pinButton(container, agent.portId)).toHaveFocus();
  });
});

describe('WorldMap phone strip', () => {
  /** The strip's layout as a 375 px phone draws it: a 340 px window onto a 540 px map. */
  function phoneStrip() {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(340);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(540);
    return vi.spyOn(Element.prototype, 'scrollTo');
  }
  /** A port's x on the 540 px map. */
  const xOnStrip = (port: PortId) => (project(PORTS[port].lon, PORTS[port].lat)[0] / 1000) * 540;
  /** Where the strip scrolls to centre a port, kept to the strip's scroll range [0, 540 − 340]. */
  const centred = (port: PortId) => Math.max(0, Math.min(xOnStrip(port) - 170, 200));

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** A Taipei company with offices in Singapore (mid-map), Rotterdam (left edge) and New York (right edge). */
  function fourOffices() {
    const store = createGameStore(richGame());
    store.update((s) => {
      for (const p of ['SIN', 'RTM', 'NYC'] as PortId[]) openOffice(s, p);
    });
    return store;
  }

  it('compact map scrolls to the viewed office: at once on first mount, smoothly on each switch', () => {
    const scrollTo = phoneStrip();
    const store = fourOffices();
    const offices = store.getState().offices;
    const { container, rerender } = mountLive(store, { compact: true, viewedOfficeId: offices[0].id });
    const strip = container.querySelector<HTMLElement>('.map-strip')!;
    expect(strip).toContainElement(container.querySelector('svg.world-map'));
    // Taipei is mid-map, so it sits right in the middle; the first draw doesn't animate.
    expect(strip.scrollLeft).toBeCloseTo(xOnStrip('TPE') - 170);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: strip.scrollLeft, behavior: 'instant' });

    for (const office of offices.slice(1)) {
      const port = office.portId as PortId;
      rerender(
        <I18nProvider lang="en">
          <LiveMap store={store} compact viewedOfficeId={office.id} />
        </I18nProvider>,
      );
      expect(scrollTo, port).toHaveBeenLastCalledWith({ left: centred(port), behavior: 'smooth' });
      expect(strip.scrollLeft, port).toBeCloseTo(centred(port));
      // As close to the middle as the map allows, and the whole pin in view.
      expect(xOnStrip(port) - 16, port).toBeGreaterThanOrEqual(strip.scrollLeft);
      expect(xOnStrip(port) + 16, port).toBeLessThanOrEqual(strip.scrollLeft + 340);
    }
    // Singapore is centred; Rotterdam pins the strip to its left end and New York to its right end.
    expect(centred('SIN')).toBeCloseTo(xOnStrip('SIN') - 170);
    expect(centred('RTM')).toBe(0);
    expect(centred('NYC')).toBe(200);
  });

  it('with ports to keep in view, the strip moves just enough to show them, and back to the office without', () => {
    const scrollTo = phoneStrip();
    // Taipei's company with one agent in Rotterdam, near the map's left end: centred on Taipei, it is off screen.
    const store = createGameStore(richGame());
    store.update((s) => {
      s.agents = [];
      addAgent(s, 'RTM');
    });
    expect(xOnStrip('RTM')).toBeLessThan(centred('TPE'));
    const { container, rerender } = mountLive(store, { compact: true, keepInView: ['RTM'] });
    const strip = container.querySelector<HTMLElement>('.map-strip')!;
    const left = strip.scrollLeft;
    expect(left).toBeLessThan(centred('TPE'));
    for (const port of ['RTM', 'TPE'] as PortId[]) {
      expect(xOnStrip(port) - 16, port).toBeGreaterThanOrEqual(left);
      expect(xOnStrip(port) + 16, port).toBeLessThanOrEqual(left + 340);
    }

    // Without them it's centred on the office again, gliding there.
    rerender(
      <I18nProvider lang="en">
        <LiveMap store={store} compact />
      </I18nProvider>,
    );
    expect(scrollTo).toHaveBeenLastCalledWith({ left: centred('TPE'), behavior: 'smooth' });

    // Ports already in view move nothing.
    rerender(
      <I18nProvider lang="en">
        <LiveMap store={store} compact keepInView={['SGN']} />
      </I18nProvider>,
    );
    expect(strip.scrollLeft).toBeCloseTo(centred('TPE'));
  });

  it("ports too far apart to share the strip's window: the whole map, fitted to the strip, until they're cleared", () => {
    const scrollTo = phoneStrip();
    // The strip's height as drawn, which the fitted map keeps.
    const rect = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('map-strip')) return { height: 216.4, width: 340 } as DOMRect;
      return rect.call(this);
    });
    // Taipei's company with agents in Rotterdam (the map's left end) and New York (its right end).
    const store = createGameStore(richGame());
    store.update((s) => {
      s.agents = [];
      addAgent(s, 'RTM');
      addAgent(s, 'NYC');
    });
    expect(xOnStrip('NYC') - xOnStrip('RTM')).toBeGreaterThan(340);
    const agentScale = (c: HTMLElement) =>
      Number(/scale\(([\d.]+)\)/.exec(c.querySelector('[data-guide="agentPin"]')!.getAttribute('transform')!)![1]);
    const { container, rerender } = mountLive(store, { compact: true });
    const strip = container.querySelector<HTMLElement>('.map-strip')!;
    const closeScale = agentScale(container);
    expect(strip).not.toHaveClass('is-fitted');

    rerender(
      <I18nProvider lang="en">
        <LiveMap store={store} compact keepInView={['RTM', 'NYC']} />
      </I18nProvider>,
    );
    expect(strip).toHaveClass('is-fitted');
    // The same height, so nothing under it moves; the map is drawn at the strip's width, so nothing scrolls.
    expect(strip.style.height).toBe('216.4px');
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 0, behavior: 'instant' });
    // The map is drawn at 340 px instead of 540: the pins are drawn bigger on it, so on screen they keep about three
    // quarters of the size they have on the close view.
    const onScreen = (scale: number, width: number) => (scale * width) / 1000;
    expect(onScreen(agentScale(container), 340) / onScreen(closeScale, 540)).toBeCloseTo(0.75, 1);

    // Cleared: the close view again, centred on the office at once (the map just changed size; no glide).
    rerender(
      <I18nProvider lang="en">
        <LiveMap store={store} compact />
      </I18nProvider>,
    );
    expect(strip).not.toHaveClass('is-fitted');
    expect(strip.style.height).toBe('');
    expect(agentScale(container)).toBe(closeScale);
    expect(scrollTo).toHaveBeenLastCalledWith({ left: centred('TPE'), behavior: 'instant' });

    // Ports that fit keep the close view.
    rerender(
      <I18nProvider lang="en">
        <LiveMap store={store} compact keepInView={['RTM']} />
      </I18nProvider>,
    );
    expect(strip).not.toHaveClass('is-fitted');
    expect(scrollTo).toHaveBeenLastCalledWith({ left: expect.any(Number), behavior: 'smooth' });
    expect(strip.scrollLeft).toBeLessThan(xOnStrip('RTM'));
  });

  it('switching office under reduced motion jumps instead of gliding', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q === '(prefers-reduced-motion: reduce)',
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const scrollTo = phoneStrip();
    const store = fourOffices();
    const offices = store.getState().offices;
    const { rerender } = mountLive(store, { compact: true, viewedOfficeId: offices[0].id });
    rerender(
      <I18nProvider lang="en">
        <LiveMap store={store} compact viewedOfficeId={offices[3].id} />
      </I18nProvider>,
    );
    expect(scrollTo).toHaveBeenLastCalledWith({ left: 200, behavior: 'instant' });
  });

  it('laptop map has no strip', () => {
    const scrollTo = phoneStrip();
    const { container } = mountLive(createGameStore(richGame()));
    expect(container.querySelector('.map-strip')).not.toBeInTheDocument();
    expect(container.querySelector('svg.world-map')?.parentElement).toHaveClass('map-card');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('every hit circle is at least 32 px across at the size the map is drawn', () => {
    // A 491 px wide map (144% of a 341 px card): 62 map units would be only 30.4 px there.
    const drawn = { left: 0, top: 0, right: 491, bottom: 196.4, width: 491, height: 196.4, x: 0, y: 0, toJSON: () => ({}) };
    vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue(drawn as DOMRect);
    const { container } = mountLive(createGameStore(richGame()), { compact: true });
    const hits = container.querySelectorAll('.pin-hit');
    expect(hits).toHaveLength(Object.keys(PORTS).length);
    for (const hit of hits) {
      expect(Number(hit.getAttribute('r')) * 2 * (491 / 1000), hit.getAttribute('data-hit')!).toBeGreaterThanOrEqual(32);
    }
  });
});

describe('WorldMap news ticker', () => {
  /** Every pin bubble on the map, in map units. */
  const bubbles = (container: HTMLElement): (Box & { port: string })[] =>
    [...container.querySelectorAll<SVGRectElement>('.pin-bubble')].map((r) => ({
      port: r.closest('[data-label-for]')!.getAttribute('data-label-for')!,
      x: +r.getAttribute('x')!,
      y: +r.getAttribute('y')!,
      w: +r.getAttribute('width')!,
      h: +r.getAttribute('height')!,
    }));
  const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  /** A Rotterdam company with agents across northern Europe, so labels crowd the top of the map. */
  function northernGame() {
    const s = createGame({ seed: 1, homePortId: 'RTM', mode: 'normal' });
    for (const p of ['HAM', 'FXT'] as PortId[]) if (!s.agents.some((a) => a.portId === p)) addAgent(s, p);
    return s;
  }

  it('sits in the map card, and the labels keep clear of it', () => {
    for (const compact of [false, true]) {
      const box = NEWS_OBSTACLE[compact ? 'compact' : 'laptop'];
      const { container, unmount } = mount(northernGame(), 'en', 0, compact, <button type="button" className="news-ticker">News</button>);
      const card = container.querySelector('.map-card')!;
      expect(card.querySelector(':scope > .news-ticker')).not.toBeNull();
      const placed = bubbles(container);
      expect(placed.length).toBeGreaterThan(0);
      for (const b of placed) expect(overlaps(b, box), `${b.port} on ${compact ? 'the phone' : 'a laptop'}`).toBe(false);
      unmount();
    }
    // Without the ticker the phone's labels may use that band: one does here, so the test above means something.
    const { container } = mount(northernGame(), 'en', 0, true);
    expect(bubbles(container).some((b) => overlaps(b, NEWS_OBSTACLE.compact))).toBe(true);
  });

  it('in a laptop window under 1024 px the view reaches higher, as far as the ticker needs, and labels keep clear', () => {
    // An 800 px window: the map is 428 px wide, the ticker spans it from 148 px and ends 38 px below its top.
    const s = 428 / 1000;
    const ticker = { left: 148, right: 424, bottom: 38 };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const rect = (left: number, top: number, width: number, height: number) =>
        ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
      if (this.matches('svg.world-map')) {
        const [, , w, h] = this.getAttribute('viewBox')!.split(' ').map(Number);
        return rect(0, 0, 428, (428 * h) / w);
      }
      if (this.matches('.news-ticker')) return rect(ticker.left, 8, ticker.right - ticker.left, ticker.bottom - 8);
      if (this.matches('.map-tag')) return rect(0, 8, 138, 26);
      if (this.matches('.map-legend')) return rect(260, 130, 160, 20);
      return rect(0, 0, 0, 0);
    });
    for (const narrow of [true, false]) {
      vi.stubGlobal('matchMedia', (q: string) => ({
        matches: narrow && q === '(max-width: 1023px)',
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      const { container, unmount } = mount(northernGame(), 'en', 0, false, <button type="button" className="news-ticker">News</button>);
      const viewBox = container.querySelector('svg.world-map')!.getAttribute('viewBox');
      if (!narrow) {
        // From 1024 px up nothing changes.
        expect(viewBox).toBe('0 30 1000 360');
      } else {
        const top = laptopViewTop(ticker, s);
        expect(top).toBeLessThan(30);
        expect(viewBox).toBe(`0 ${top} 1000 ${390 - top}`);
        // The ticker's box in the higher view: no label under it.
        const band = { x: ticker.left / s, y: top, w: (ticker.right - ticker.left) / s, h: ticker.bottom / s };
        for (const b of bubbles(container)) expect(overlaps(b, band), b.port).toBe(false);
      }
      unmount();
      vi.unstubAllGlobals();
    }
    vi.restoreAllMocks();
  });
});

describe('WorldMap market events', () => {
  /** A Taipei game with events on and nothing scheduled, on `day`, with cash enough never to go bankrupt. */
  function eventsGame(day: number): GameState {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
    s.cash = 10_000_000;
    s.day = day;
    s.events!.schedule = [];
    s.customers.push({ id: 'c1', name: 'Acme Toys', officeId: 'o1', status: 'active' });
    return s;
  }
  let evNo = 0;
  /** A running (or announced) event, as the rules keep it. */
  function addEvent(s: GameState, over: Partial<MarketEvent> & Pick<MarketEvent, 'event' | 'startDay' | 'endDay'>): MarketEvent {
    const ev: MarketEvent = {
      id: `evt${(evNo += 1)}`,
      announcedDay: over.startDay - 1,
      turnDay: null,
      twist: null,
      gate: null,
      waters: null,
      portIds: [],
      shipmentIds: [],
      ship: null,
      carrier: null,
      form: 1, late: null,
      card: { head: { key: `ev.${over.event}.name` }, body: { key: `ev.${over.event}.name` }, you: { key: `ev.${over.event}.name` } },
      ...over,
    };
    s.events!.live.push(ev);
    return ev;
  }
  /** One of Acme Toys' ships, sailing `from` → `to` from today. */
  function sail(s: GameState, from: PortId, to: PortId): Shipment {
    const [sh] = ship(s, 1, 'origin', { fromPortId: from, toPortId: to, destination: { kind: 'agent', agentId: s.agents[0].id } });
    departNow(s, sh, closuresOn(s, s.day));
    return sh;
  }
  /** Plays `days` days, reading every card at once. */
  function play(s: GameState, days: number): void {
    for (let i = 0; i < days; i++) {
      stepDay(s);
      s.pauseReasons = [];
      while (s.cards.length > 0) dismissCard(s);
    }
  }
  /** The first day `sh`, sailing undisturbed, is past `gate`. */
  function dayPast(s: GameState, sh: Shipment, gate: GateId): number {
    let d = s.day;
    while (passesGate(sh, gate, d)) d++;
    return d;
  }
  /** A ship's two transforms as the map draws it on `state`'s day at `fraction`, and its tooltip and look. */
  function drawn(state: GameState, id: string, fraction = 0, lang: Lang = 'en') {
    const { container, unmount } = mount(state, lang, fraction);
    const el = container.querySelector<SVGGElement>(`[data-ship="${id}"]`)!;
    const out = {
      move: el.getAttribute('transform')!,
      turn: el.querySelector('.ship-turn')!.getAttribute('transform')!,
      title: el.querySelector('title')!.textContent,
      held: el.classList.contains('is-held'),
    };
    unmount();
    return out;
  }
  const xy = (move: string) => move.match(/translate\(([-\d.]+),([-\d.]+)\)/)!.slice(1).map(Number) as [number, number];
  const near = (a: string, b: string, within = 0.02) => Math.hypot(xy(a)[0] - xy(b)[0], xy(a)[1] - xy(b)[1]) <= within;
  const late = (lang: Lang, sh: Shipment, reason: string) =>
    tn(lang, 'map.shipLate', lateDays(sh), {
      ship: t(lang, 'map.ship', { customer: 'Acme Toys', from: t(lang, PORTS[sh.fromPortId as PortId].cityKey), to: t(lang, PORTS[sh.toPortId as PortId].cityKey) }),
      reason,
    });

  it('a waiting ship stays at the entrance and says why', () => {
    const s = eventsGame(380);
    const sh = sail(s, 'TPE', 'RTM');
    // Suez shuts a few days before the ship gets there, for 8 days: waiting beats sailing round Africa.
    const past = dayPast(structuredClone(s), structuredClone(sh), 'suez');
    const stuck = addEvent(s, { event: 'stuck', gate: 'suez', startDay: past - 3, endDay: past + 4 });
    play(s, past - 3 - s.day);
    let held = s.shipments.find((x) => x.id === sh.id)!;
    while (!held.voyage?.hold) {
      play(s, 1);
      held = s.shipments.find((x) => x.id === sh.id)!;
    }
    const hold = held.voyage!.hold!;
    expect(hold).toMatchObject({ place: 'suez', eventId: stuck.id });
    // From the day after it reaches the entrance until its last day held, it doesn't move: no wake, the same spot
    // at the start of the day and at its end, and that spot is the entrance (Suez's south end, coming from Asia).
    play(s, 1);
    held = s.shipments.find((x) => x.id === sh.id)!;
    const morning = drawn(s, sh.id, 0);
    const evening = drawn(s, sh.id, 1);
    expect(morning.held).toBe(true);
    expect(evening.move).toBe(morning.move);
    const [ex, ey] = project(...coords('suezSouth'));
    expect(morning.move).toBe(`translate(${ex.toFixed(2)},${ey.toFixed(2)})`);
    expect(lateDays(held)).toBeGreaterThan(0);
    expect(morning.title).toBe(late('en', held, 'waiting at Suez Canal'));
    expect(drawn(s, sh.id, 0, 'zh-Hant').title).toBe(late('zh-Hant', held, '在蘇伊士運河等候'));
    // It sails on after the closure's last day, so on that day it already says what made it late, as the marker does.
    while (s.shipments.find((x) => x.id === sh.id)!.voyage?.hold) play(s, 1);
    held = s.shipments.find((x) => x.id === sh.id)!;
    expect(s.day).toBe(stuck.endDay);
    const sailing = drawn(s, sh.id, 0);
    expect(sailing.held).toBe(false);
    expect(sailing.title).toBe(late('en', held, 'Suez Canal closed'));
    // Once the canal is open again, it names the event.
    play(s, 1);
    expect(drawn(s, sh.id, 0).title).toBe(late('en', s.shipments.find((x) => x.id === sh.id)!, 'Ship stuck in a canal'));
  });

  it('ships waiting at one entrance: the first at it, the others in a group beside it, none jumping', () => {
    const s = eventsGame(380);
    const ships = [sail(s, 'TPE', 'RTM')];
    play(s, 1);
    ships.push(sail(s, 'TPE', 'RTM'));
    play(s, 1);
    ships.push(sail(s, 'TPE', 'RTM'));
    const past = dayPast(structuredClone(s), structuredClone(ships[0]), 'suez');
    addEvent(s, { event: 'stuck', gate: 'suez', startDay: past - 1, endDay: past + 8 });
    // Every evening up to the day they all wait, each ship starts the next morning where it ended the evening before.
    while (s.day < past + 3) {
      const evening = ships.map((sh) => drawn(s, sh.id, 1).move);
      play(s, 1);
      ships.forEach((sh, i) => expect(near(drawn(s, sh.id, 0).move, evening[i]), `ship ${i} on day ${s.day}`).toBe(true));
    }
    const now = ships.map((sh) => s.shipments.find((x) => x.id === sh.id)!);
    for (const sh of now) expect(sh.voyage?.hold, sh.id).toMatchObject({ place: 'suez' });
    const spots = now.map((sh) => xy(drawn(s, sh.id).move));
    const [ex, ey] = project(...coords('suezSouth'));
    // The first to arrive waits at the entrance. The later ones stopped less than a ship's length before it, so they
    // wait in a group beside it, near the entrance. None stands on another's spot.
    expect(Math.hypot(spots[0][0] - ex, spots[0][1] - ey)).toBeLessThan(0.01);
    for (let i = 1; i < spots.length; i++) {
      const fromFirst = Math.hypot(spots[i][0] - ex, spots[i][1] - ey);
      expect(fromFirst, `ship ${i}`).toBeGreaterThan(1);
      expect(fromFirst, `ship ${i}`).toBeLessThanOrEqual(12 * i + 0.5);
      for (let j = 0; j < i; j++) {
        const apart = Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1]);
        expect(apart, `ships ${j} and ${i}`).toBeGreaterThanOrEqual(17 / 4);
      }
    }
    // The line breaks up with no jump: each ship comes up to the entrance on its last day waiting and sails on.
    while (ships.some((sh) => s.shipments.find((x) => x.id === sh.id)?.voyage?.hold) || s.day < past + 10) {
      const evening = ships.map((sh) => drawn(s, sh.id, 1).move);
      play(s, 1);
      ships.forEach((sh, i) => expect(near(drawn(s, sh.id, 0).move, evening[i]), `ship ${i} on day ${s.day}`).toBe(true));
    }
  }, 20_000);

  it('a rerouted ship is drawn on its new path with no jump the day it turns', () => {
    const s = eventsGame(380);
    const sh = sail(s, 'TPE', 'RTM');
    play(s, 4);
    // Fighting near the southern Red Sea closes it from tomorrow for 150 days: the ship turns round Africa.
    const conflict = addEvent(s, { event: 'conflict', gate: 'redSea', startDay: s.day + 1, endDay: s.day + 150 });
    const before = drawn(s, sh.id, 1);
    play(s, 1);
    const turned = s.shipments.find((x) => x.id === sh.id)!;
    expect(turned.voyage?.path).not.toBeNull();
    expect(turned.voyage!.path).toContain('capeAgulhas');
    const after = drawn(s, sh.id, 0);
    expect(near(after.move, before.move), `${before.move} then ${after.move}`).toBe(true);
    // Its lane is the course it sails now, cut at the map's seam, with no line across the whole map.
    const { container, unmount } = mount(s);
    const pieces = [...container.querySelectorAll(`[data-route="${sh.id}"] .route-dots`)].map((p) => p.getAttribute('d'));
    const lonLats = turned.voyage!.path!.map((p) => (typeof p === 'string' ? coords(p) : p));
    const expected = projectPath(lonLats).map((piece) => piece.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(''));
    expect(pieces).toEqual(expected);
    for (const d of pieces) {
      const pts = [...d!.matchAll(/[ML]([-\d.]+),([-\d.]+)/g)].map((m) => [+m[1], +m[2]]);
      for (let i = 1; i < pts.length; i++) expect(Math.abs(pts[i][0] - pts[i - 1][0])).toBeLessThan(500);
    }
    unmount();
    // Each day after, it sails on from where it was the evening before.
    for (let day = 0; day < 10; day++) {
      const evening = drawn(s, sh.id, 1);
      play(s, 1);
      expect(near(drawn(s, sh.id, 0).move, evening.move), `day ${s.day}`).toBe(true);
    }
    expect(drawn(s, sh.id).title).toBe(late('en', s.shipments.find((x) => x.id === sh.id)!, 'Southern Red Sea closed'));
    expect(conflict.gate).toBe('redSea');
  });

  it('a closed canal and a struck port carry a marker with the days left', () => {
    const s = eventsGame(400);
    addEvent(s, { event: 'stuck', gate: 'suez', startDay: 400, endDay: 407 });
    addEvent(s, { event: 'strike', portIds: ['RTM'], startDay: 398, endDay: 403 });
    // Announced, not started: no marker yet. And the pandemic's boom, a demand event, marks no port.
    addEvent(s, { event: 'strike', portIds: ['SYD'], startDay: 405, endDay: 410 });
    addEvent(s, { event: 'pandemic', startDay: 300, turnDay: 375, endDay: 554 });
    const marks = (lang: Lang = 'en') => {
      const { container, unmount } = mount(s, lang);
      const out = [...container.querySelectorAll('.ev-mark')].map((m) => ({
        at: m.getAttribute('data-mark-for'),
        lines: [...m.querySelectorAll('.ev-label')].map((l) => l.textContent),
      }));
      unmount();
      return out;
    };
    expect(marks()).toEqual([
      { at: 'suez', lines: ['Suez Canal closed · 8 d'] },
      { at: 'RTM', lines: ['Rotterdam: strike · 4 d'] },
    ]);
    expect(marks('zh-Hant')).toEqual([
      { at: 'suez', lines: ['蘇伊士運河關閉 · 還有 8 天'] },
      { at: 'RTM', lines: ['鹿特丹：罷工 · 還有 4 天'] },
    ]);
    // On its last day, 1 left.
    s.day = 403;
    expect(marks()[1]).toEqual({ at: 'RTM', lines: ['Rotterdam: strike · 1 d'] });
    // Two events at one place stack beside one ring.
    s.day = 400;
    addEvent(s, { event: 'congestion', portIds: ['RTM'], startDay: 399, endDay: 430 });
    const { container } = mount(s);
    const rtm = container.querySelector('.ev-mark[data-mark-for="RTM"]')!;
    expect(container.querySelectorAll('.ev-ring[data-ring-for="RTM"]')).toHaveLength(1);
    expect([...rtm.querySelectorAll('.ev-label')].map((l) => l.textContent)).toEqual([
      'Rotterdam: strike · 4 d',
      'ships wait 3–6 days at Rotterdam · 31 d',
    ]);
    const bubbles = [...rtm.querySelectorAll('.ev-bubble')].map((r) => ({ y: +r.getAttribute('y')!, h: +r.getAttribute('height')! }));
    expect(bubbles[1].y).toBeGreaterThanOrEqual(bubbles[0].y + bubbles[0].h);
    // The ring sits on the place: the port, or the middle of the canal.
    const ring = (at: string) => container.querySelector(`.ev-ring[data-ring-for="${at}"]`)!;
    expect([+ring('RTM').getAttribute('cx')!, +ring('RTM').getAttribute('cy')!]).toEqual(project(PORTS.RTM.lon, PORTS.RTM.lat));
    const [n, sth] = [project(...coords('suezNorth')), project(...coords('suezSouth'))];
    expect(+ring('suez').getAttribute('cx')!).toBeCloseTo((n[0] + sth[0]) / 2, 6);
    expect(+ring('suez').getAttribute('cy')!).toBeCloseTo((n[1] + sth[1]) / 2, 6);
  });

  it('markers keep clear of the labels, the ships tag, the legend and the ticker, and say what they mean to a screen reader', () => {
    const s = eventsGame(400);
    for (const p of ['HAM', 'FXT', 'RTM'] as PortId[]) if (!s.agents.some((a) => a.portId === p)) addAgent(s, p);
    addEvent(s, { event: 'strike', portIds: ['RTM'], startDay: 398, endDay: 403 });
    addEvent(s, { event: 'congestion', portIds: ['HAM'], startDay: 398, endDay: 430 });
    addEvent(s, { event: 'conflict', gate: 'redSea', startDay: 398, endDay: 530 });
    addEvent(s, { event: 'monster', gate: 'malacca', startDay: 398, endDay: 410 });
    const box = (r: Element): Box => ({ x: +r.getAttribute('x')!, y: +r.getAttribute('y')!, w: +r.getAttribute('width')!, h: +r.getAttribute('height')! });
    const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (const compact of [false, true]) {
      const { container, unmount } = mount(s, 'en', 0, compact, <button type="button" className="news-ticker">News</button>);
      const tags = [...container.querySelectorAll('.ev-bubble')].map(box);
      expect(tags).toHaveLength(4);
      const labels = [...container.querySelectorAll('.pin-bubble')].map(box);
      const where = compact ? 'compact' : 'laptop';
      for (const tag of tags) {
        for (const label of labels) expect(overlaps(tag, label), `${where}: a label on a marker`).toBe(false);
        for (const o of [...DEFAULT_OBSTACLES[where], NEWS_OBSTACLE[where]]) expect(overlaps(tag, o), `${where}: under an overlay`).toBe(false);
        for (const other of tags) if (other !== tag) expect(overlaps(tag, other), `${where}: two markers`).toBe(false);
      }
      // Rotterdam's pin is described by its marker; a canal's marker reads as text on the map.
      const pin = pinButton(container, 'RTM');
      const described = pin.getAttribute('aria-describedby')!.split(' ').map((id) => container.querySelector(`[id="${id}"]`)!.textContent);
      expect(described).toEqual(['Rotterdam: strike · 4 d']);
      expect(container.querySelector('.ev-mark[data-mark-for="redSea"]')).toHaveTextContent('Southern Red Sea closed · 131 d');
      unmount();
    }
  });

  it("a click on a port's ring, or on its dot under the ring, opens the port as before; a tag there opens its event", () => {
    const s = eventsGame(400);
    const strike = addEvent(s, { event: 'strike', portIds: ['SYD'], startDay: 398, endDay: 403 });
    const onOpenEvent = vi.fn();
    const { container } = mountLive(createGameStore(s), { onOpenEvent });
    const viewTop = unitScale(container);
    // A port's ring takes no clicks: they fall through to the map, which gives them to the port.
    expect(container.querySelector('.ev-ring[data-ring-for="SYD"]')).toHaveAttribute('pointer-events', 'none');
    const [x, y] = project(PORTS.SYD.lon, PORTS.SYD.lat);
    for (const [dx, dy] of [[2, -2], [0, 0], [6, 0]]) {
      fireEvent.click(container.querySelector('.ev-ring[data-ring-for="SYD"]')!, { clientX: x + dx, clientY: y - viewTop + dy });
      expect(screen.getByRole('dialog', { name: 'Sydney' }), `${dx},${dy}`).toBeInTheDocument();
      fireEvent.click(container.querySelector('svg.world-map')!, { clientX: 5, clientY: 5 });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
    expect(onOpenEvent).not.toHaveBeenCalled();
    const tag = tagOf(container, strike.id);
    fireEvent.click(tag.querySelector('.ev-label')!, centreOf(tag, viewTop));
    expect(onOpenEvent).toHaveBeenCalledWith(strike.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  /** An event's tag on the map: its button. */
  const tagOf = (container: HTMLElement, eventId: string) =>
    container.querySelector<SVGGElement>(`.ev-tag[data-event-id="${eventId}"]`)!;
  /** A tag's bubble, in map units. */
  const bubbleOf = (tag: Element): Box => {
    const r = tag.querySelector('.ev-bubble')!;
    return { x: +r.getAttribute('x')!, y: +r.getAttribute('y')!, w: +r.getAttribute('width')!, h: +r.getAttribute('height')! };
  };
  /** A click at the middle of a tag's bubble, on a map drawn at 1 px a unit. */
  const centreOf = (tag: Element, viewTop: number) => {
    const b = bubbleOf(tag);
    return { clientX: b.x + b.w / 2, clientY: b.y + b.h / 2 - viewTop };
  };

  it("a tag opens its own event; a canal's ring opens its one event, or the news list when several are there", () => {
    const s = eventsGame(400);
    const suez = addEvent(s, { event: 'stuck', gate: 'suez', startDay: 400, endDay: 407 });
    const stuck = addEvent(s, { event: 'stuck', gate: 'panama', startDay: 399, endDay: 405 });
    const drought = addEvent(s, { event: 'drought', gate: 'panama', startDay: 390, endDay: 480 });
    for (const compact of [false, true]) {
      const onOpenEvent = vi.fn();
      const onOpenNews = vi.fn();
      const { container, unmount } = mountLive(createGameStore(s), { onOpenEvent, onOpenNews, compact });
      const viewTop = unitScale(container);
      for (const ev of [suez, stuck, drought]) {
        fireEvent.click(tagOf(container, ev.id), centreOf(tagOf(container, ev.id), viewTop));
        expect(onOpenEvent).toHaveBeenLastCalledWith(ev.id);
        // Focus goes to the sign, so it comes back there when the card is put away.
        expect(document.activeElement).toBe(tagOf(container, ev.id));
      }
      expect(onOpenEvent).toHaveBeenCalledTimes(3);
      const ring = (gate: GateId) => container.querySelector(`.ev-ring[data-ring-for="${gate}"]`)!;
      const [sx, sy] = [+ring('suez').getAttribute('cx')!, +ring('suez').getAttribute('cy')!];
      // At its centre, and as far out as half of 32 px (16 map units at 1 px a unit) where the ring is drawn smaller.
      const r = +ring('suez').getAttribute('r')!;
      for (const dx of [0, Math.max(r, 16) - 0.5]) {
        fireEvent.click(ring('suez'), { clientX: sx + dx, clientY: sy - viewTop });
        expect(onOpenEvent).toHaveBeenLastCalledWith(suez.id);
        expect(document.activeElement).toBe(tagOf(container, suez.id));
      }
      expect(onOpenNews).not.toHaveBeenCalled();
      const [px, py] = [+ring('panama').getAttribute('cx')!, +ring('panama').getAttribute('cy')!];
      fireEvent.click(ring('panama'), { clientX: px, clientY: py - viewTop });
      expect(onOpenNews).toHaveBeenCalledTimes(1);
      expect(onOpenEvent).toHaveBeenCalledTimes(5);
      // Gate rings take clicks (and show the pointer); the leader does not.
      expect(ring('suez')).not.toHaveAttribute('pointer-events', 'none');
      expect(container.querySelector('.ev-leader')).toHaveAttribute('pointer-events', 'none');
      unmount();
    }
  });

  /** A game with an agent at every port but the home office's, and one event at each canal or strait. */
  function crowdedGates(): { s: GameState; at: Record<GateId, MarketEvent> } {
    const s = eventsGame(400);
    for (const p of Object.keys(PORTS) as PortId[]) {
      if (!s.agents.some((a) => a.portId === p) && !s.offices.some((o) => o.portId === p)) addAgent(s, p);
    }
    const at = {
      suez: addEvent(s, { event: 'stuck', gate: 'suez', startDay: 400, endDay: 407 }),
      panama: addEvent(s, { event: 'drought', gate: 'panama', startDay: 390, endDay: 480 }),
      redSea: addEvent(s, { event: 'conflict', gate: 'redSea', startDay: 398, endDay: 530 }),
      malacca: addEvent(s, { event: 'monster', gate: 'malacca', startDay: 398, endDay: 410 }),
    };
    return { s, at };
  }
  const GATE_IDS: GateId[] = ['suez', 'panama', 'redSea', 'malacca'];

  it.each([false, true])(
    "inside a canal's ring as drawn the ring wins over a pin's head under it; each port nearby still opens from its dot, head or label (phone: %s)",
    (compact) => {
      const { s, at } = crowdedGates();
      const onOpenEvent = vi.fn();
      const onSelectOffice = vi.fn();
      const { container } = mountLive(createGameStore(s), { onOpenEvent, onSelectOffice, compact });
      const viewTop = unitScale(container);
      const svg = container.querySelector('svg.world-map')!;
      const kk = compact ? STRIP_PIN_SCALE : 1;
      const ringOf = (gate: GateId) => {
        const el = container.querySelector(`.ev-ring[data-ring-for="${gate}"]`)!;
        return { x: +el.getAttribute('cx')!, y: +el.getAttribute('cy')!, r: +el.getAttribute('r')! };
      };
      const tagBoxes = [...container.querySelectorAll('.ev-tag')].map(bubbleOf);
      const onTag = (x: number, y: number) => tagBoxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      const dotOf = (p: PortId) => project(PORTS[p].lon, PORTS[p].lat);
      const onDot = (x: number, y: number) =>
        (Object.keys(PORTS) as PortId[]).some((p) => Math.hypot(dotOf(p)[0] - x, dotOf(p)[1] - y) <= DOT_RADIUS * kk);
      const pins = hitTargets([...s.agents.map((a) => a.portId as PortId)], [], kk);
      let overlaps = 0;
      for (const gate of GATE_IDS) {
        const ring = ringOf(gate);
        // A point inside the ring and inside a pin's head (not on a dot or a tag): the ring's.
        for (const pin of pins) {
          const d = Math.hypot(pin.x - ring.x, pin.y - ring.y);
          if (d >= ring.r + pin.r) continue;
          const f = Math.max(0, d - pin.r + 0.5) / Math.max(d, 1e-9);
          const [x, y] = [ring.x + (pin.x - ring.x) * f, ring.y + (pin.y - ring.y) * f];
          if (onDot(x, y) || onTag(x, y) || Math.hypot(x - ring.x, y - ring.y) > ring.r) continue;
          overlaps++;
          onOpenEvent.mockClear();
          fireEvent.click(svg, { clientX: x, clientY: y - viewTop });
          expect(onOpenEvent, `${gate} over ${pin.port}`).toHaveBeenCalledWith(at[gate].id);
          expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        }
        // Every port near the ring opens from some spot of its own.
        for (const p of Object.keys(PORTS) as PortId[]) {
          const [x, y] = dotOf(p);
          if (Math.hypot(x - ring.x, y - ring.y) > ring.r + 40 * kk) continue;
          const head = pins.find((h) => h.port === p);
          const label = container.querySelector(`[data-label-for="${p}"] .pin-bubble`);
          const spots: [Element, number, number][] = [[svg, x, y]];
          if (head) {
            for (let a = 0; a < 8; a++) {
              spots.push([svg, head.x + Math.cos((a * Math.PI) / 4) * head.r * 0.7, head.y + Math.sin((a * Math.PI) / 4) * head.r * 0.7]);
            }
          }
          if (label) spots.push([label, +label.getAttribute('x')! + 2, +label.getAttribute('y')! + 2]);
          const opens = spots.some(([el, cx, cy]) => {
            onSelectOffice.mockClear();
            fireEvent.click(el, { clientX: cx, clientY: cy - viewTop });
            const ok = screen.queryByRole('dialog', { name: t('en', PORTS[p].cityKey) }) !== null || onSelectOffice.mock.calls.length > 0;
            fireEvent.click(svg, { clientX: 2, clientY: 2 });
            return ok;
          });
          expect(opens, `${p} near ${gate}`).toBe(true);
        }
      }
      // The case the ruling is about does come up.
      expect(overlaps).toBeGreaterThan(0);
    },
  );

  it.each([false, true])(
    "a finger's tap on a canal's ring is the ring's, wherever the browser moves the click (phone: %s)",
    (compact) => {
      const { s, at } = crowdedGates();
      // The one pair the rules allow at one place: a stuck ship where a drought already is.
      const stuck2 = addEvent(s, { event: 'stuck', gate: 'panama', startDay: 399, endDay: 420 });
      const onOpenEvent = vi.fn();
      const onOpenNews = vi.fn();
      const { container } = mountLive(createGameStore(s), { onOpenEvent, onOpenNews, compact });
      const viewTop = unitScale(container);
      const svg = container.querySelector('svg.world-map')!;
      // The browser moves a finger's click onto a port's label nearby: the click's target, 9 px from the finger.
      const label = container.querySelector('[data-label-for] .pin-bubble')!;
      const tap = (x: number, y: number) => {
        fireEvent.pointerDown(svg, { pointerType: 'touch', clientX: x, clientY: y - viewTop });
        fireEvent.click(label, { clientX: x + 9, clientY: y - viewTop + 9 });
      };
      const tagBoxes = [...container.querySelectorAll('.ev-tag')].map(bubbleOf);
      const onTag = (x: number, y: number) => tagBoxes.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      const kk = compact ? STRIP_PIN_SCALE : 1;
      const onDot = (x: number, y: number) =>
        (Object.keys(PORTS) as PortId[]).some((p) => Math.hypot(project(PORTS[p].lon, PORTS[p].lat)[0] - x, project(PORTS[p].lon, PORTS[p].lat)[1] - y) <= DOT_RADIUS * kk);
      let taps = 0;
      for (const gate of GATE_IDS) {
        const el = container.querySelector(`.ev-ring[data-ring-for="${gate}"]`)!;
        const [x, y, r] = ['cx', 'cy', 'r'].map((n) => +el.getAttribute(n)!);
        // Its middle, and four points near its edge as drawn; a tag or a port's dot there is drawn on top and wins.
        const points: [number, number][] = [[x, y], [x + r * 0.8, y], [x - r * 0.8, y], [x, y + r * 0.8], [x, y - r * 0.8]];
        for (const [px, py] of points.filter(([px, py]) => !onTag(px, py) && !onDot(px, py))) {
          taps++;
          onOpenEvent.mockClear();
          onOpenNews.mockClear();
          tap(px, py);
          if (gate === 'panama') expect(onOpenNews, `${gate} at ${px},${py}`).toHaveBeenCalledTimes(1);
          else expect(onOpenEvent, `${gate} at ${px},${py}`).toHaveBeenCalledWith(at[gate].id);
          expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        }
      }
      expect(taps).toBeGreaterThanOrEqual(GATE_IDS.length * 3);
      expect(stuck2.gate).toBe('panama');
      // A mouse click is taken where it lands: on the label, it is the label's port.
      fireEvent.pointerDown(svg, { pointerType: 'mouse' });
      fireEvent.click(label, { clientX: +label.getAttribute('x')! + 2, clientY: +label.getAttribute('y')! + 2 - viewTop });
      expect(screen.getByRole('dialog', { name: t('en', PORTS[label.closest('[data-label-for]')!.getAttribute('data-label-for') as PortId].cityKey) })).toBeInTheDocument();
    },
  );

  it("a tag stays the same element while other events come and go at its place, so focus stays with its event", () => {
    const s = eventsGame(400);
    const strike = addEvent(s, { event: 'strike', portIds: ['RTM'], startDay: 398, endDay: 403 });
    const congestion = addEvent(s, { event: 'congestion', portIds: ['RTM'], startDay: 399, endDay: 430 });
    const store = createGameStore(s);
    const { container } = mountLive(store);
    const tag = tagOf(container, congestion.id);
    expect([...container.querySelectorAll('.ev-mark[data-mark-for="RTM"] .ev-tag')]).toEqual([tagOf(container, strike.id), tag]);
    tag.focus();
    // The strike ends: the congestion's tag moves up the stack, the same element, still focused.
    act(() => store.update((x) => void (x.events!.live = x.events!.live.filter((e) => e.id !== strike.id))));
    expect(tagOf(container, congestion.id)).toBe(tag);
    expect(document.activeElement).toBe(tag);
    // A new event at the same place gets a tag of its own.
    act(() => store.update((x) => void addEvent(x, { event: 'strike', portIds: ['RTM'], startDay: 398, endDay: 405 })));
    expect(tagOf(container, congestion.id)).toBe(tag);
    expect(tag).toHaveTextContent(/^ships wait/);
  });

  it('where a tag is drawn over a pin it wins; the pin keeps its head, and a click near both goes to the nearer', () => {
    const s = eventsGame(400);
    if (!s.agents.some((a) => a.portId === 'SIN')) addAgent(s, 'SIN');
    const strike = addEvent(s, { event: 'strike', portIds: ['SIN'], startDay: 398, endDay: 403 });
    const onOpenEvent = vi.fn();
    const { container } = mountLive(createGameStore(s), { onOpenEvent });
    const viewTop = unitScale(container);
    const b = bubbleOf(tagOf(container, strike.id));
    const head = hitTargets(['SIN'], [], 1)[0];
    // The point of the tag nearest the pin's head, just inside it: within the pin's 18-unit reach, but on the tag.
    const cx = Math.min(Math.max(head.x, b.x + 0.5), b.x + b.w - 0.5);
    const cy = Math.min(Math.max(head.y, b.y + 0.5), b.y + b.h - 0.5);
    expect(Math.hypot(cx - head.x, cy - head.y)).toBeLessThan(18);
    fireEvent.click(container.querySelector('svg.world-map')!, { clientX: cx, clientY: cy - viewTop });
    expect(onOpenEvent).toHaveBeenCalledWith(strike.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // On the pin's head: the pin.
    fireEvent.click(container.querySelector('svg.world-map')!, { clientX: head.x, clientY: head.y - viewTop });
    expect(onOpenEvent).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Singapore' })).toBeInTheDocument();
  });

  it('a click on a tag while a port popup is open closes the popup and opens the event', () => {
    const s = eventsGame(400);
    const strike = addEvent(s, { event: 'strike', portIds: ['SYD'], startDay: 398, endDay: 403 });
    const onOpenEvent = vi.fn();
    const { container } = mountLive(createGameStore(s), { onOpenEvent });
    const viewTop = unitScale(container);
    const plain = uncovered(s);
    fireEvent.keyDown(pinButton(container, plain), { key: 'Enter', code: 'Enter' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(tagOf(container, strike.id), centreOf(tagOf(container, strike.id), viewTop));
    expect(onOpenEvent).toHaveBeenCalledWith(strike.id);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('each tag is a button named by its text, with a focus ring; Enter opens its event, and Space is left to the game, which pauses', () => {
    const s = eventsGame(400);
    const suez = addEvent(s, { event: 'stuck', gate: 'suez', startDay: 400, endDay: 407 });
    const onOpenEvent = vi.fn();
    const onSpace = vi.fn();
    function PauseKey() {
      useHotkeys(true, { space: onSpace });
      return null;
    }
    const { container } = render(
      <I18nProvider lang="en">
        <PauseKey />
        <LiveMap store={createGameStore(s)} onOpenEvent={onOpenEvent} />
      </I18nProvider>,
    );
    const tag = screen.getByRole('button', { name: 'Suez Canal closed · 8 d' });
    expect(tag).toBe(tagOf(container, suez.id));
    expect(tag).toHaveAttribute('tabindex', '0');
    expect(tag.querySelector('.ev-focus')).not.toBeNull();
    tag.focus();
    fireEvent.keyDown(tag, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(tag, { key: ' ', code: 'Space' });
    fireEvent.keyUp(tag, { key: ' ', code: 'Space' });
    expect(onOpenEvent.mock.calls).toEqual([[suez.id]]);
    expect(onSpace).toHaveBeenCalledTimes(1);
    // Another key on it is the game's.
    fireEvent.keyDown(tag, { key: 'a', code: 'KeyA' });
    expect(onOpenEvent).toHaveBeenCalledTimes(1);
  });

  it('every tag and canal ring is a target at least 32 px across at the size the map is drawn', () => {
    const s = eventsGame(400);
    addEvent(s, { event: 'stuck', gate: 'suez', startDay: 400, endDay: 407 });
    addEvent(s, { event: 'strike', portIds: ['RTM'], startDay: 398, endDay: 403 });
    const drawn = { left: 0, top: 0, right: 491, bottom: 196.4, width: 491, height: 196.4, x: 0, y: 0, toJSON: () => ({}) };
    vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue(drawn as DOMRect);
    const { container } = mountLive(createGameStore(s), { compact: true });
    const px = 491 / 1000;
    const tagHits = container.querySelectorAll('rect.ev-hit');
    expect(tagHits).toHaveLength(2);
    for (const hit of tagHits) {
      expect(Number(hit.getAttribute('height')) * px).toBeGreaterThanOrEqual(32);
      expect(Number(hit.getAttribute('width')) * px).toBeGreaterThanOrEqual(32);
    }
    const ringHits = container.querySelectorAll('circle.ev-hit');
    expect([...ringHits].map((h) => h.getAttribute('data-hit-for'))).toEqual(['suez']);
    expect(Number(ringHits[0].getAttribute('r')) * 2 * px).toBeGreaterThanOrEqual(32);
  });

  it('a ship stranded while it waited names the closure, then the bankruptcy, not where it waits', () => {
    const s = eventsGame(380);
    const sh = sail(s, 'TPE', 'SIN');
    const strike = addEvent(s, { event: 'strike', portIds: ['SIN'], startDay: sh.arriveDay! - 1, endDay: sh.arriveDay! + 6 });
    while (!s.shipments.find((x) => x.id === sh.id)!.voyage?.hold) play(s, 1);
    expect(drawn(s, sh.id).title).toBe(late('en', s.shipments.find((x) => x.id === sh.id)!, 'waiting at Singapore'));
    const bankrupt = addEvent(s, { event: 'bankrupt', carrier: 'Wumbleflax Lines', startDay: s.day + 1, endDay: s.day + 1 });
    play(s, 1);
    const stranded = s.shipments.find((x) => x.id === sh.id)!;
    // The rules keep the strike's place and event in its hold; only the bankruptcy's ships name it.
    expect(bankrupt.shipmentIds).toEqual([sh.id]);
    expect(stranded.voyage!.hold).toMatchObject({ place: 'SIN', eventId: strike.id });
    expect(drawn(s, sh.id).title).toBe(late('en', stranded, 'Singapore: strike and Carrier bankruptcy'));
  });

  it('a ship held by a ship event says what happened to it', () => {
    const s = eventsGame(380);
    const sh = sail(s, 'TPE', 'RTM');
    play(s, 3);
    addEvent(s, { event: 'ghost', startDay: s.day + 1, endDay: s.day + 1, ship: 'Marigold Star' });
    // A ghost ship is announced and starts at once; here the rules hold it the way its start does.
    holdShip(s, s.shipments.find((x) => x.id === sh.id)!, 7, { event: 'ghost', eventId: s.events!.live[0].id });
    const held = s.shipments.find((x) => x.id === sh.id)!;
    expect(drawn(s, sh.id).title).toBe(late('en', held, 'Ghost ship'));
  });

  describe('a late ship names every cause, oldest first, and where it waits', () => {
    const LANGS: Lang[] = ['en', 'zh-Hant', 'zh-Hans'];
    const now = (s: GameState, id: string) => s.shipments.find((x) => x.id === id)!;
    /** The reason as each language writes it: the causes' phrases joined as that language joins a list. */
    const reasons = (lang: Lang, parts: ((lang: Lang) => string)[]) => listOf(lang, parts.map((part) => part(lang)));
    const named = (event: MarketEvent['event']) => (lang: Lang) => t(lang, `ev.${event}.name`);
    const waitingAt = (place: 'panama' | 'suez') => (lang: Lang) => t(lang, 'map.shipWaiting', { place: t(lang, `place.${place}`) });
    const redSeaClosed = (lang: Lang) => t(lang, 'news.fx.closed', { place: t(lang, 'place.redSea') });

    it('stranded at sea by a bankruptcy, then queuing at a canal while the bankruptcy runs: both, the last saying where', () => {
      const s = eventsGame(380);
      const sh = sail(s, 'TPE', 'NYC');
      expect(passesGate(sh, 'panama', s.day)).toBe(true);
      play(s, 2);
      // The carrier fails tomorrow; it stays in the news long after this ship sails on.
      const bankrupt = addEvent(s, { event: 'bankrupt', carrier: 'Wumbleflax Lines', startDay: s.day + 1, endDay: s.day + 120 });
      play(s, 1);
      expect(bankrupt.shipmentIds).toEqual([sh.id]);
      expect(now(s, sh.id).voyage!.hold).toMatchObject({ place: null, eventId: bankrupt.id });
      expect(drawn(s, sh.id).title).toBe(late('en', now(s, sh.id), 'Carrier bankruptcy'));
      while (now(s, sh.id).voyage!.hold) play(s, 1);
      // Low water at the Panama Canal from tomorrow: ships queue to cross.
      addEvent(s, { event: 'drought', gate: 'panama', startDay: s.day + 1, endDay: s.day + 90 });
      while (now(s, sh.id).voyage!.hold?.place !== 'panama') play(s, 1);
      const queued = now(s, sh.id);
      expect(queued.voyage!.causes).toEqual(['bankrupt', 'drought']);
      expect(s.events!.live).toContain(bankrupt);
      expect(drawn(s, sh.id).title).toBe(late('en', queued, 'Carrier bankruptcy and waiting at Panama Canal'));
      for (const lang of LANGS) {
        expect(drawn(s, sh.id, 0, lang).title, lang).toBe(late(lang, queued, reasons(lang, [named('bankrupt'), waitingAt('panama')])));
      }
    });

    it('turned away from a closed strait, then hit by an accident: the closure, then the accident', () => {
      const s = eventsGame(380);
      const sh = sail(s, 'TPE', 'RTM');
      play(s, 4);
      const conflict = addEvent(s, { event: 'conflict', gate: 'redSea', startDay: s.day + 1, endDay: s.day + 150 });
      play(s, 3);
      expect(now(s, sh.id).voyage!.path).toContain('capeAgulhas');
      const accident = addEvent(s, { event: 'accident', shipmentIds: [sh.id], startDay: s.day, endDay: s.day + 6 });
      holdShip(s, now(s, sh.id), 6, { event: 'accident', eventId: accident.id });
      const hit = now(s, sh.id);
      expect(hit.voyage!.causes).toEqual(['conflict', 'accident']);
      // The number stays the whole delay.
      expect(lateDays(hit)).toBeGreaterThan(6);
      expect(drawn(s, sh.id).title).toBe(late('en', hit, 'Southern Red Sea closed and Ship accident'));
      for (const lang of LANGS) {
        expect(drawn(s, sh.id, 0, lang).title, lang).toBe(late(lang, hit, reasons(lang, [redSeaClosed, named('accident')])));
      }
      expect(conflict.gate).toBe('redSea');
    });

    it("turned away, then queuing for a pandemic's port: the pandemic by name, while it waits and after", () => {
      const s = eventsGame(380);
      const sh = sail(s, 'TPE', 'RTM');
      play(s, 4);
      addEvent(s, { event: 'conflict', gate: 'redSea', startDay: s.day + 1, endDay: s.day + 150 });
      play(s, 1);
      // The pandemic's boom queues every port of the company's from tomorrow, Rotterdam's agent's too.
      addEvent(s, { event: 'pandemic', startDay: s.day + 1, turnDay: s.day + 1, endDay: s.day + 200 });
      while (now(s, sh.id).voyage!.hold?.place !== 'RTM') play(s, 1);
      const waiting = now(s, sh.id);
      expect(waiting.voyage!.causes).toEqual(['conflict', 'pandemic']);
      // No marker explains the pandemic's queue, so the tooltip names it rather than the port.
      for (const lang of LANGS) {
        expect(drawn(s, sh.id, 0, lang).title, lang).toBe(late(lang, waiting, reasons(lang, [redSeaClosed, named('pandemic')])));
      }
      expect(drawn(s, sh.id).title).toBe(late('en', waiting, 'Southern Red Sea closed and Pandemic'));
      while (now(s, sh.id).voyage?.hold) play(s, 1);
      const sailing = now(s, sh.id);
      expect(sailing.status).toBe('atSea');
      expect(drawn(s, sh.id).title).toBe(late('en', sailing, 'Southern Red Sea closed and Pandemic'));
    });

    it('names a cause once, even when it struck twice', () => {
      const s = eventsGame(380);
      const sh = sail(s, 'TPE', 'RTM');
      play(s, 3);
      const ghost = addEvent(s, { event: 'ghost', ship: 'Marigold Star', shipmentIds: [sh.id], startDay: s.day, endDay: s.day + 3 });
      holdShip(s, now(s, sh.id), 3, { event: 'ghost', eventId: ghost.id });
      const accident = addEvent(s, { event: 'accident', shipmentIds: [sh.id], startDay: s.day, endDay: s.day + 5 });
      holdShip(s, now(s, sh.id), 2, { event: 'accident', eventId: accident.id });
      holdShip(s, now(s, sh.id), 2, { event: 'ghost', eventId: ghost.id });
      const twice = now(s, sh.id);
      expect(twice.voyage!.causes).toEqual(['ghost', 'accident', 'ghost']);
      expect(drawn(s, sh.id).title).toBe(late('en', twice, 'Ghost ship and Ship accident'));
    });

    it('a single cause reads as before: its name, or where it waits', () => {
      const s = eventsGame(380);
      const sh = sail(s, 'TPE', 'RTM');
      play(s, 3);
      const ghost = addEvent(s, { event: 'ghost', ship: 'Marigold Star', shipmentIds: [sh.id], startDay: s.day, endDay: s.day + 3 });
      holdShip(s, now(s, sh.id), 3, { event: 'ghost', eventId: ghost.id });
      expect(drawn(s, sh.id, 0, 'zh-Hans').title).toBe(late('zh-Hans', now(s, sh.id), t('zh-Hans', 'ev.ghost.name')));
    });
  });
});

describe('WorldMap at double volume', () => {
  /** A game on day 15 with `n` ships at sea (x0000, x0001, …) over a few lanes, and market events on. */
  function crowded(n: number): GameState {
    const s = createGame({ seed: 1, homePortId: 'TPE', mode: 'normal', events: true });
    s.day = 15;
    const lanes = [['TPE', 'LAX'], ['RTM', 'NYC'], ['SHA', 'RTM'], ['SIN', 'PUS']] as const;
    for (let i = 0; i < n; i++) {
      const [from, to] = lanes[i % lanes.length];
      s.shipments.push(shipment(`x${String(i).padStart(4, '0')}`, 'atSea', from, to));
    }
    return s;
  }
  const drawnIds = () => screen.getAllByTestId('ship').map((el) => el.getAttribute('data-ship')!);
  /** A live accident from today to day 18 that names `shipmentIds`. */
  function nameInEvent(s: GameState, id: string, shipmentIds: string[]): void {
    s.events!.live.push({
      id, event: 'accident', announcedDay: s.day - 1, startDay: s.day, endDay: 18, turnDay: null, twist: null, gate: null,
      waters: null, portIds: [], shipmentIds, ship: null, carrier: null, form: 1, late: 3,
      card: { head: { key: 'ev.accident.name' }, body: { key: 'ev.accident.name' }, you: { key: 'ev.accident.name' } },
    });
  }
  /** `crowded(400)` with its first 300 ships held by one event. */
  function massHold(): GameState {
    const s = crowded(400);
    for (const sh of s.shipments.slice(0, 300)) holdShip(s, sh, 3, { event: 'accident', eventId: 'evStrait' });
    return s;
  }

  it(`draws every ship up to ${MAP_SHIPS}, and ${MAP_SHIPS} with their routes past that; the tag counts them all`, () => {
    const { unmount } = mount(crowded(MAP_SHIPS));
    expect(screen.getAllByTestId('ship')).toHaveLength(MAP_SHIPS);
    unmount();

    const { container } = mount(crowded(400));
    expect(MAP_SHIPS).toBe(250);
    expect(drawnIds()).toHaveLength(MAP_SHIPS);
    expect(container.querySelectorAll('[data-route]')).toHaveLength(MAP_SHIPS);
    expect(screen.getByText('Ships at sea: 400')).toBeInTheDocument();
  });

  it('a ship an event holds or names is always drawn', () => {
    const s = crowded(400);
    const { unmount } = mount(s);
    const picked = new Set(drawnIds());
    unmount();
    const [held, named, both] = s.shipments.filter((sh) => !picked.has(sh.id));
    holdShip(s, held, 3, { event: 'accident', eventId: 'evHold' });
    holdShip(s, both, 3, { event: 'accident', eventId: 'evNamed' });
    nameInEvent(s, 'evNamed', [named.id, both.id]);

    mount(s);
    const ids = drawnIds();
    expect(ids).toHaveLength(MAP_SHIPS);
    expect(ids).toEqual(expect.arrayContaining([held.id, named.id, both.id]));
  });

  it('the pick is the same from day to day while the ships are', () => {
    const s = crowded(400);
    const { unmount } = mount(s);
    const today = drawnIds().sort();
    unmount();
    s.day = 16;
    mount(s);
    expect(drawnIds().sort()).toEqual(today);
  });

  describe('a mass hold: 300 of 400 ships held', () => {
    it(`draws exactly ${MAP_SHIPS} ships and routes, every one held; the tag counts 400`, () => {
      const s = massHold();
      const { container } = mount(s);
      const ids = drawnIds();
      expect(ids).toHaveLength(MAP_SHIPS);
      expect(container.querySelectorAll('[data-route]')).toHaveLength(MAP_SHIPS);
      const byId = new Map(s.shipments.map((sh) => [sh.id, sh]));
      expect(ids.filter((id) => !byId.get(id)!.voyage?.hold)).toEqual([]);
      expect(screen.getByText('Ships at sea: 400')).toBeInTheDocument();
    });

    it('a ship a live event names, and not held, is still drawn', () => {
      const s = massHold();
      const named = s.shipments[350];
      expect(named.voyage?.hold ?? null).toBeNull();
      nameInEvent(s, 'evNamed', [named.id]);
      mount(s);
      const ids = drawnIds();
      expect(ids).toHaveLength(MAP_SHIPS);
      expect(ids).toContain(named.id);
    });

    it('the pick is the same on the next render while the ships are', () => {
      const s = massHold();
      const first = mount(s);
      const ids = drawnIds().sort();
      first.unmount();
      const second = mount(s);
      expect(drawnIds().sort()).toEqual(ids);
      second.unmount();
      s.day = 16;
      mount(s);
      expect(drawnIds().sort()).toEqual(ids);
    });
  });
});
