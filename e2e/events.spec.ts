import { expect, test, type Locator, type Page } from '@playwright/test';
import v4Save from '../src/app/__fixtures__/saves/v4/day-0500-agents-signed.json' with { type: 'json' };
import { SAVE_KEY } from '../src/app/persistence';
import { formatMoney, t, tn } from '../src/i18n';
import { B } from '../src/rules/balance';
import { customerName } from '../src/rules/chain';
import { nextDayEffects } from '../src/rules/effects';
import { letGoCost } from '../src/rules/letGo';
import type { MarketEvent } from '../src/rules/marketEvents';
import { stepDay } from '../src/rules/step';
import type { GameState } from '../src/rules/types';
import { PORTS, type PortId } from '../src/rules/world';
import { eventGame, seedSave } from './saves';

/**
 * Market events as a player meets them (§12): each test seeds a careful player's company with one event due the next
 * day, opens it with the page's clock held, and plays the game's days on that clock, so each check happens on the day
 * it names. What a test expects comes from the same save played on in Node with the rules, read through the words the
 * game says them in, so the numbers can change with the balance.
 */

const E = B.events;
const START = new Date('2027-01-01T00:00:00Z');
/** The speed the tests play at, the game's fastest. */
const SPEED = 5;
const playing = (page: Page) => page.getByRole('button', { name: `${SPEED}×` });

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
/** A row of the news list, by its title. */
const newsRow = (list: Locator, title: string) => {
  const exactly = new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
  return list.locator('.news-item').filter({ has: list.page().locator('b', { hasText: exactly }) });
};

/** `game` played on for `days` days by a player who puts every card away at once, as the page plays it. */
function played(game: GameState, days: number): GameState {
  const s = structuredClone(game);
  for (let i = 0; i < days; i++) {
    stepDay(s);
    s.cards = [];
    s.pauseReasons = [];
  }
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

/** The ships the map shows waiting at `place` (a port or a gate id) on `day`, by the rules. */
function waitingAt(s: GameState, place: string): number {
  return s.shipments.filter((sh) => {
    const hold = sh.voyage?.hold;
    return hold?.place === place && hold.since <= s.day && s.day <= hold.until;
  }).length;
}

/** The day from `from` through `to` on which the most ships wait at `place`, and how many do. */
function busiestDay(game: GameState, place: string, from: number, to: number): { day: number; ships: number } {
  const s = played(game, from - game.day);
  let best = { day: s.day, ships: waitingAt(s, place) };
  while (s.day < to) {
    stepDay(s);
    const ships = waitingAt(s, place);
    if (ships > best.ships) best = { day: s.day, ships };
  }
  return best;
}

/** The ship tooltips on the map that say the ship waits at `place` (a city or a canal, in words). */
function shipsWaiting(page: Page, place: string): Promise<number> {
  const says = t('en', 'map.shipWaiting', { place });
  return page.locator('[data-testid="ship"] > title').evaluateAll(
    (titles, says) => titles.filter((el) => el.textContent!.includes(says)).length,
    says,
  );
}

test('a strike is announced, pauses the game, closes the port on the map and ends', async ({ page }) => {
  const game = eventGame('strike');
  const ev = announced(game);
  const port = ev.portIds[0] as PortId;
  const city = t('en', PORTS[port].cityKey);
  const name = t('en', 'ev.strike.name');
  const head = t('en', 'ev.strike.head', { port: city });
  const warning = ev.startDay - ev.announcedDay;
  const busiest = busiestDay(game, port, ev.startDay, ev.endDay);
  expect(busiest.ships, 'no ship of the company waits for the strike').toBeGreaterThan(0);

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, head);
  await expect(card).toBeVisible();
  await expect(card.locator('.launch-text')).toHaveText(t('en', 'card.strike', { port: city, n: warning, days: lasts(ev) }));
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.inDays', warning)}`));
  // The card holds the clock: the page's clock runs on, the game's day doesn't.
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  await play(page, 3);
  await expect(day(page)).toHaveText(String(ev.announcedDay));
  // A warning closes nothing yet.
  await expect(marker(page, port)).toHaveCount(0);

  await gotIt(card).click();
  await expect(card).toBeHidden();
  await expect(playing(page)).toHaveAttribute('aria-pressed', 'true');
  await play(page, warning);
  await expect(day(page)).toHaveText(String(ev.startDay));
  await expect(ticker(page)).toHaveAttribute(
    'aria-label',
    tickerSays(`${t('en', 'news.started', { event: name })} · ${tn('en', 'news.daysLeft', lasts(ev))}`),
  );
  await expect(marker(page, port)).toHaveText(
    t('en', 'map.evMark', { what: t('en', 'news.fx.strike', { port: city }), n: lasts(ev) }),
  );

  // Ships bound for the port wait offshore.
  await play(page, busiest.day - ev.startDay);
  await expect(day(page)).toHaveText(String(busiest.day));
  await expect.poll(() => shipsWaiting(page, city)).toBe(busiest.ships);

  // The day after its last, it's over: the marker goes, the ticker says so, and no ship waits. Neither its start nor
  // its end held the clock.
  await play(page, ev.endDay + 1 - busiest.day);
  await expect(day(page)).toHaveText(String(ev.endDay + 1));
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(t('en', 'news.over', { event: name })));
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

  // Where the scrolling line is: its loop's state and time. The loop runs on the browser's own time, not the clock's.
  const track = ticker(page).locator('.news-track').first();
  const loop = () =>
    track.evaluate((el) => {
      const [a] = el.getAnimations();
      return { state: a.playState, time: Number(a.currentTime) };
    });
  await expect.poll(async () => (await loop()).state).toBe('running');
  await ticker(page).hover();
  await expect.poll(async () => (await loop()).state).toBe('paused');
  const stopped = (await loop()).time;
  await expect.poll(async () => (await loop()).time).toBe(stopped);
  await page.mouse.move(1, 1);
  await expect.poll(async () => (await loop()).state).toBe('running');
  await expect.poll(async () => (await loop()).time).toBeGreaterThan(stopped);

  // A click opens the news list, under the ticker: the strike is coming, with its first day and the days until then.
  await ticker(page).click();
  const list = page.getByRole('dialog', { name: t('en', 'news.title') });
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
  const game = eventGame('stuck');
  const ev = announced(game);
  const gate = ev.gate!;
  const place = t('en', `place.${gate}`);
  const head = t('en', 'ev.stuck.head', { canal: place });
  // How many of its ships the card says are due to pass, as the rules counted them.
  const next = structuredClone(game);
  stepDay(next);
  const due = Number(next.cards[0]?.kind === 'event' ? next.cards[0].you.params?.n : NaN);
  const busiest = busiestDay(game, gate, ev.startDay, ev.endDay);
  expect(busiest.ships, 'too few ships wait at the canal to make a queue').toBeGreaterThanOrEqual(2);

  await open(page, game);
  await play(page, 1);
  // No warning: the canal is closed from the day the card comes.
  const card = eventCard(page, head);
  await expect(card).toBeVisible();
  await expect(card.locator('.news-you')).toContainText(tn('en', 'news.you.pass', due, { place }));
  const closed = (n: number) => t('en', 'map.evMark', { what: t('en', 'news.fx.closed', { place }), n });
  await expect(marker(page, gate)).toHaveText(closed(lasts(ev)));
  await gotIt(card).click();

  await play(page, busiest.day - ev.startDay);
  await expect(day(page)).toHaveText(String(busiest.day));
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
  await play(page, ev.endDay + 1 - busiest.day);
  await expect(marker(page, gate)).toHaveCount(0);
  await expect.poll(() => shipsWaiting(page, place)).toBe(0);
});

test("an accident's task can be worked off in Operations", async ({ page }) => {
  // Events' stream 1: the accident hits a ship still at sea, which its hold keeps one day longer than its delay
  // (R35), so a count read from the event's dates would be one too many.
  const game = eventGame('accident', { rngState: 1 });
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
      stepDay(c);
      c.cards = [];
      c.pauseReasons = [];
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

  // The ticker, the list and the ship's tooltip give the delay the card promised (R35).
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${late}`));
  await ticker(page).click();
  const list = page.getByRole('dialog', { name: t('en', 'news.title') });
  await expect(newsRow(list, `${t('en', 'ev.accident.name')} · ${ev.ship}`).locator('.is-left')).toHaveText(late);
  await page.keyboard.press('Escape');
  await expect(page.locator(`[data-ship="${sh.id}"] > title`)).toContainText(
    t('en', 'map.shipLate.other', { ship: '', n: ev.late!, reason: '' }).trim(),
  );

  // Its incident task waits in Operations, tagged, named for the headline and the customer, and is worked off before
  // its deadline.
  const incident = operations(page)
    .locator('li.task')
    .filter({ hasText: t('en', 'task.incident', { what: head, customer: customerName(s, sh) }) });
  await expect(incident).toHaveCount(1);
  await expect(incident.locator('.task-tag')).toHaveText(t('en', 'task.incidentTag'));
  await expect(incident.locator('.task-progress')).toHaveText(new RegExp(`^0\\.0 / `));
  await play(page, doneOn - 1 - ev.announcedDay);
  await expect(day(page)).toHaveText(String(doneOn - 1));
  await expect(incident.locator('.task-progress')).not.toHaveText(new RegExp(`^0\\.0 / `));
  await expect(incident.locator('.due')).not.toHaveText(t('en', 'task.overdue'));
  await play(page, 1);
  await expect(day(page)).toHaveText(String(doneOn));
  await expect(incident).toHaveCount(0);
});

test('letting someone go from their card', async ({ page }) => {
  // The run's first downturn: its card says where to let staff go.
  const game = eventGame('tariff');
  const s = played(game, 1);
  const clerk = s.employees.find((e) => e.dept === 'ops' && !e.isOwner)!;
  const cost = letGoCost(nextDayEffects(s), clerk);
  const usd = (n: number) => formatMoney('en', n);
  const moneyRow = (label: string) =>
    page.locator('.side .money-row').filter({ has: page.locator('dt', { hasText: label }) }).locator('dd');
  const cash = async () => Number((await moneyRow('Cash on hand').textContent())!.replace(/[^\d−-]/g, '').replace('−', '-'));
  const staff = page.locator('.pill').filter({ has: page.getByText('staff', { exact: true }) }).locator('b');

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, t('en', 'ev.tariff.head'));
  await expect(card.locator('.confirm-note')).toHaveText(t('en', 'news.letGoTip'));
  await gotIt(card).click();
  const before = await cash();
  await expect(staff).toHaveText(String(s.employees.length));

  await operations(page).locator(`[data-chip="${clerk.id}"]`).click();
  const letGo = page.locator('.staff-pop .let-go');
  await expect(letGo).toHaveText(t('en', 'staff.letGoBtn', { cost: usd(cost) }));
  await letGo.click();
  await expect(page.locator('.let-go-ask')).toContainText(t('en', 'staff.letGoAsk', { name: clerk.name, cost: usd(cost) }));
  await page.locator('.let-go-ask').getByRole('button', { name: t('en', 'staff.letGoYes'), exact: true }).click();

  await expect(operations(page).locator(`[data-chip="${clerk.id}"]`)).toHaveCount(0);
  await expect(staff).toHaveText(String(s.employees.length - 1));
  expect(await cash()).toBe(before - cost);
  await expect(page.getByText(t('en', 'log.letGo', { name: clerk.name, amount: usd(cost) }))).toBeVisible();
});

test('a tariff says when it takes effect, then that nobody knows how long', async ({ page }) => {
  const game = eventGame('tariff');
  const ev = announced(game);
  const rush = ev.turnDay! - ev.startDay;
  const head = t('en', 'ev.tariff.head');
  const row = (list: Locator) => newsRow(list, t('en', 'ev.tariff.name')).locator('.is-left');
  const list = page.getByRole('dialog', { name: t('en', 'news.title') });

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, head);
  await expect(card.locator('.launch-text')).toHaveText(t('en', 'card.tariff', { n: rush }));
  await gotIt(card).click();
  // Through the rush the list and the ticker count down to the day it takes effect (R32): on its first day and its last.
  for (const n of [rush, 1]) {
    await play(page, rush - n - (Number(await day(page).textContent()) - ev.startDay));
    await expect(day(page)).toHaveText(String(ev.turnDay! - n));
    await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.inDays', n)}`));
    await ticker(page).click();
    await expect(row(list)).toHaveText(tn('en', 'news.takesEffect', n));
    await page.keyboard.press('Escape');
  }
  await play(page, 1);
  await expect(day(page)).toHaveText(String(ev.turnDay));
  await ticker(page).click();
  await expect(row(list)).toHaveText(t('en', 'news.unknownEnd'));
});

test('a cyberattack: the card, the ticker, the list and the Operations tag count the same days left', async ({ page }) => {
  const game = eventGame('cyber');
  const ev = announced(game);
  const head = t('en', 'ev.cyber.head', { carrier: ev.carrier! });
  const tag = operations(page).locator('.fx-tag.is-carrier');
  const list = page.getByRole('dialog', { name: t('en', 'news.title') });
  /** Every count on screen today says `n` days left. */
  const expectDaysLeft = async (n: number) => {
    await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.daysLeft', n)}`));
    await expect(tag).toHaveText(t('en', 'dept.carrierDownTag', { n }));
    await ticker(page).click();
    await expect(newsRow(list, `${t('en', 'ev.cyber.name')} · ${ev.carrier}`).locator('.is-left')).toHaveText(
      tn('en', 'news.daysLeft', n),
    );
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
  };

  await open(page, game);
  await play(page, 1);
  // On its first day the card says "for n days", and the ticker and the tag, under the card, n days left.
  const card = eventCard(page, head);
  await expect(card.locator('.launch-text')).toHaveText(t('en', 'card.cyber', { days: lasts(ev) }));
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${head} · ${tn('en', 'news.daysLeft', lasts(ev))}`));
  await expect(tag).toHaveText(t('en', 'dept.carrierDownTag', { n: lasts(ev) }));
  await gotIt(card).click();
  await expectDaysLeft(lasts(ev));

  // A day later, and on its last day: one day fewer, then 1.
  for (const on of [ev.startDay + 1, ev.endDay]) {
    await play(page, on - Number(await day(page).textContent()));
    await expect(day(page)).toHaveText(String(on));
    await expectDaysLeft(ev.endDay - on + 1);
  }
  await play(page, 1);
  await expect(tag).toHaveCount(0);
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(t('en', 'news.over', { event: t('en', 'ev.cyber.name') })));
});

test("a strike: the card, the ticker, the list and the map's marker count the same days left", async ({ page }) => {
  const game = eventGame('strike');
  const ev = announced(game);
  const port = ev.portIds[0] as PortId;
  const city = t('en', PORTS[port].cityKey);
  const list = page.getByRole('dialog', { name: t('en', 'news.title') });
  const started = t('en', 'news.started', { event: t('en', 'ev.strike.name') });

  await open(page, game);
  await play(page, 1);
  const card = eventCard(page, t('en', 'ev.strike.head', { port: city }));
  await expect(card.locator('.launch-text')).toHaveText(
    t('en', 'card.strike', { port: city, n: ev.startDay - ev.announcedDay, days: lasts(ev) }),
  );
  await gotIt(card).click();
  await play(page, ev.startDay - ev.announcedDay);

  // From its first day, the card's "lasts n days", down to 1 on its last.
  for (const on of [ev.startDay, ev.startDay + 1, ev.endDay]) {
    await play(page, on - Number(await day(page).textContent()));
    await expect(day(page)).toHaveText(String(on));
    const n = ev.endDay - on + 1;
    await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(`${started} · ${tn('en', 'news.daysLeft', n)}`));
    await expect(marker(page, port)).toHaveText(t('en', 'map.evMark', { what: t('en', 'news.fx.strike', { port: city }), n }));
    await ticker(page).click();
    await expect(newsRow(list, `${t('en', 'ev.strike.name')} · ${city}`).locator('.is-left')).toHaveText(
      tn('en', 'news.daysLeft', n),
    );
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
  }
});

test('a version-4 save opens with the ticker and no card', async ({ page }) => {
  // A real save from before market events, as the game wrote it.
  const v4 = v4Save as unknown as GameState;
  expect(v4.version).toBe(4);
  await open(page, v4);
  await expect(ticker(page)).toBeVisible();
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(t('en', 'news.quiet')));
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Its events come no sooner than `oldSaveDelay` days on: until then, no card, and the ticker stays quiet.
  await play(page, E.oldSaveDelay - 1);
  await expect(day(page)).toHaveText(String(v4.day + E.oldSaveDelay - 1));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ticker(page)).toHaveAttribute('aria-label', tickerSays(t('en', 'news.quiet')));
  const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)!) as GameState, SAVE_KEY);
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
    const sheet = page.getByRole('dialog', { name: t('en', 'news.title') });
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
