import { expect, test, type Locator, type Page } from '@playwright/test';
import v4Save from '../src/app/__fixtures__/saves/v4/day-1500-second-office.json' with { type: 'json' };
import { formatMoney, t, tn } from '../src/i18n';
import { B } from '../src/rules/balance';
import { customerName } from '../src/rules/chain';
import { nextDayEffects } from '../src/rules/effects';
import { letGoCost } from '../src/rules/letGo';
import { drawSchedule, type MarketEvent } from '../src/rules/marketEvents';
import { stepDay } from '../src/rules/step';
import type { GameState } from '../src/rules/types';
import { lateDays, pointOnCourse } from '../src/rules/voyage';
import { PORTS, type PortId } from '../src/rules/world';
import { cash } from './money';
import { eventGame, eventGameWhere, gateSigns, seedSave, storedGame } from './saves';

/**
 * Market events as a player meets them (§12): each test seeds a careful player's company with one event due the next
 * day, opens it with the page's clock held, and plays the game's days on that clock, so each check happens on the day
 * it names. What a test expects comes from the same save played on in Node with the rules, read through the words the
 * game says them in, so the numbers can change with the balance. A test whose premise hangs on one draw finds a save
 * where it holds (`eventGameWhere`).
 */

const E = B.events;
const START = new Date('2027-01-01T00:00:00Z');
/** The speed the tests play at, the game's fastest. */
const SPEED = 5;
const playing = (page: Page) => page.getByRole('button', { name: `${SPEED}×` });
const paused = (page: Page) => page.getByRole('button', { name: 'Pause' });

/** Opens the seeded save with the page's clock held, at 5×: the game's days pass only when `play` runs them. */
async function open(page: Page, game: GameState): Promise<void> {
  await seedSave(page, game);
  await page.clock.install({ time: START });
  await page.goto('./');
  await page.clock.pauseAt(new Date(START.getTime() + 60_000));
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await playing(page).click();
  await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(day(page)).toHaveText(String(game.day));
}

/** Plays `days` days on the page's clock. */
async function play(page: Page, days: number): Promise<void> {
  await page.clock.runFor((days * B.dayMs) / SPEED);
}

/** Plays on to day `to`, and checks the game is there. */
async function playTo(page: Page, to: number): Promise<void> {
  await play(page, to - Number(await day(page).textContent()));
  await expect(day(page)).toHaveText(String(to));
}

const day = (page: Page) => page.locator('.num-day');
const ticker = (page: Page) => page.locator('.news-ticker');
/** The ticker's name: "News: " and its newest line. */
const tickerSays = (line: string) => `${t('en', 'news.title')}: ${line}`;
const operations = (page: Page) => page.getByRole('region', { name: 'Operations', exact: true });
/** The event card on screen, by its headline. */
const eventCard = (page: Page, head: string) => page.getByRole('dialog', { name: head });
const gotIt = (card: Locator) => card.getByRole('button', { name: t('en', 'guide.gotIt') });
/** The map's marker at a port or a canal: its tags' text. */
const marker = (page: Page, place: string) => page.locator(`.ev-mark[data-mark-for="${place}"] .ev-label`);
/** The news list, the popover on the laptop or the sheet on the phone. */
const newsList = (page: Page) => page.getByRole('dialog', { name: t('en', 'news.title') });
/** A row of the news list, by its title. */
const newsRow = (list: Locator, title: string) => {
  const exactly = new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return list.locator('.news-item').filter({ has: list.page().locator('b', { hasText: exactly }) });
};

/** Opens the news list from the ticker, checks the timing its row `title` gives, and closes it with Esc. */
async function expectListSays(page: Page, title: string, when: string): Promise<void> {
  await ticker(page).click();
  await expect(newsRow(newsList(page), title).locator('.is-left')).toHaveText(when);
  await page.keyboard.press('Escape');
  await expect(newsList(page)).toBeHidden();
}

/** Plays `s` on for `days` days as the page plays it for a player who puts every card away at once. */
function playOn(s: GameState, days: number): void {
  for (let i = 0; i < days; i++) {
    stepDay(s);
    s.cards = [];
    s.pauseReasons = [];
  }
}

/** A copy of `game` played on for `days` days (`playOn`). */
function played(game: GameState, days: number): GameState {
  const s = structuredClone(game);
  playOn(s, days);
  return s;
}

/** The event `game` announces the next day, as the rules draw it. */
function announced(game: GameState): MarketEvent {
  const ev = played(game, 1).events!.live[0];
  if (!ev) throw new Error('nothing was announced');
  return ev;
}

/** How many days an event acts: its card's "for n days", and the count every place starts from on its first day. */
const lasts = (ev: MarketEvent) => ev.endDay - ev.startDay + 1;

/**
 * The ships the map says wait at `place` (a port or a gate id) today, by the rules: held there, and late, since only a
 * late ship's tooltip gives its reason (a ship whose wait its spare days absorb sails on in its tooltip).
 */
function waitingAt(s: GameState, place: string): number {
  return waitingShips(s, place).length;
}

/** The ships `waitingAt` counts. */
function waitingShips(s: GameState, place: string) {
  return s.shipments.filter((sh) => {
    const hold = sh.voyage?.hold;
    return hold?.place === place && hold.since <= s.day && s.day <= hold.until && lateDays(sh) > 0;
  });
}

/** How many lines the ships waiting at `place` today stand in: one for each spot they wait at, as the map has it. */
function linesAt(s: GameState, place: string): number {
  const spots = waitingShips(s, place).map((sh) => {
    const [lon, lat] = pointOnCourse(sh, sh.voyage!.hold!.atKm).lonLat;
    return `${lon.toFixed(2)},${lat.toFixed(2)}`;
  });
  return new Set(spots).size;
}

/**
 * The day from `from` through `to` on which the most ships wait at `place`, how many do, and in how many lines (spots
 * they wait at) they stand that day.
 */
function busiestDay(
  game: GameState,
  place: string,
  from: number,
  to: number,
): { day: number; ships: number; lines: number } {
  const s = played(game, from - game.day);
  let best = { day: s.day, ships: waitingAt(s, place), lines: linesAt(s, place) };
  while (s.day < to) {
    playOn(s, 1);
    const ships = waitingAt(s, place);
    if (ships > best.ships) best = { day: s.day, ships, lines: linesAt(s, place) };
  }
  return best;
}

/**
 * The biggest line of three or more ships waiting at `place` on a day from `from` through `to` when none of the ships
 * waiting there arrived that day: the day and the line's ships, first to arrive first. Null when there is none.
 */
function crowdedLine(game: GameState, place: string, from: number, to: number): { day: number; ids: string[] } | null {
  const s = played(game, from - game.day);
  let best: { day: number; ids: string[] } | null = null;
  for (;;) {
    const waiting = waitingShips(s, place);
    if (!waiting.some((sh) => sh.voyage!.hold!.since === s.day)) {
      const lines = new Map<string, typeof waiting>();
      for (const sh of waiting) {
        const [lon, lat] = pointOnCourse(sh, sh.voyage!.hold!.atKm).lonLat;
        const key = `${lon.toFixed(2)},${lat.toFixed(2)}`;
        lines.set(key, [...(lines.get(key) ?? []), sh]);
      }
      for (const line of lines.values()) {
        if (line.length >= 3 && line.length > (best?.ids.length ?? 0)) {
          line.sort((a, b) => a.voyage!.hold!.since - b.voyage!.hold!.since || a.id.localeCompare(b.id));
          best = { day: s.day, ids: line.map((sh) => sh.id) };
        }
      }
    }
    if (s.day >= to) return best;
    playOn(s, 1);
  }
}

/** Where the event `game` announces makes ships wait (its port or its gate), and the day the most of them do. */
function busiestFor(game: GameState): { day: number; ships: number; lines: number } {
  const ev = announced(game);
  return busiestDay(game, ev.gate ?? ev.portIds[0], ev.startDay, ev.endDay);
}

/** The ship tooltips on the map that say the ship waits at `place` (a city or a canal, in words). */
function shipsWaiting(page: Page, place: string): Promise<number> {
  const says = t('en', 'map.shipWaiting', { place });
  return page.locator('[data-testid="ship"] > title').evaluateAll(
    (titles, says) => titles.filter((el) => el.textContent!.includes(says)).length,
    says,
  );
}

/** The card holds the clock: three days run on the page's clock, and the game's day stays `on`. */
async function expectHeld(page: Page, on: number): Promise<void> {
  await expect(paused(page)).toHaveAttribute('aria-pressed', 'true');
  await play(page, 3);
  await expect(day(page)).toHaveText(String(on));
}

test('a strike is announced, pauses the game, closes the port on the map and ends', async ({ page }) => {
  const game = eventGameWhere('strike', (g) => busiestFor(g).ships > 0, 'a ship of the company waits for the strike');
  const ev = announced(game);
  const port = ev.portIds[0] as PortId;
  const city = t('en', PORTS[port].cityKey);
  const name = t('en', 'ev.strike.name');
  const head = t('en', 'ev.strike.head', { port: city });
  const warning = ev.startDay - ev.announcedDay;
  const busiest = busiestFor(game);

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, head);
  await expect(card).toBeVisible();
  await expect(card.locator('.launch-text')).toHaveText(t('en', 'card.strike', { port: city, n: warning, days: lasts(ev) }));
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.inDays', warning)}`));
  await expectHeld(page, ev.announcedDay);
  // A warning closes nothing yet.
  await expect(marker(page, port)).toHaveCount(0);

  await gotIt(card).click();
  await expect(card).toBeHidden();
  await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
  await playTo(page, ev.startDay);
  await expect(ticker(page)).toHaveAttribute(
    'aria-label',
    tickerSays(`${t('en', 'news.startedAt', { event: name, where: city })} · ${tn('en', 'news.daysLeft', lasts(ev))}`),
  );
  await expect(marker(page, port)).toHaveText(
    t('en', 'map.evMark', { what: t('en', 'news.fx.strike', { port: city }), n: lasts(ev) }),
  );

  // Ships bound for the port wait offshore.
  await playTo(page, busiest.day);
  await expect.poll(() => shipsWaiting(page, city)).toBe(busiest.ships);

  // The day after its last, it's over: the marker goes, the ticker and the log say so, naming the port, and no ship
  // waits. Neither its start nor its end held the clock.
  await playTo(page, ev.endDay + 1);
  const over = t('en', 'news.overAt', { event: name, where: city });
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(over));
  await expect(page.locator('.log-lines').getByText(over, { exact: true })).toBeVisible();
  await expect(marker(page, port)).toHaveCount(0);
  await expect.poll(() => shipsWaiting(page, city)).toBe(0);
  await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the ticker stops under the mouse and goes on after it, and a click opens the list', async ({ page }) => {
  const game = eventGame('strike');
  const ev = announced(game);
  const city = t('en', PORTS[ev.portIds[0] as PortId].cityKey);
  await open(page, game);
  await play(page, 1);
  await gotIt(page.getByRole('dialog')).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The scrolling line's loop: its state, its time, and the page's own time (the document timeline), all in ms. The
  // loop runs on the page's own time, which the held clock doesn't touch.
  const track = ticker(page).locator('.news-track').first();
  const loop = () =>
    track.evaluate((el) => {
      const [a] = el.getAnimations();
      return { state: a.playState, time: Number(a.currentTime), now: Number(document.timeline.currentTime) };
    });
  // Let it run a while first, so a loop that started over from 0 would show.
  await expect.poll(async () => (await loop()).time).toBeGreaterThan(500);
  await ticker(page).hover();
  await expect.poll(async () => (await loop()).state).toBe('paused');
  const stopped = await loop();
  // A quarter of a second later on the page's own time, the line is where it stopped.
  await expect.poll(async () => (await loop()).now).toBeGreaterThan(stopped.now + 250);
  expect((await loop()).time).toBe(stopped.time);

  // Moved away, it goes on from where it stopped: past it, by no more than the page's time since just before the
  // mouse left (plus a frame or so).
  const left = (await loop()).now;
  await page.mouse.move(1, 1);
  await expect.poll(async () => (await loop()).time).toBeGreaterThan(stopped.time);
  const after = await loop();
  expect(after.state).toBe('running');
  expect(after.time - stopped.time).toBeLessThanOrEqual(after.now - left + 50);

  // A click opens the news list, under the ticker: the strike is coming, with its first day and the days until then.
  await ticker(page).click();
  const list = newsList(page);
  await expect(list).toBeVisible();
  await expect(ticker(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(list.locator('.news-group h4')).toHaveText([t('en', 'news.coming')]);
  const row = newsRow(list, `${t('en', 'ev.strike.name')} · ${city}`);
  await expect(row.locator('small')).toHaveText(
    `${t('en', 'game.day', { day: ev.startDay })} · ${tn('en', 'news.inDays', ev.startDay - ev.announcedDay)}`,
  );
  const listBox = (await list.boundingBox())!;
  const tickerBox = (await ticker(page).boundingBox())!;
  expect(listBox.y).toBeGreaterThanOrEqual(tickerBox.y + tickerBox.height);
  // The list doesn't hold the clock.
  await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(ticker(page)).toBeFocused();
});

test('a stuck ship makes a queue at the canal', async ({ page }) => {
  // The save has at least two ships waiting at the canal on its busiest day, each in a line of its own.
  const game = eventGameWhere('stuck', (g) => {
    const { ships, lines } = busiestFor(g);
    return ships >= 2 && lines === ships;
  }, 'at least two ships wait at the canal, each in a line of its own');
  const ev = announced(game);
  const gate = ev.gate!;
  const place = t('en', `place.${gate}`);
  const head = t('en', 'ev.stuck.head', { canal: place });
  // How many of its ships the card says are due to pass, as the rules counted them.
  const next = structuredClone(game);
  stepDay(next);
  const due = Number(next.cards[0]?.kind === 'event' ? next.cards[0].you.params?.n : NaN);
  const busiest = busiestFor(game);

  await open(page, game);
  await play(page, 1);
  // No warning: the canal is closed from the day the card comes, and the card holds the clock then.
  const card = eventCard(page, head);
  await expect(card).toBeVisible();
  await expect(card.locator('.news-you')).toContainText(tn('en', 'news.you.pass', due, { place }));
  const closed = (n: number) => t('en', 'map.evMark', { what: t('en', 'news.fx.closed', { place }), n });
  await expect(marker(page, gate)).toHaveText(closed(lasts(ev)));
  await expectHeld(page, ev.startDay);
  await gotIt(card).click();

  await playTo(page, busiest.day);
  await expect(marker(page, gate)).toHaveText(closed(ev.endDay - busiest.day + 1));
  await expect.poll(() => shipsWaiting(page, place)).toBe(busiest.ships);
  // The waiting ships stand in a queue near the canal's ring, none drawn on top of another. A ship waits no further
  // back than where it stopped, so two in line can stand closer than a ship's length, but never on one spot.
  const says = t('en', 'map.shipWaiting', { place });
  const ring = (await page.locator(`.ev-ring[data-ring-for="${gate}"]`).boundingBox())!;
  const ships = await page.locator('[data-testid="ship"]').evaluateAll(
    (els, says) =>
      els
        .filter((el) => el.querySelector(':scope > title')!.textContent!.includes(says))
        .map((el) => {
          const r = el.querySelector('.ship-hull')!.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
        }),
    says,
  );
  const ringAt = { x: ring.x + ring.width / 2, y: ring.y + ring.height / 2 };
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const [i, a] of ships.entries()) {
    for (const b of ships.slice(i + 1)) expect(apart(a, b), 'two waiting ships on one spot').toBeGreaterThanOrEqual(a.w / 4);
  }
  // The nearest is at the entrance, within a ship's length or two of the ring, and the queue trails off from there.
  const nearest = Math.min(...ships.map((sh) => apart(sh, ringAt)));
  expect(nearest).toBeLessThanOrEqual(2 * ships[0].w + ring.width / 2);

  // The day after it ends, the canal opens and the queue sails on.
  await playTo(page, ev.endDay + 1);
  await expect(marker(page, gate)).toHaveCount(0);
  await expect.poll(() => shipsWaiting(page, place)).toBe(0);
});

test('a crowded line at the canal waits in a group beside its first ship', async ({ page }) => {
  // Three or more ships in one line, checked on a day none of the ships waiting there arrived. A ship on its first
  // day of waiting still stands where it stopped, and the rules can stop it closer to the first in line than a
  // quarter of a ship (174 km, 3.99 px against a 4.0 px floor, in the save of issue #57); it slides to its spot that
  // day.
  const game = eventGameWhere('stuck', (g) => {
    const ev = announced(g);
    return crowdedLine(g, ev.gate!, ev.startDay, ev.endDay) !== null;
  }, 'three or more ships wait in one line at the canal');
  const ev = announced(game);
  const gate = ev.gate!;
  const place = t('en', `place.${gate}`);
  const crowd = crowdedLine(game, gate, ev.startDay, ev.endDay)!;

  await open(page, game);
  await play(page, 1);
  await gotIt(eventCard(page, t('en', 'ev.stuck.head', { canal: place }))).click();
  await playTo(page, crowd.day);
  const says = t('en', 'map.shipWaiting', { place });
  for (const id of crowd.ids) await expect(page.locator(`[data-ship="${id}"] > title`)).toContainText(says);
  // No ship of the line is drawn on top of another, and the group stays by the canal's ring.
  const ring = (await page.locator(`.ev-ring[data-ring-for="${gate}"]`).boundingBox())!;
  const ships = await page.locator('[data-testid="ship"]').evaluateAll(
    (els, ids) =>
      els
        .filter((el) => ids.includes(el.getAttribute('data-ship')!))
        .map((el) => {
          const r = el.querySelector('.ship-hull')!.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
        }),
    crowd.ids,
  );
  expect(ships).toHaveLength(crowd.ids.length);
  const ringAt = { x: ring.x + ring.width / 2, y: ring.y + ring.height / 2 };
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const [i, a] of ships.entries()) {
    for (const b of ships.slice(i + 1)) expect(apart(a, b), 'two waiting ships on one spot').toBeGreaterThanOrEqual(a.w / 4);
  }
  const nearest = Math.min(...ships.map((sh) => apart(sh, ringAt)));
  expect(nearest).toBeLessThanOrEqual(2 * ships[0].w + ring.width / 2);
  const farthest = Math.max(...ships.map((sh) => apart(sh, ringAt)));
  expect(farthest, 'the group stays by the canal').toBeLessThanOrEqual(3 * ships[0].w + ring.width / 2);
});

test("an accident's task can be worked off in Operations", async ({ page }) => {
  // The accident hits a ship still at sea, which its hold keeps one day longer than its delay, so a count read from
  // the event's dates would be one too many. Its task waits unstarted on its first day, so the screen shows it start.
  const game = eventGameWhere('accident', (g) => {
    const ev = announced(g);
    const task = played(g, 1).tasks.find((x) => x.kind === 'incident');
    return lasts(ev) !== ev.late && task?.progress === 0;
  }, 'the accident hits a ship still at sea and its task waits unstarted on its first day');
  const s = played(game, 1);
  const ev = s.events!.live[0];
  expect(lasts(ev), 'the ship is due in port today').not.toBe(ev.late);
  const sh = s.shipments.find((x) => x.id === ev.shipmentIds[0])!;
  const task = s.tasks.find((x) => x.kind === 'incident')!;
  const head = t('en', ev.form === 2 ? 'ev.accident.head2' : 'ev.accident.head', { ship: ev.ship! });
  const late = tn('en', 'news.lateBy', ev.late!);
  // The day the Operations staff finish it, by the rules.
  const doneOn = (() => {
    const c = structuredClone(game);
    while (c.day <= task.deadline) {
      playOn(c, 1);
      if (!c.tasks.some((x) => x.id === task.id)) return c.day;
    }
    throw new Error('the incident task went late');
  })();

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, head);
  await expect(card).toBeVisible();
  await expect(card.locator('.launch-text')).toHaveText(
    t('en', ev.form === 2 ? 'card.accident2' : 'card.accident', { days: ev.late! }),
  );
  await expect(card.locator('.news-you')).toContainText(
    t('en', 'news.you.ship', { ship: ev.ship!, customer: customerName(s, sh) }),
  );
  await gotIt(card).click();

  // The ticker, the list and the ship's tooltip give the delay the card promised.
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${late}`));
  await expectListSays(page, `${t('en', 'ev.accident.name')} · ${ev.ship}`, late);
  await expect(page.locator(`[data-ship="${sh.id}"] > title`)).toContainText(
    t('en', 'map.shipLate.other', { ship: '', n: ev.late!, reason: '' }).trim(),
  );

  // Its incident task waits in Operations, tagged, named for the headline and the customer, and is worked off before
  // its deadline.
  const incident = operations(page)
    .locator('li.task')
    .filter({ hasText: t('en', 'task.incident', { what: head, customer: customerName(s, sh) }) });
  const notStarted = /^0\.0 \/ /;
  await expect(incident).toHaveCount(1);
  await expect(incident.locator('.task-tag')).toHaveText(t('en', 'task.incidentTag'));
  await expect(incident.locator('.task-progress')).toHaveText(notStarted);
  await playTo(page, doneOn - 1);
  await expect(incident).toHaveCount(1);
  await expect(incident.locator('.task-progress')).not.toHaveText(notStarted);
  await expect(incident.locator('.due')).not.toHaveText(t('en', 'task.overdue'));
  await playTo(page, doneOn);
  await expect(incident).toHaveCount(0);
});

test('letting someone go from their card', async ({ page }) => {
  // The run's first downturn: its card says where to let staff go.
  const game = eventGame('tariff');
  const s = played(game, 1);
  const clerk = s.employees.find((e) => e.dept === 'ops' && !e.isOwner)!;
  const cost = letGoCost(nextDayEffects(s), clerk);
  const usd = (n: number) => formatMoney('en', n);
  const staff = page.locator('.pill').filter({ has: page.getByText('staff', { exact: true }) }).locator('b');

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, t('en', 'ev.tariff.head'));
  await expect(card.locator('.confirm-note')).toHaveText(t('en', 'news.letGoTip'));
  await gotIt(card).click();
  const before = await cash(page);
  await expect(staff).toHaveText(String(s.employees.length));

  await operations(page).locator(`[data-chip="${clerk.id}"]`).click();
  const letGo = page.locator('.staff-pop .let-go');
  await expect(letGo).toHaveText(t('en', 'staff.letGoBtn', { cost: usd(cost) }));
  await letGo.click();
  await expect(page.locator('.let-go-ask')).toContainText(t('en', 'staff.letGoAsk', { name: clerk.name, cost: usd(cost) }));
  await page.locator('.let-go-ask').getByRole('button', { name: t('en', 'staff.letGoYes'), exact: true }).click();

  await expect(operations(page).locator(`[data-chip="${clerk.id}"]`)).toHaveCount(0);
  await expect(staff).toHaveText(String(s.employees.length - 1));
  expect(await cash(page)).toBe(before - cost);
  await expect(page.getByText(t('en', 'log.letGo', { name: clerk.name, amount: usd(cost) }))).toBeVisible();
});

test('a tariff says when it takes effect, then that nobody knows how long', async ({ page }) => {
  const game = eventGame('tariff');
  const ev = announced(game);
  const rush = ev.turnDay! - ev.startDay;
  const head = t('en', 'ev.tariff.head');
  const name = t('en', 'ev.tariff.name');

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, head);
  await expect(card.locator('.launch-text')).toHaveText(t('en', 'card.tariff', { n: rush }));
  await gotIt(card).click();
  // Through the rush the list and the ticker count down to the day it takes effect: on its first day and its last.
  for (const n of [rush, 1]) {
    await playTo(page, ev.turnDay! - n);
    await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.inDays', n)}`));
    await expectListSays(page, name, tn('en', 'news.takesEffect', n));
  }
  await playTo(page, ev.turnDay!);
  await expectListSays(page, name, t('en', 'news.unknownEnd'));
});

test('a cyberattack: the card, the ticker, the list and the Operations tag count the same days left', async ({ page }) => {
  const game = eventGame('cyber');
  const ev = announced(game);
  const head = t('en', 'ev.cyber.head', { carrier: ev.carrier! });
  const tag = operations(page).locator('.fx-tag.is-carrier');
  /** Every count on screen today says `n` days left. */
  const expectDaysLeft = async (n: number) => {
    await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.daysLeft', n)}`));
    await expect(tag).toHaveText(t('en', 'dept.carrierDownTag', { n }));
    await expectListSays(page, `${t('en', 'ev.cyber.name')} · ${ev.carrier}`, tn('en', 'news.daysLeft', n));
  };

  await open(page, game);
  await play(page, 1);
  // On its first day the card says "for n days" and holds the clock, and the ticker and the tag, under the card, say
  // n days left.
  const card = eventCard(page, head);
  await expect(card.locator('.launch-text')).toHaveText(t('en', 'card.cyber', { days: lasts(ev) }));
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.daysLeft', lasts(ev))}`));
  await expect(tag).toHaveText(t('en', 'dept.carrierDownTag', { n: lasts(ev) }));
  await expectHeld(page, ev.startDay);
  await gotIt(card).click();
  await expectDaysLeft(lasts(ev));

  // A day later, and on its last day: one day fewer, then 1.
  for (const on of [ev.startDay + 1, ev.endDay]) {
    await playTo(page, on);
    await expectDaysLeft(ev.endDay - on + 1);
  }
  await playTo(page, ev.endDay + 1);
  await expect(tag).toHaveCount(0);
  // Its end names it as the list did, carrier and all; the list itself no longer has a row for it.
  const over = t('en', 'news.overAt', { event: t('en', 'ev.cyber.name'), where: ev.carrier! });
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(over));
  await ticker(page).click();
  await expect(newsList(page).locator('.news-item')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.log-lines').getByText(over, { exact: true })).toBeVisible();
});

test("a strike: the card, the ticker, the list and the map's marker count the same days left", async ({ page }) => {
  const game = eventGame('strike');
  const ev = announced(game);
  const port = ev.portIds[0] as PortId;
  const city = t('en', PORTS[port].cityKey);
  const started = t('en', 'news.startedAt', { event: t('en', 'ev.strike.name'), where: city });

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, t('en', 'ev.strike.head', { port: city }));
  await expect(card.locator('.launch-text')).toHaveText(
    t('en', 'card.strike', { port: city, n: ev.startDay - ev.announcedDay, days: lasts(ev) }),
  );
  await gotIt(card).click();

  // From its first day, the card's "lasts n days", down to 1 on its last.
  for (const on of [ev.startDay, ev.startDay + 1, ev.endDay]) {
    await playTo(page, on);
    const n = ev.endDay - on + 1;
    await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${started} · ${tn('en', 'news.daysLeft', n)}`));
    await expect(marker(page, port)).toHaveText(t('en', 'map.evMark', { what: t('en', 'news.fx.strike', { port: city }), n }));
    await expectListSays(page, `${t('en', 'ev.strike.name')} · ${city}`, tn('en', 'news.daysLeft', n));
  }
});

test('the news list stays under the ticker when the pause banner pushes the map down', async ({ page }) => {
  const game = eventGame('strike');
  await open(page, game);
  await ticker(page).click();
  const list = newsList(page);
  await expect(list).toBeVisible();
  const gap = async () => (await list.boundingBox())!.y - (await ticker(page).boundingBox())!.y;
  const before = await gap();
  const tickerTop = (await ticker(page).boundingBox())!.y;
  // The strike is announced with the list open: its card waits for the list, and the banner saying why the game is
  // paused comes above the map, moving the ticker down. The list follows it.
  await play(page, 1);
  await expect(page.locator('.pause-banner')).toBeVisible();
  await expect(list).toBeVisible();
  await expect.poll(async () => (await ticker(page).boundingBox())!.y).toBeGreaterThan(tickerTop + 20);
  // The page's clock is held, so its frames come only as it runs: a few milliseconds of it, between looks.
  await expect
    .poll(async () => {
      await page.clock.runFor(20);
      return gap();
    })
    .toBe(before);
});

test('a version-4 save opens with the ticker and no card', async ({ page }) => {
  // A real save from before market events, as the game wrote it. Its seed draws an event within `oldSaveDelay` days
  // of its day, which the delay must hold back.
  const v4 = v4Save as unknown as GameState;
  expect(v4.version).toBe(4);
  const undelayed = drawSchedule(v4.seed, v4.day + 1).schedule[0].day;
  expect(undelayed, 'no event would come within the delay anyway').toBeLessThan(v4.day + E.oldSaveDelay);

  await open(page, v4);
  await expect(ticker(page)).toBeVisible();
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(t('en', 'news.quiet')));
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Past the day that event would have come, and to the delay's last day: no card, and the ticker stays quiet.
  await playTo(page, v4.day + E.oldSaveDelay - 1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(t('en', 'news.quiet')));

  // Its events are still to come, after the delay: the save holds them (pausing saves it).
  await paused(page).click();
  const stored = await storedGame(page);
  expect(stored.events!.schedule[0].day).toBeGreaterThanOrEqual(v4.day + E.oldSaveDelay);
});

test.describe('on the phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('the news list opens as a sheet', async ({ page }) => {
    const game = eventGame('strike');
    const ev = announced(game);
    const city = t('en', PORTS[ev.portIds[0] as PortId].cityKey);
    await open(page, game);
    await play(page, 1);
    await gotIt(page.getByRole('dialog')).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await ticker(page).tap();
    const sheet = newsList(page);
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveClass(/\bsheet\b/);
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
    await expect(newsRow(sheet, `${t('en', 'ev.strike.name')} · ${city}`).locator('small')).toHaveText(
      `${t('en', 'game.day', { day: ev.startDay })} · ${tn('en', 'news.inDays', ev.startDay - ev.announcedDay)}`,
    );
    // A bottom sheet: the window's full width, its foot on the window's foot.
    await expect
      .poll(async () => {
        const box = (await sheet.boundingBox())!;
        return [Math.round(box.x), Math.round(box.x + box.width), Math.round(box.y + box.height)];
      })
      .toEqual([0, 375, 812]);

    await sheet.getByRole('button', { name: t('en', 'pop.close') }).tap();
    await expect(sheet).toBeHidden();
    await expect(ticker(page)).toBeFocused();
  });
});

/**
 * A click on the news list's row, or on the event's tag on the map, opens its card again (§12): the same words, the
 * day they're from and where things stand now. Real pointer and touch input, at laptop and phone size.
 */
/** Space pauses the running game and resumes it, whatever has the focus, and opens nothing. */
async function expectSpacePauses(page: Page): Promise<void> {
  const pause = page.locator('.speed-btn').first();
  await page.keyboard.press('Space');
  await expect(pause).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

for (const size of [
  { name: 'laptop', viewport: { width: 1280, height: 800 }, touch: false },
  { name: 'phone', viewport: { width: 375, height: 667 }, touch: true },
]) {
  test.describe(`on the ${size.name} (${size.viewport.width}×${size.viewport.height})`, () => {
    test.use(size.touch ? { viewport: size.viewport, hasTouch: true, isMobile: true } : { viewport: size.viewport });
    const press = (target: Locator) => (size.touch ? target.tap() : target.click());
    const noSideScroll = (page: Page) =>
      expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.viewport.width);

    test("the news list's row and the map's tag open the event's card again", async ({ page }) => {
      const game = eventGame('strike');
      const ev = announced(game);
      const port = ev.portIds[0] as PortId;
      const city = t('en', PORTS[port].cityKey);
      const head = t('en', 'ev.strike.head', { port: city });
      const body = t('en', 'card.strike', { port: city, n: ev.startDay - ev.announcedDay, days: lasts(ev) });
      const news = t('en', 'card.form.news');
      const now = t('en', 'card.now');

      await open(page, game);
      await play(page, 1);
      await press(gotIt(eventCard(page, head)));
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await play(page, 2);

      // From the list: the row closes it and opens the card as it was announced, with its day and where it stands.
      await press(ticker(page));
      await press(newsRow(newsList(page), `${t('en', 'ev.strike.name')} · ${city}`));
      await expect(newsList(page)).toBeHidden();
      const card = eventCard(page, head);
      await expect(card).toBeVisible();
      await expect(card.locator('.launch-form')).toHaveText(`${news} · ${t('en', 'game.day', { day: ev.announcedDay })}`);
      await expect(card.locator('.launch-text')).toHaveText(body);
      await expect(card.locator('.news-you').nth(1)).toHaveText(
        `${now}${t('en', 'game.day', { day: ev.startDay })} · ${tn('en', 'news.inDays', ev.startDay - ev.announcedDay - 2)}`,
      );
      await noSideScroll(page);
      await expectHeld(page, ev.announcedDay + 2);
      await press(gotIt(card));
      await expect(card).toBeHidden();
      await expect(ticker(page)).toBeFocused();
      await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
      await expectSpacePauses(page);

      // From the map, once the strike has started and its tag is there.
      await playTo(page, ev.startDay + 1);
      const tag = page.locator(`.ev-tag[data-event-id="${ev.id}"]`);
      const left = tn('en', 'news.daysLeft', lasts(ev) - 1);
      await press(tag);
      await expect(card).toBeVisible();
      await expect(card.locator('.news-you').nth(1)).toHaveText(`${now}${t('en', 'news.fx.strike', { port: city })} · ${left}`);
      await noSideScroll(page);
      await expectHeld(page, ev.startDay + 1);
      await press(gotIt(card));
      await expect(card).toBeHidden();
      await expect(tag).toBeFocused();
      await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
      await expectSpacePauses(page);
      // Enter on the focused tag opens it again.
      await page.keyboard.press('Enter');
      await expect(card).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
    });

    test("at the busiest the rules allow, each canal's or strait's ring opens its event or the news list, and every agent's port still opens", async ({ page }) => {
      test.slow();
      const { game, at } = gateSigns();
      await open(page, game);
      let pressed = 0;
      for (const [gate, events] of Object.entries(at)) {
        const ring = page.locator(`.ev-ring[data-ring-for="${gate}"]`);
        await ring.scrollIntoViewIfNeeded();
        const box = (await ring.boundingBox())!;
        const [cx, cy, r] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 2];
        // Its middle and four points near its edge, inside it as drawn. Only a tag or a port's dot drawn there, or
        // something over the map, comes before the ring.
        const points = [[cx, cy], [cx + r * 0.7, cy], [cx - r * 0.7, cy], [cx, cy + r * 0.7], [cx, cy - r * 0.7]];
        for (const [x, y] of points) {
          const free = await page.evaluate(([x, y]) => {
            const top = document.elementFromPoint(x, y);
            if (!top?.closest('svg.world-map')) return false;
            const on = (el: Element) => {
              const b = el.getBoundingClientRect();
              return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
            };
            return ![...document.querySelectorAll('.ev-tag .ev-bubble, circle.port')].some(on);
          }, [x, y]);
          if (!free) continue;
          pressed++;
          if (size.touch) await page.touchscreen.tap(x, y);
          else await page.mouse.click(x, y);
          // Panama, with its two events, opens the news list; every other ring its one event's card.
          const opened = gate === 'panama' ? newsList(page) : eventCard(page, t('en', `ev.${events[0].event}.name`));
          expect(events.length).toBe(gate === 'panama' ? 2 : 1);
          await expect(opened, `${gate} at ${Math.round(x - cx)},${Math.round(y - cy)}`).toBeVisible();
          await expect(page.getByRole('dialog')).toHaveCount(1);
          await page.keyboard.press('Escape');
          await expect(page.getByRole('dialog')).toHaveCount(0);
        }
      }
      expect(pressed).toBeGreaterThanOrEqual(Object.keys(at).length * 3);

      // A tag wins over what it's drawn on, so every agent's port must keep a spot of its own that a tag doesn't
      // cover: its place (the pin's tip), the rest of its head, or its label. None may be hidden whole.
      const ports = await page.locator('svg.world-map [role="button"][data-port]').evaluateAll((pins) =>
        pins.filter((pin) => !pin.querySelector('.pin-house')).map((pin) => pin.getAttribute('data-port')!),
      );
      expect(ports.length).toBeGreaterThanOrEqual(20);
      const hidden: string[] = [];
      for (const port of ports) {
        await page.locator(`svg.world-map [role="button"][data-port="${port}"]`).scrollIntoViewIfNeeded();
        const pin = await agentSpots(page, port);
        if (pin.spots.length === 0) hidden.push(port);
        else await expectOpens(page, pin);
      }
      expect(hidden).toEqual([]);
    });

    /**
     * An agent's pin with the spots that could open it: its place (the pin's tip), the rest of its head and its label,
     * less those under a tag or out of view (off the map, or under something else on the page).
     */
    async function agentSpots(page: Page, port: string) {
      return page.evaluate((port) => {
        const tags = [...document.querySelectorAll('.ev-tag .ev-bubble')].map((el) => el.getBoundingClientRect());
        const onTag = ([x, y]: [number, number]) => tags.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
        const inView = ([x, y]: [number, number]) => !!document.elementFromPoint(x, y)?.closest('svg.world-map');
        const pin = document.querySelector(`svg.world-map [role="button"][data-port="${port}"]`)!;
        const shape = pin.querySelector('.pin-shape')!.getBoundingClientRect();
        const x = shape.left + shape.width / 2;
        const spots: [number, number][] = [[x, shape.bottom - 1], [x, shape.top + shape.height * 0.4]];
        const label = document.querySelector(`[data-label-for="${port}"] .pin-bubble`)?.getBoundingClientRect();
        if (label) spots.push([label.left + label.width / 2, label.top + label.height / 2]);
        return { port, spots: spots.filter((p) => inView(p) && !onTag(p)) };
      }, port);
    }

    /** One of the pin's spots, pressed, opens its port's popup. */
    async function expectOpens(page: Page, pin: { port: string; spots: [number, number][] }) {
      let opens = false;
      for (const [x, y] of pin.spots) {
        if (size.touch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        await expect(page.getByRole('dialog')).toHaveCount(1);
        opens = (await page.locator(`[data-pop="${pin.port}"]`).count()) === 1;
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        if (opens) break;
      }
      expect(opens, `${pin.port} opens from one of ${JSON.stringify(pin.spots)}`).toBe(true);
    }

    if (size.touch) {
      test('a finger dragged across a tag scrolls the map strip and opens nothing', async ({ page }) => {
        const game = eventGame('strike');
        const ev = announced(game);
        await open(page, game);
        await play(page, 1);
        await gotIt(page.getByRole('dialog')).tap();
        await playTo(page, ev.startDay);
        const tag = page.locator(`.ev-tag[data-event-id="${ev.id}"]`);
        await tag.scrollIntoViewIfNeeded();
        const strip = page.locator('.map-strip');
        const box = (await tag.boundingBox())!;
        const before = await strip.evaluate((el) => el.scrollLeft);
        // Real touch events, as `swipe` in layout.spec.ts sends them: a sideways drag starting on the tag.
        const cdp = await page.context().newCDPSession(page);
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        const dx = before > 100 ? 120 : -120;
        let time = Date.now() / 1000;
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: number | null, after = 0.016) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === null ? [] : [{ x: at, y }], timestamp: (time += after) });
        await touch('touchStart', x);
        for (let i = 1; i <= 10; i++) await touch('touchMove', x + (dx * i) / 10);
        await touch('touchMove', x + dx, 0.2);
        await touch('touchEnd', null);
        await cdp.detach();
        await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).not.toBe(before);
        await expect(page.getByRole('dialog')).toHaveCount(0);
      });
    }
  });
}
