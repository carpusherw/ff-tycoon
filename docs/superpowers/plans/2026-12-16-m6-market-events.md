# Milestone 6 — Market Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Real-world freight news happens during a run: 22 events close canals and ports, delay ships, and move demand and margins. The player reads about them in a ticker, on a card and on the map, and can let staff go to get through a slump.

**Architecture:** The run's events live in the save (`GameState.events`, null when off) with their own random stream. One daily step announces, starts and ends them. Events reach the game in two ways: demand, price and cyberattack events are effects in the shared list, and route, port and ship events act on voyages. A ship keeps today's two numbers (`departDay`, `arriveDay`) and gains a `voyage` record only once something disturbs it, so an undisturbed ship plays and saves exactly as now. The UI adds a ticker and news list, an event card, map markers and a Let go button.

**Tech Stack:** Unchanged (Vite 8.3.5, React 19.3.1, TypeScript 7.0.2, Vitest 5.0.5, Playwright 1.64.1, Node 24). No new dependencies.

**Spec:** `docs/superpowers/specs/ff-tycoon-design.md` §12 (all of it) and "Letting an employee go" in §8, plus §11's effects list, §16's First-time guidance, Saving and phone parts. **(owner)** and **(design call)** items are fixed; the owner approved the design on 2026-12-16. **(builder)** items are settled below. Look and copy come from `docs/mockups/m6-events.html`.

**Tracking:** GitHub issue #13. Branch `13-market-events`. End every commit message with `Refs #13`. The PR says `Closes #13`.

**Execution:** subagent-driven with Opus subagents, as for M3.5. Each task ends "ready for review" and gets a Codex review before a task that depends on it starts. Don't start until the owner says go.

## Builder choices (settled here; the owner may flip any)

- **Ships near a closed canal or strait compare two arrival days:** wait at the entrance, or take the shortest way that avoids every closed one. The earlier wins, waiting on a tie. They choose when they leave port, when a closure starts and when a hold ends. A ship that turned keeps its new course if the canal reopens.
- **A detour-only lane through the Sunda Strait.** Our map has none, so closing the Strait of Malacca would send ships almost round the world (up to 45 days extra). With Sunda the usual detour is about 2 days. It opens only while Malacca is closed: open all the time, it would shorten 12 everyday lanes.
- **Pirates wait for a ship.** If none of the player's sold ships is in pirate waters on the scheduled day, the event waits up to 10 days for one, then is dropped. So the ship on the map is where the card says it is.
- **Slumps can pile up (owner, 2026-12-16).** A tariff, fuel surcharge, rate war and pandemic may overlap, and their cuts multiply. In 4,000 simulated schedules about two runs in three had two at once, for around 60 days in all; the worst 90 days earned 59% of normal income in a typical run and 48% or less in the unluckiest tenth. Task 12 checks that a careful player survives it. If not, Normal goes back to one at a time and piling up becomes a Hardcore rule (#35).
- **The first half-year** (days 180–360) gets 1–3 events, then 3–5 a year. Nothing is announced in the run's last 30 days.
- **Surprises take effect the day they're announced.** Nobody could know, so a ship due in port, or due past the entrance, on that very day gets through. After a warning there's no such grace: a strike stops ships from its first day.
- **The card keeps the words it was made with**, so with "Pause for big moments" off a card read late still makes sense.
- **Ticker:** newest first. An announcement stays until the event starts, a running event until it ends, "over" news 5 days, a GoFreight launch 10 days.
- **Let go is always allowed**, even when the payment takes cash below zero: it is the way out of a slump. The button shows the salary as the card does, policies included.
- **An older save** gets the same schedule a new game with its seed would have, without the events before its day + 30.
- **Existing tests start with events off:** `createGame`'s `events` defaults to `false`; the app passes `true`.

---

## Scope

**In scope (#13):** §12, §8's letting go, save format 5, the day-150 note, the simulated-run check.

**Not in scope:** difficulty modes (#35); events that need M4 (#10); loans (#12); final number tuning (#14); events that ask the player to choose.

## Global Constraints

- **Everything in AGENTS.md:** `src/rules/` stays pure; every number in `balance.ts`; all text through `t()` in `en`, `zh-Hant`, `zh-Hans`; CSS color tokens only, both themes; no horizontal page scroll at 375 px.
- **Randomness:** everything about events draws from `s.events.rngState`, incident tasks included, never from `s.rngState`. With `events: null` a run plays exactly as today.
- **No politics, no real companies** (§12 Anti-goals): a tariff or conflict names no country or side; carriers and ships are made up; the stuck-ship headline keeps 運河大排長龍 / 运河大排长龙 and names no carrier.
- **One card per event.** Later stages go to the ticker and the log.
- **Save format:** `CURRENT_SAVE_VERSION = 5`, step `migrations[4]`, folder `saves/v5/`; `saves/v1`–`v4` frozen. v5 is unreleased until this PR merges, so tasks may delete and regenerate `saves/v5/`. Run `npx vitest --clearCache` after writing fixtures. The save budget stays 1,500,000 characters, and a day steps in under 20 ms in the stress run.
- **Words:** "Let go" is 資遣 / 辞退. "task", never "job".
- Run `npm test` and `npm run typecheck` before every commit; never `--no-verify`.

## Numbers (`B.events` in balance.ts)

All placeholders for #14, from §12's tables. Ranges are inclusive days.

```ts
events: {
  firstDay: 180, firstHalfYear: [1, 3], perYear: [3, 5], minGap: 20, sameEventGap: 360, funShare: 0.1,
  quietEnd: 30, oldSaveDelay: 30, pandemicYears: [3, 8], news: { over: 5, launch: 10 },
  offshoreKm: 250, queueDays: [3, 6],
  stuck: { lasts: [6, 10] }, drought: { warning: [14, 14], lasts: [60, 120] },
  conflict: { warning: [7, 7], lasts: [120, 240] }, strike: { warning: [10, 10], lasts: [5, 12] },
  congestion: { warning: [7, 7], lasts: [30, 60] }, typhoon: { warning: [3, 5], lasts: [2, 4] },
  gulls: { lasts: [2, 3] }, monster: { warning: [3, 3], lasts: [10, 20] },
  accident: { late: [5, 10] }, duck: { late: [3, 5] }, ghost: { late: [7, 7] },
  pirates: { late: [7, 14], waitDays: 10, caribbeanShare: 0.25 },
  bankrupt: { warning: [7, 7], late: [10, 20], share: 0.25, max: 6 },
  cyber: { lasts: [4, 8] },
  peak: { warning: [14, 14], lasts: [60, 60], requests: 1.3, margin: 1.15 },
  ecom: { warning: [14, 14], lasts: [120, 120], requests: 1.2 },
  tariff: { rush: [30, 45], slump: [90, 150], rushRequests: 1.4, slumpRequests: 0.6,
    pausedShare: 1 / 3, pausedAt: [0.3, 0.7], extendedShare: 0.2, extendedBy: [30, 60] },
  fuel: { warning: [7, 7], lasts: [60, 60], margin: 0.85 },
  rateWar: { warning: [14, 14], lasts: [150, 210], margin: 0.8 },
  pandemic: { warning: [14, 14], crash: 75, boom: 180, crashRequests: 0.5, boomRequests: 1.5, boomMargin: 2.5 },
  toy: { warning: [7, 7], lasts: [21, 21], requests: 1.5 }, cover: { lasts: [30, 30], newRequests: 1.25 },
},
```

`B.tasks.incident = { workload: [2, 3], minDuration: 3, deadlineDays: 8 }`. `B.guidance.revealDay.news = 150`.

## Review Focus

1. **A closed home port.** Every booking finished during a strike waits in port, and the ships leave together on the first open day; the invoice goes out then, not before. *Task 3.*
2. **Two closures on one course,** or a hold ending into another closure: the ship waits again or turns, and never skips a closed entrance or waits twice for the same queue. *Task 3.*
3. **A version-4 save with ships at sea** lands each of them on the day it was going to. *Tasks 2 and 3.*
4. **"Pause for big moments" off:** several event cards queue up, one of them for an event already over; each still reads right and Esc puts away one at a time. *Tasks 4 and 8.*
5. **A run that ends** (day 3600, or bankrupt) with events running: the end screen opens, nothing new is announced, the save loads. *Task 4.*
6. **Letting go the only person in a department,** or one holding a stalled booking or an incident task: the tasks queue, nothing is lost, and the month end bills only who is left. *Task 6.*
7. **The longest Chinese headline at 375 px,** with and without reduced motion: no page scroll, the timing stays readable. *Tasks 8 and 11.*

---

## File Structure

```
src/rules/
  marketEvents.ts   NEW: EVENT_IDS, EventId, GateId, WatersId, ScheduledEvent, MarketEvent, NewsLine, MarketEvents,
                    drawSchedule
  eventStep.ts      NEW: stepEvents, the picks (port, gate, ship), announce / start / end, cards, news, incident tasks
  voyage.ts         NEW: courses, gates, closures, holds, kmLeft, pointOnCourse, quotedTransitDays
  eventEffects.ts   NEW: eventEffects(s, day): what demand, price and cyber events do to the levers
  letGo.ts          NEW: letGoCost, canLetGo, letGo
  world.ts          DETOUR_EDGES, seaDistances
  types.ts, balance.ts, newGame.ts, step.ts, chain.ts, demand.ts, effects.ts, work.ts, deadlines.ts, guidance.ts,
  software.ts (launch news), names.ts (SHIP_NAMES, CARRIER_NAMES)
src/app/            migrations.ts, validateSave.ts, App.tsx, __fixtures__/saves/v5/ (generated)
src/ui/news/
  NewsTicker.tsx    NEW        NewsList.tsx   NEW        EventCardDialog.tsx   NEW
  EventPicture.tsx  NEW: the 22 pictures                 newsLines.ts          NEW: what the ticker and list say
src/ui/             GameScreen, NewsCardDialog, DepartmentBoard, StaffRow, HotkeyHelpDialog, format.ts, styles.css,
                    map/WorldMap.tsx, map/projection.ts, map/labels.ts, guide/places.ts
src/i18n/           en.ts, zhHant.ts, zhHans.ts
scripts/            save-fixtures.ts, simulate-events.ts (NEW)
e2e/                events.spec.ts (NEW), saves.ts, layout.spec.ts
docs/               the spec, i18n/zh-glossary.md, AGENTS.md
```

## Lanes

| Lane | Tasks | Notes |
|---|---|---|
| Rules | 1 → 2 → 3 → 4 → 5 | One after another: they share `types.ts`, `step.ts` and the fixtures. |
| Letting go | 6 | Needs 1 (its words). Runs beside the rules lane. |
| Pictures | 7 | Needs 1 (`EventId`). Runs beside the rules lane. |
| UI | 8, then 9 ∥ 10 | 8 needs 4 and 7; 9 needs 3 and 8; 10 needs 5 and 6. |
| Wrap-up | 11 → 12 → 13 | Last. |

Conflict spots: `src/i18n/*.ts` (Task 1 writes every key, so later tasks only fix wording); `styles.css` (each task in its own commented block); `StaffRow.tsx` (Task 6 first, Task 10 after it).

---

### Task 1: Event ids, words and names

Everything the player reads, so later tasks have keys to point at.

**Files:** `src/rules/marketEvents.ts`, `src/rules/names.ts`, `src/rules/names.test.ts`, `src/i18n/en.ts`, `zhHant.ts`, `zhHans.ts`, `docs/i18n/zh-glossary.md`

**Interfaces — produces:**
- `marketEvents.ts`: `EVENT_IDS` in this order: `stuck, drought, conflict, strike, congestion, typhoon, accident, pirates, bankrupt, cyber, peak, ecom, tariff, fuel, rateWar, pandemic, duck, toy, gulls, ghost, monster, cover` (`as const`); `EventId`; `FUN_EVENTS = ['duck', 'toy', 'gulls', 'ghost', 'monster', 'cover']`; `GateId = 'suez' | 'panama' | 'redSea' | 'malacca'`; `WatersId = 'aden' | 'malacca' | 'guinea' | 'caribbean'`.
- `names.ts`: `SHIP_NAMES` (at least 24, starting `'Marigold Star'`, `'Puffin Bay'`) and `CARRIER_NAMES` (at least 6, starting `'Wumbleflax Lines'`). Made up, and searched for so that none is a real carrier or forwarder.
- **Keys, copied from the mockup's copy table** (it is the source wherever it has the text): `news.*`, `hotkey.news`, `map.evMark`, `map.shipLate`, `dept.carrierDownTag`, `task.incident`, `task.incidentTag`, `place.*`, `guide.note.news`, `ev.<id>.name`, `ev.<id>.head` (and `.head2`, `ev.tariff.start / .paused / .extended`, `ev.pandemic.boom`), `card.strike`, `.stuck`, `.drought`, `.tariff`, `.pandemic`, `.duck`, `.rateWar`. `staff.letGo*` takes the mockup's form A, with the verb written in. Counted lines get `.one` / `.other`.
- **Keys the mockup doesn't have,** drafted in the same voice, in three languages:
  - `card.<id>` for the other 15 events, plus `card.stuck.panama` (its other way isn't Africa) and `card.accident2`. Each says what happens, when, for exactly how long and what it does to ships or numbers, with the length as a parameter (the strike card's fixed "8-day" becomes `{days}`).
  - "For you" lines: `news.you.pass` ("{n} of your ships are due to pass the {place}."), `news.you.leaving` ("{n} of your ships are waiting to leave {port}."), `news.you.noPort` ("None of your ships are heading for {port}."), `news.you.effects` ("{effects} in every office."), `news.you.ship` ("The {ship} carries {customer}'s cargo: an incident task is waiting in Operations."), `news.you.shipOnly` (the same, with nothing to do but wait), `news.you.atSea` ("{n} of your ships at sea could be theirs.", with `news.you.atSeaNone` for none; changed in the final fix wave), `news.you.bookings` ("{n} bookings can't move until the systems are back.").
  - `news.started` ("{event} has started"), `news.over` ("{event} is over"), `news.fx.newRequests`, `news.fx.queue` ("ships wait {min}–{max} days at {place}"), `news.unknownEnd` ("nobody knows how long"), `map.shipWaiting` ("waiting at {place}"), `place.redSea` ("Southern Red Sea", 紅海南部 / 红海南部), `taskName.incident`, `log.letGo`, `error.cantLetGo`.

- [ ] **Step 1: Failing tests** in `names.test.ts`: `ship and carrier names are unique and never repeat an agent's or a company's name`. In the existing i18n tests' style: `every event has a name, a headline and a card text in all three languages` (loops `EVENT_IDS`), and `no tariff or conflict text names a country` (a short list of country names and demonyms in the three languages, checked against `ev.tariff.*`, `ev.conflict.*`, `card.tariff*`, `card.conflict`).
- [ ] **Step 2: Run** `npx vitest run src/i18n src/rules/names.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write** the ids, names and strings. Add a glossary row for each new trade term (strike, congestion, peak season, fuel surcharge, rate war, incident, let go) with its source.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(i18n): the words and names for market events`. Ready for review.

### Task 2: Save format 5 and the schedule

All shape changes land here, so later tasks only add behavior.

**Files:** `src/rules/marketEvents.ts`, `marketEvents.test.ts`, `types.ts`, `balance.ts`, `newGame.ts`, `newGame.test.ts`, `guidance.ts` (the part id only), `testShips.ts`, `src/app/migrations.ts`, `validateSave.ts`, `migrations.test.ts`, `App.tsx`, `scripts/save-fixtures.ts`, `saves/v5/`; test literals that build a `Shipment` or `Task` gain the new fields

**Interfaces — produces:**
```ts
// marketEvents.ts
interface ScheduledEvent { event: EventId; day: number }
interface MarketEvent {
  id: string; event: EventId; announcedDay: number;
  /** First and last day it acts. A ship event's last day is its longest hold's. */ startDay: number; endDay: number;
  /** First day of the second half: a tariff's slump, the pandemic's boom. */ turnDay: number | null;
  /** A tariff paused early (its endDay is that day) or extended on `day`. The UI never shows it ahead. */
  twist: { kind: 'paused' | 'extended'; day: number } | null;
  gate: GateId | null; waters: WatersId | null; portIds: string[]; shipmentIds: string[];
  ship: string | null; carrier: string | null; form: 1 | 2;
}
interface NewsLine { day: number; untilDay: number; msg: Msg }
interface MarketEvents { rngState: number; schedule: ScheduledEvent[]; live: MarketEvent[]; news: NewsLine[];
  /** The first downturn's card has said where to let staff go. */ tipShown: boolean }
function drawSchedule(seed: number, from?: number): { rngState: number; schedule: ScheduledEvent[] }

// types.ts
interface Hold { /** Set at the end of this day. */ since: number; fromKm: number; atKm: number;
  /** The last day held. */ until: number; place: string | null; eventId: string | null }
interface Voyage { /** The whole course as sailed; null is the usual lane. A ship that turned has the point it turned at. */
  path: (string | [number, number])[] | null; speed: number; /** The day it would have arrived. */ dueDay: number;
  hold: Hold | null; /** Queues already waited in. */ waited: string[]; /** What made it late. */ causes: EventId[] }
// Shipment gains: voyage: Voyage | null; readyDay: number | null   (ready to sail, but its port is closed)
// TaskKind gains 'incident' (Operations); Task gains: what: Msg | null   (an incident's headline, else null)
// NewsCard gains: { kind: 'event'; event: EventId; head: Msg; body: Msg; you: Msg; tip: boolean }
// GameState: version 5; events: MarketEvents | null
```
- `createGame({ …, events?: boolean })`, default `false`. `App.startNewGame` passes `true`. `GUIDE_PARTS` gains `'news'`.
- **`drawSchedule`** seeds its own stream from `seed ^ 0x3a7e1c55`. It draws each year's count, then days at least `minGap` apart (a `pirates` slot keeps `minGap + waitDays` after it, and the gap holds across year ends), then each slot's event: fun with `funShare`, else real, uniform among those allowed. Not allowed: one used within `sameEventGap`; a second pandemic, or one outside `pandemicYears`. Downturns (`tariff`, `fuel`, `rateWar`, `pandemic`) may overlap. It always draws the whole run, then drops entries before `from`.
- **`migrations[4]`:** `events` from `drawSchedule(seed, max(day + oldSaveDelay, firstDay))` with nothing live and no news; each shipment gains `voyage: null, readyDay: null`; each task `what: null`; `'news'` is added to `guidance.revealed` when guidance is on. `rngState` is untouched.
- **`validateSave`:** the shapes above; every live event's `shipmentIds` exist; a `hold` only on a ship at sea; `readyDay` only at `'origin'`; `what` non-null exactly for incident tasks; schedule days rising and after `s.day`.

- [ ] **Step 1: Failing tests.** `marketEvents.test.ts`, over seeds 1–300: `no event before day 180 or in the last 30 days`; `1 to 3 in the first half-year, then 3 to 5 a year`; `announcements are at least 20 days apart`; `the same event never returns within a year`; `at most one pandemic, in years 3 to 8`; `about one event in ten is a fun one` (share between 0.07 and 0.13 over all seeds); `every event turns up`; `the same seed draws the same schedule`. `newGame.test.ts`: `a new game has no events unless asked, and drawing them leaves rngState as it was`. `migrations.test.ts`: `v4 → v5 draws events at least 30 days ahead, leaves the random stream alone and shows the news at once`; `v1 to v3 saves still reach v5`; validation refusals for each rule above.
- [ ] **Step 2: Run** `npx vitest run src/rules src/app`. Expected: FAIL.
- [ ] **Step 3: Implement**, then `npm run save-fixtures && npx vitest --clearCache`. Fixtures keep events off, plus one `day-0300-events` with them on.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS; `saves/v1`–`v4` unchanged in `git diff --stat`.
- [ ] **Step 5: Commit** `feat(save): save format version 5 and the event schedule`. Ready for review.

### Task 3: Voyages: closures, waiting and the long way round

The largest piece. It knows closures and queues, not events, so it can be tested on its own.

**Files:** `src/rules/voyage.ts`, `voyage.test.ts`, `world.ts`, `world.test.ts`, `chain.ts`, `chain.test.ts`, `demand.ts`, `demand.test.ts`, `src/ui/map/land.ts`, `land.test.ts`

**Interfaces — produces:**
```ts
// world.ts
// SEA_NODES gains sundaNorth [105.9, -5.7], sunda [104.9, -6.4], sundaWest [101, -6.5]
const DETOUR_EDGES   // jakartaOff–sundaNorth–sunda–sundaWest, then to sriLankaSouth and to madagascarEast;
                     // in the graph only while 'malacca' is in `avoid`
function seaDistances(to: PortId, avoid: readonly GateId[]): { km: Map<string, number>; next: Map<string, string> }  // cached
// voyage.ts
const GATES: Record<GateId, [string, string]>
  // suez: suezNorth–suezSouth; panama: panamaW–panamaE; redSea: redSeaSouth–babElMandeb; malacca: malacca–malaccaSouth
const WATERS: Record<WatersId, readonly [string, string][]>   // the lanes pirates board on
/** Something shut or queuing on the day asked about. `from` and `until` are its first and last day. */
interface Closure { eventId: string; event: EventId; from: number; until: number; at: { gate: GateId } | { port: string };
  /** Days each ship queues instead of a full stop, drawn per ship. */ queue: [number, number] | null }
function kmLeft(sh: Shipment, day: number): number
function pointOnCourse(sh: Shipment, kmLeft: number): { lonLat: [number, number]; segment: [string | null, string | null] }
function departNow(s: GameState, sh: Shipment, closures: readonly Closure[]): void
function replan(s: GameState, sh: Shipment, closures: readonly Closure[]): void
function holdShip(s: GameState, sh: Shipment, days: number, why: { event: EventId; eventId: string }): void
function settleVoyages(s: GameState, closures: readonly Closure[]): void   // after arrivals, for tomorrow
function passesGate(sh: Shipment, gate: GateId, day: number): boolean
function inWaters(sh: Shipment, waters: WatersId, day: number): boolean
function lateDays(sh: Shipment): number      // arriveDay − voyage.dueDay, 0 without a voyage
function quotedTransitDays(s: GameState, from: PortId, to: PortId, closures: readonly Closure[]): number
```
**The model** (the one algorithm signatures can't settle):
- Position is counted back from the destination. Undisturbed: `kmLeft = (arriveDay − day) × speed`, speed being the lane's distance ÷ (`arriveDay − departDay`). So `arriveDay` stays the truth, and an undisturbed ship needs no record.
- `settleVoyages` runs at the end of day d and looks at day d + 1. If that day's sail would cross the entrance of a gate closed on d + 1, or the ship is due in a port closed on d + 1, it sets a `hold` with `atKm` at the entrance (`offshoreKm` out for a port, or where the ship is if nearer). While held, `kmLeft` is `fromKm` on day `since` and `atKm` after it, so the map glides the ship up to the entrance and never past it.
- A queue holds each ship once per event (`waited`), for `queue` days drawn from the events' stream.
- `until` is the last day the ship stands still. At the end of that day the hold ends: days left = `max(1, round(atKm / speed))`, `arriveDay = until + days left`, then the ship chooses its course again. It sails its first leg during day `until + 1`, just as a ship with `departDay = until` does. Example: the canal is shut through day 100 and the ship waits 5 days' sail from port; it sails on days 101 to 105 and lands on day 105. While held, `arriveDay` is that same figure, as the estimate.
- Choosing compares the current course, adding the wait at each closed gate it would reach in time, with the shortest course avoiding every closed gate from where the ship is (back to the last node or on to the next). The earlier arrival wins; a tie keeps the course. A new course takes `max(1, round(km / B.ship.kmPerDay))` days.
- A ship inside a gate's own segment carries on.
- **`chain.ts`:** `depart` in a closed port sets `readyDay` and stops there (status stays `'origin'`, no invoice). `advanceShipments` sails waiting ships the first day the port is open, lands ships with `arriveDay === s.day` and no hold, then calls `settleVoyages`. `demand.ts` prices on `quotedTransitDays`: the days a ship leaving today would take.

- [ ] **Step 1: Failing tests** in `voyage.test.ts` (closures built by hand):
  - `an undisturbed voyage keeps no record and lands on the same day as before`
  - `a ship reaching Suez while it is shut waits at the entrance and sails on the first open day` (position on the Suez approach; arrival = last closed day + days left from the entrance, as in the model's example)
  - `a closure that ends before the ship gets there costs nothing`
  - `with the southern Red Sea shut for 200 days, Taipei to Rotterdam goes round the Cape` (the course holds `capeAgulhas` and no `babElMandeb`, and takes 34 to 37 days, not 26)
  - `a ship already in the Indian Ocean turns from where it is` (its position the next day is within one day's sail)
  - `a ship past the gate, or inside it, carries on`
  - `with Malacca shut, ships take the Sunda Strait, and no ship does otherwise`
  - `a closed port holds ships offshore, and they land on the first open day`
  - `a ship with everything ready waits in a closed port, with no invoice until it sails`
  - `a ship due on the first day of an announced closure waits; one due on the day of a surprise gets through` (for a port and for a canal)
  - `a queue holds a ship once, for 3 to 6 days`
  - `two closures on one course are both respected`, and `a hold that ends into another closure waits again or turns`
  - `holding a ship 7 days makes it exactly 7 days late`
  - `quotes on a lane that must detour are priced on the longer voyage; other lanes and decided quotes are not`
  - `a v4 save's ships land on the days they were going to` (the late-game v4 fixture, migrated, against the same save without any events)

  `land.test.ts`: the detour lanes stay off the drawn land. The drawing joins Sumatra and Java today, so open the strait in `land.ts`: Sumatra's `[106, -6]` becomes `[105.5, -5.5]` and Java's `[105.5, -6]` becomes `[106, -6.2]` (checked: with the points above, no new lane touches land). `world.test.ts`: `detour lanes change no usual route` (every pair's distance as before).
- [ ] **Step 2: Run** `npx vitest run src/rules src/ui/map`. Expected: FAIL.
- [ ] **Step 3: Implement.** Until Task 4, callers pass an empty closure list.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS, every existing test unchanged.
- [ ] **Step 5: Commit** `feat(rules): ships wait at closed canals and ports, or sail the long way round`. Ready for review.

### Task 4: The life of an event

**Files:** `src/rules/eventStep.ts`, `eventStep.test.ts`, `step.ts`, `step.test.ts`, `chain.ts`, `software.ts`, `guidance.ts`, `guidance.test.ts`, `deadlines.ts`, `overhead.ts`, `prune.ts`, `src/ui/format.ts`, `format.test.ts`, `saves/v5/`

**Interfaces:**
- **Consumes:** Tasks 1–3.
- **Produces:** `stepEvents(s): void`, called in `stepDay` right after `startSoftwareDay`, before effects fold; `closuresOn(s, day): Closure[]`: only what is shut or queuing on that day, never an event still in its warning. Departures, course choices and quotes pass today; `settleVoyages` passes tomorrow, the day it looks at; `daysLeft(ev, day): number` (`endDay − day + 1`); `createIncidentTask(s, sh, what: Msg): Task`, which draws its workload from `s.events` and takes its deadline straight from `B.tasks.incident` (it runs before the day's effects fold, and no effect changes it), so it doesn't go through `createTask`.
- **Which days count:** an event acts on every day from `startDay` to `endDay`, both included. `stepEvents` takes it out of `live` on day `endDay + 1`, so its last day still folds its effects. This isn't the rule for purchases, which act from the day after they're bought.
- **`stepEvents` each day:** end what finished yesterday; announce what's due; start, turn and twist live events; write a log line and a news line for each; drop old news. Nothing with `events` null or the run ended.
- **Announcing** draws the event's dates and target from the events' stream, then pushes one card, holds `'news'` (as a launch card does) and logs the headline. Targets:
  - strike, congestion, gulls: one of the company's ports (offices and agents). Typhoon: one of TPE, SHA, SZX, PUS, TYO, the company's if any, and half the time a neighbour (TPE–SHA, TPE–SZX, SHA–PUS, PUS–TYO).
  - stuck: Suez or Panama, preferring one the company's lanes pass. drought: Panama. conflict: `redSea`. monster: `malacca`.
  - accident, duck, ghost: a sold ship at sea and not held. pirates: a sold ship in `WATERS` that day, Caribbean ships counting only with `caribbeanShare`, trying again for `waitDays`. No ship: the event is dropped without a word.
  - bankrupt draws its ships when it starts, not when announced. With none at sea it only makes news.
- **`tip`** is true on the first card of a tariff, fuel surcharge, rate war or pandemic.
- **During the pandemic's boom** every port queues (one closure per company port).
- **Incident tasks** (accident, pirates, duck, each bankrupt ship) go to the office that sold the shipment, kind `'incident'`, `what` = the headline. Finishing one changes nothing else; missing it costs the Operations late fee; the shipment can finish without it; lost paperwork never picks it.
- **Launch news:** `announceLaunches` also adds a news line when events are on.
- **`GUIDE_NOTES`** gains the `news` row: day 150, target `'news'`, `guide.note.news`.
- **`renderMsg`** learns the params `port`, `place` (a gate or waters id) and `event`.

- [ ] **Step 1: Failing tests** (`eventStep.test.ts`; helper `withEvent(id, day)` puts one event in the schedule of a game with ships at sea):
  - `each of the 22 events runs from announcement to end` (loops `EVENT_IDS`: exactly one card, dates within `B.events`, a start and an end in the log where it lasts, gone from `live` after its last day)
  - `a warned event pauses at the warning, a surprise when it starts, and neither pauses again later`
  - `the card counts your ships` (three heading for a struck port: `news.you.heading` with n = 3; none: the "none" line, and it still pauses)
  - `a ship event takes only sold ships and is dropped with none at sea`
  - `pirates wait for a ship to enter their waters, then give up after 10 days`
  - `a bankruptcy strands 1 to 6 ships, each with a task` (over 50 seeds with 40 ships at sea)
  - `one tariff in three ends early and one in five runs longer, and the state before that day gives the UI no other sign` (over 600 seeds, ±5 points)
  - `a missed incident task costs the Operations fee and holds up nothing`
  - `events never touch the main random stream` (`rngState` the same across `stepEvents` for every event, incident tasks included)
  - `nothing is announced after the run ends; a run that ends mid-event still validates as a save`
  - `two port closures at once, and a card for an event already over, both read right`

  `guidance.test.ts`: the reveal table test gains `news: 150`. `step.test.ts`: `with events off a run plays exactly as before`.
- [ ] **Step 2: Run** `npx vitest run src/rules`. Expected: FAIL.
- [ ] **Step 3: Implement.** Regenerate `saves/v5/` with three more scenarios: ships held at a closed port, a ship mid-detour, an open incident task.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rules): market events are announced, start and end`. Ready for review.

### Task 5: Demand, prices and the cyberattack as effects

**Files:** `src/rules/eventEffects.ts`, `eventEffects.test.ts`, `effects.ts`, `effects.test.ts`, `work.ts`, `work.test.ts`, `deadlines.ts`, `deadlines.test.ts`

**Interfaces — produces:**
- `eventEffects(s, day): { effect: Effect; event: EventId; untilDay: number | null }[]`, folded by `foldEffects` with the new source `{ kind: 'event'; event: EventId }`, company-wide, for each live event with `startDay <= day <= endDay`. For a tariff `untilDay` is null: the UI must not give its end away. `nextDayEffects` shows tomorrow's, so a start shows the evening before, as purchases do.
- "Requests" is `newRequests`, `repeatRequests` and `handlingRate` together; `cover` moves `newRequests` only. Margin events use `margin`, which `priceWonQuote` already reads when the quote is decided.
- A new lever `'progress'`, read by `progressOf(fx, task): number` (1 with no effect). A cyberattack is `progress × 0` for `kinds: ['booking']`: every booking task at the player's offices, for shipments they sold and ones they handle for an agent alike. What carries on is an agent's work at its own end (`agentReadyDay`), which is never a task. `progressTasks` skips a task at 0 without spending the person's day on it.
- While it lasts, each day moves every open booking's deadline on by one, before missed deadlines are checked.

- [ ] **Step 1: Failing tests:** `peak season raises new, repeat and agents' requests by 30% and margin by 15%`; `the magazine cover raises only new customers' requests`; `an event acts on its first and its last day, and not on the day before or after`; `a tariff raises requests until it takes effect, then cuts them`; `two slumps at once multiply` (a tariff's slump and a rate war: requests × 0.6, margin × 0.8); `the pandemic halves requests, then gives 1.5× requests and 2.5× margin`; `a quote decided during a rate war earns 20% less, one decided the day after it ends doesn't` (and shipments already sold, handling fees and local charges keep their amounts); `during a cyberattack bookings don't move, keep their slots, and their people work on other tasks`; `a booking due in 3 days is still due in 3 days when a 6-day attack ends`; `a booking handled for an agent stalls too, while a shipment starting at an agent still sails on its day`.
- [ ] **Step 2: Run** `npx vitest run src/rules`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(rules): demand, price and cyberattack events act through the effects list`. Ready for review.

### Task 6: Letting an employee go

**Files:** `src/rules/letGo.ts`, `letGo.test.ts`, `src/ui/StaffRow.tsx`, `StaffRow.test.tsx`, `src/ui/DepartmentBoard.tsx`, `src/ui/GameScreen.tsx`, `src/ui/styles.css`

**Interfaces — produces:**
- `letGoCost(fx: EffectTable, e: Employee): number` (= `salaryOf(fx, e)`); `canLetGo(s, employeeId): Result` (`'error.cantLetGo'` for the owner, an unknown id, or while a hiring session is open); `letGo(s, fx, employeeId): Result`: takes the cost from cash and adds it to `yearTotals.salaries`, returns their tasks to the queue with progress kept (`unassignAll`), removes them, logs `log.letGo`.
- `StaffRow` gains `onLetGo: (employeeId: string) => void`. The stats card and each row of the department's full list get the **Let go · $X** button, then the mockup's confirm step in place: the cost, the tasks going back (left out at 0), the monthly saving, Cancel and Let go. Esc or Cancel goes back to the card with focus on the button. Afterwards focus goes to the department's Hire button. The owner has no button.

- [ ] **Step 1: Failing tests.** `letGo.test.ts`: `it costs one month's salary, counted as salaries in the year's figures`; `their tasks go back to the queue with the progress made`; `the owner can't be let go`; `it works with no cash, taking it below zero`; `the next month end bills only who is left`; `the only person in a department can go, and their stalled booking and incident task wait in the queue`. `StaffRow.test.tsx`: `Let go asks first, with the cost, the tasks and the saving`; `Cancel and Esc change nothing and give focus back`; `the owner's card has no Let go`; `it works from the full list too`.
- [ ] **Step 2: Run** `npx vitest run src/rules/letGo.test.ts src/ui`. Expected: FAIL.
- [ ] **Step 3: Implement**, following the mockup's letting-go sections.
- [ ] **Step 4: Run** `npm test && npm run typecheck`, then check in `npm run dev` at 1280 px and 375 px, both themes, all three languages.
- [ ] **Step 5: Commit** `feat: let an employee go for one month's salary`. Ready for review.

### Task 7: The 22 event pictures

**Files:** `src/ui/news/EventPicture.tsx`, `EventPicture.test.tsx`, `src/ui/styles.css`

**Interfaces — produces:** `EventPicture({ event }: { event: EventId })`: an SVG, `viewBox="0 0 420 140"`, `aria-hidden`, colors from tokens only, no text in it. A `Record<EventId, …>`, so a missing picture doesn't compile.

The mockup's `PICS` has seven (strike, stuck, drought, tariff, pandemic, duck, rateWar): move them over as drawn. Draw the other 15 in the same style, reusing the mockup's parts (boat, boxes, crane, waves): conflict, congestion, typhoon, accident, pirates, bankrupt, cyber, peak, ecom, fuel, toy, gulls, ghost, monster, cover. The conflict picture shows ships turning away: no weapons, flags or map.

- [ ] **Step 1: Failing test:** `every event has a picture, without text or a fixed color` (renders all 22; no `<text>`; no `#` or `rgb(` in the markup).
- [ ] **Step 2: Run** it. Expected: FAIL.
- [ ] **Step 3: Draw** them, and check all 22 side by side in both themes.
- [ ] **Step 4: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ui): a picture for each market event`. Ready for review.
- [ ] **Step 6: Owner look (controller).** Show the owner all 22 on one page. The build goes on meanwhile; changes become a fix task.

### Task 8: The ticker, the news list, the card and the day-150 note

**Files:** `src/ui/news/NewsTicker.tsx`, `NewsList.tsx`, `EventCardDialog.tsx`, `newsLines.ts`, a test beside each, `GameScreen.tsx`, `GameScreen.test.tsx`, `NewsCardDialog.tsx` (type only), `HotkeyHelpDialog.tsx`, `map/WorldMap.tsx` (a slot on the map card), `map/labels.ts`, `guide/places.ts`, `styles.css`

**Interfaces:**
- **Consumes:** `events`, the `event` card, `daysLeft` (Task 4); `EventPicture` (Task 7); `isRevealed`, `isFresh`, `markSeen`.
- **Produces:** `newsLines.ts`: `tickerLines(i18n, s): { id: string; text: string; when: string | null }[]` (newest first) and `newsGroups(i18n, s): { coming: NewsRow[]; now: NewsRow[] }`. A ship event's row reads "Late by {n} days"; a tariff's says `news.unknownEnd` once its slump runs.
- **The ticker** is one `<button>` along the map card's top edge, as in the mockup: it scrolls, stops on hover and on keyboard focus where it is, and goes on from there. Two copies of the line, the second `aria-hidden`. Its speed is set from the text's width, so a long list scrolls no faster. With reduced motion, one still line and "+N". Its name is "News: {newest headline} · {timing}", not a live region. With nothing to say it reads `news.quiet` at the same height.
- **The list:** a popover under the ticker on the laptop, a bottom sheet on the phone, built like a department's upgrades list: it doesn't hold the clock, cards and the year report wait for it, and Esc or a click outside closes it. Key **N** opens and closes it; the shortcut list gains the row once the ticker shows.
- **The card:** `EventCardDialog` draws an `event` card: headline, picture, body, For you, and `news.letGoTip` when `tip`, with one button, Got it. Queue, pause, focus and the `card.running` line follow `NewsCardDialog`.
- **Hidden until day 150** in a guided game, N included. The note points at the ticker, and the dot goes when the list first opens. The map's labels keep clear of the strip.

- [ ] **Step 1: Failing tests.** `newsLines.test.ts`: `announcements, running events, endings and launches each have their line, newest first`; `a tariff never shows how long its slump will last, or that it will be paused or extended`. `NewsTicker.test.tsx`: `its name is the newest headline and its timing`; `with reduced motion it shows one line and +N`; `a quiet ticker keeps its place`. `GameScreen.test.tsx`: `an event card pauses the game, shows its picture and For you, and Got it plays on`; `with Pause for big moments off the game runs under the card, and Esc puts away one card at a time`; `N opens and closes the news list without stopping the clock`; `in a guided game the ticker appears on day 150 with its note, and N does nothing before`; `in a game without the tutorial the ticker is there from day 0`; `the first downturn's card says where to let staff go, the second doesn't`.
- [ ] **Step 2: Run** `npx vitest run src/ui`. Expected: FAIL.
- [ ] **Step 3: Implement**, following the mockup.
- [ ] **Step 4: Run** `npm test && npm run typecheck`, then in `npm run dev` check hover, focus and reduced motion at 1280 px and 375 px, both themes, all three languages.
- [ ] **Step 5: Commit** `feat(ui): the news ticker, news list and event cards`. Ready for review.

### Task 9: Events on the map

**Files:** `src/ui/map/WorldMap.tsx`, `WorldMap.test.tsx`, `projection.ts`, `projection.test.ts`, `labels.ts`, `styles.css`

**Interfaces:**
- **Consumes:** `kmLeft`, `pointOnCourse`, `lateDays`, `GATES` (Task 3); `daysLeft` (Task 4).
- **Ships** are drawn at `kmLeft` between today's figure and tomorrow's, by distance along their own course. A ship in a hold is still, with the mockup's waiting look.
- **Late ships:** the tooltip reads `map.shipLate` with the latest cause, and `map.shipWaiting` while it waits.
- **Markers:** each running canal, strait or port event gets the mockup's marker with its name and days left. Several at one place stack; they count as obstacles for the labels, and clicks go through them to the port.

- [ ] **Step 1: Failing tests:** `a ship moves by its distance along the course, and an undisturbed one starts and ends where it did`; `a waiting ship stays at the entrance and says why`; `a rerouted ship is drawn on its new path with no jump the day it turns`; `a closed canal and a struck port carry a marker with the days left`; `a click on a marker reaches the port under it`.
- [ ] **Step 2: Run** `npx vitest run src/ui/map`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck`, then watch one Suez closure, one Red Sea conflict and one port strike in `npm run dev` at both widths.
- [ ] **Step 5: Commit** `feat(ui): the map shows closures, waiting ships and detours`. Ready for review.

### Task 10: Events in the departments

**Files:** `src/ui/DepartmentBoard.tsx`, `DepartmentBoard.test.tsx`, `src/ui/StaffRow.tsx`, `src/ui/format.ts`, `src/ui/styles.css`

- An incident task's title is `task.incident` (its `what`, then the customer) with the `task.incidentTag` tag.
- During a cyberattack every office's Operations header carries `dept.carrierDownTag`, next to the cut-over tag, and stalled bookings look held.
- `sourceName` names an event by `ev.<id>.name`, so every cause list that shows an effect names the event.

- [ ] **Step 1: Failing tests:** `an incident task shows its tag, the headline and the customer`; `Operations carries the carrier tag with the days left, and other departments don't`; `an effect from an event is named for it wherever causes are listed`.
- [ ] **Step 2: Run** `npx vitest run src/ui`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck`, and look at both in `npm run dev` at both widths.
- [ ] **Step 5: Commit** `feat(ui): incident tasks and the carrier tag in Operations`. Ready for review.

---

### Task 11: End-to-end and layout checks

**Files:** `e2e/events.spec.ts` (NEW), `e2e/saves.ts`, `e2e/layout.spec.ts`

`e2e/saves.ts` gains `eventGame(event, opts)`: a careful player's company with ships at sea and one chosen event due the next day.

- [ ] **Step 1: Write `e2e/events.spec.ts`:** `a strike is announced, pauses the game, closes the port on the map and ends`; `the ticker stops under the mouse and goes on after it, and a click opens the list`; `a stuck ship makes a queue at the canal`; `an accident's task can be worked off in Operations`; `letting someone go from their card`; `a version-4 save opens with the ticker and no card`; `on the phone the news list opens as a sheet`.
- [ ] **Step 2: Extend `e2e/layout.spec.ts`:** no page scroll at 375 px with the ticker, the list and the tallest event card open, in three languages; the ticker never covers a pin label; the card's button is on screen at 1280 × 720 and 375 × 667.
- [ ] **Step 3: Run** `npm test && npm run typecheck && npm run build && npm run e2e`. Expected: all pass.
- [ ] **Step 4: Commit** `test: market events end-to-end and layout checks`. Ready for review.

### Task 12: Can a run survive its events?

§12's anti-goal, checked before the owner plays.

**Files:** `scripts/simulate-events.ts`, `scripts/save-fixtures.ts` (the careful player lets staff go), `src/app/longRun.test.tsx`, `src/rules/balance.ts`

- The careful player gains one move: at a month end in a downturn, with cash under four months of costs, let go the priciest employee of the department with the shortest queue, keeping one per department.
- The script plays 200 seeds of a full run, with events off and on, and again for a player who never lets anyone go. It prints bankruptcies, final company value (median and lowest tenth), the worst single year, and for each bankruptcy the events live that day.
- **Bar:** the careful player goes bankrupt no more often with events on than off, plus 1 point, and every such bankruptcy is looked at by hand. If it fails, first soften the slumps in `B.events`; if that isn't enough, let only one downturn run at a time on Normal and note piling up on #35 as a Hardcore rule. List each change for the owner.

- [ ] **Step 1: Write** the script and a `longRun.test.tsx` case `a careful player survives ten years of events` (10 seeds). Add events to one stress run, which keeps its budget and its 20 ms a day.
- [ ] **Step 2: Run** the script, then `npm test`. Record the table in the PR.
- [ ] **Step 3: Commit** `test: simulated runs through market events`. Ready for review.

### Task 13: Docs and the owner's play-test

**Files:** the spec, `docs/i18n/zh-glossary.md`

- [ ] **Step 1: Update the spec.** Mark §12 and letting go as built, record the builder choices above and any number Task 12 changed, and add the Milestone 6 entry to §19 like M3.5's.
- [ ] **Step 2: Review the whole branch** with Codex, then fix what it finds.
- [ ] **Step 3: Owner play-test (controller).** Share a build that starts near the first events, plus a fresh game, on laptop and phone. Ask about the two things the owner left open: is pausing for every event too much, and does letting go answer a slump? Feedback becomes fix tasks, or notes on #14, before the PR is marked ready.
- [ ] **Step 4: Commit** `docs: record Milestone 6 as built`. Ready for review.

---

## Self-review notes

- **Spec coverage (§12):** schedule, pacing and older saves → Task 2; the 22 events → Tasks 1, 4, 5; closures, detours, waiting, pricing on the longer voyage → Task 3; incident tasks → Tasks 4 and 10; the ticker, the list, the card, "For you" → Task 8; pictures → Task 7; the map → Task 9; guidance on day 150 → Tasks 4 and 8; letting go and its tip → Tasks 4, 6, 8; "couldn't answer" → Task 12.
- **One place the mockup and the rules differ:** its stuck-ship card says "{n} of your ships are in the queue", but no queue exists on the day the canal closes, so the card counts the ships due to pass it (`news.you.pass`).
- **Type names** used across tasks: `EventId`, `GateId` (1) → `MarketEvent`, `Voyage`, the `event` card (2) → `Closure` (3) → `closuresOn`, `daysLeft` (4) → the UI tasks.
