# FF Tycoon — Game Design

- **Revised:** 2026-12-22
- **Status:** Milestone 1 shipped 2026-11-05 and Milestone 2 on 2026-11-27; the game is live at <https://carpusherw.github.io/ff-tycoon/>. Milestone 3 (software and GoFreight, §11) shipped on 2026-12-10. Milestone 3.5 (first-time guidance, §16) was designed and built on 2026-12-10. Milestone 6 (market events, §12) was designed on 2026-12-15 and built on 2026-12-16; the owner play-tested it on 2026-12-17 and it is live. A first round of balancing, Milestone 6.2 (§14, Balance), was designed on 2026-12-18 and built on 2026-12-19, and its margin was lowered on 2026-12-20 after the owner's review; the owner play-tested it, and it has been live since 2026-12-21. Milestone 5 (staff depth, §8) was designed on 2026-12-21, without the loans it first carried, and built on 2026-12-22; the owner hasn't play-tested it yet. Later milestones are planned (§19).
- **Tracking:** [#1](https://github.com/carpusherw/ff-tycoon/issues/1) (design), [#3](https://github.com/carpusherw/ff-tycoon/issues/3) (Milestone 1 build), [#9](https://github.com/carpusherw/ff-tycoon/issues/9) (Milestone 2 build), [#11](https://github.com/carpusherw/ff-tycoon/issues/11) (Milestone 3 build), [#24](https://github.com/carpusherw/ff-tycoon/issues/24) (Milestone 3.5 build), [#13](https://github.com/carpusherw/ff-tycoon/issues/13) (Milestone 6 build), [#42](https://github.com/carpusherw/ff-tycoon/issues/42) (Balance round 1), [#12](https://github.com/carpusherw/ff-tycoon/issues/12) (Milestone 5)
- **Visual style:** [`2026-11-04-visual-style.md`](2026-11-04-visual-style.md), the owner's pick: "Cozy tycoon" in GoFreight green.
- **Reference mockup:** [`docs/mockups/2026-11-03-game-screen-v1.html`](../../mockups/2026-11-03-game-screen-v1.html). It's a throwaway that shows the map, departments and upgrade panel. Open it in a browser. Its numbers and art are placeholders, and it's out of date in several ways:
  - it calls tasks "jobs" and workload "M/D";
  - each employee works one task at a time;
  - its ships sail as soon as a quote is won;
  - its GoFreight products are available from day one.

  This document is the source of truth.

Each decision below is labeled by who made it:

- **(owner)**: decided by the project owner, including the changes the owner asked for while play-testing Milestone 1. Don't change it without asking.
- **(design call)**: chosen during design and not yet confirmed by the owner. The owner should check these while reviewing.
- **(builder)**: left to whoever builds it. Where Milestone 1 already made the choice, the text says what was built.

Each section says what **Milestone 1 (M1)**, **Milestone 2 (M2)**, **Milestone 3 (M3)**, **Milestone 3.5 (M3.5)**, **Milestone 5 (M5)**, **Milestone 6 (M6)** and **Milestone 6.2 (M6.2)** built. Anything marked *Planned (…)* isn't in the game yet; the marker names the GitHub milestone and its scope issue, and §19 links the roadmap. Exact tuning numbers live in `src/rules/balance.ts` (per-country numbers in `src/rules/world.ts`); the ones quoted here are the values as built.

---

## 1. Intent

FF Tycoon is a short, web-based **management** game in which the player runs a freight forwarding company. The player never handles individual shipments. They make the boss's decisions: whom to hire, which department to open, what software to buy, and where to expand. **(owner)**

**Who plays it:** people who work at freight forwarders that could become GoFreight customers, such as managers, operators and salespeople. They should recognize their own daily work in it. **(owner)**

**Why it exists:** it's a fun side project that doubles as marketing. The best outcome is inbound leads: a player finishes a run and books a GoFreight demo. **(owner)**

**What hooks the player:** watching profit grow as their decisions pay off. Sales win more quotes, each operator handles more shipments, and new offices open in new cities and countries. **(owner)**

**The GoFreight moment:** during the run the player decides whether to buy a freight management system, which vendor to pick (GoFreight or a clunky rival), and whether to adopt GoFreight AI. The player should *feel* the difference in their numbers, not read about it. **(owner)** *M3:* built. Two rival FMS products and a rival RMS are on offer from the start, GoFreight FMS, RMS and AI arrive mid-run, and staff chips, stats cards, tags and money lines show what each product changes (§11).

## 2. Goals, non-goals, anti-goals

**Goals**
- It's fun as a game first. A player who doesn't care about software should still enjoy the run.
- A complete run has a clear ending, a final score, and a "Book a demo" call to action.
- Each GoFreight product proves its value through a game mechanic the player can see in their numbers.
- It works on a laptop and still works on a phone.

**Non-goals (for now)**
- A backend, accounts, leaderboards or analytics. **(owner)**
- Passing the player's score to the demo page. It's a plain link for now. **(owner)**
- Hosting on gofreight.com. It starts on GitHub Pages. **(owner)**
- Endless mode. It may come later as an unlock after the first run. **(design call)**
- A shared "challenge of the week" event sequence. It may come later if a fair leaderboard is wanted. **(design call)**

**Anti-goals (failure even if it technically works)**
- **It plays like an ad.** If the pitch shows up before the fun, the target audience closes the tab. **(owner)**
- **It names or mocks real competitors.** Every rival vendor is fictional, such as "Kludgeport 2003". The repo is public, and mocking a real company invites legal trouble. **(owner)** The same goes for customers and candidates: all names are made up.
- **It takes a political side.** War, pandemic and tariff events are described generically ("conflict near a strait") and never name countries or sides. **(design call)**
- **It becomes micromanagement.** The player never assigns individual tasks, and adding offices adds things to watch, not clicks.
- **It feels unfair.** GoFreight products help in ways that make sense in the real world. They aren't magic buttons, and a player who skips them can still finish a run.

## 3. Constraints

- **Front end only, no server.** Progress is saved in the browser's `localStorage` (§16). **(owner)**
- **Hosted on GitHub Pages** from this public repo, at <https://carpusherw.github.io/ff-tycoon/>, deployed by GitHub Actions. **(owner)**
  - **Link previews** (2026-12-22, #58). The page carries a description and Open Graph and Twitter card tags, so a shared link shows a card with the title, the README's line and a 1200×630 picture: a title card over a screenshot of the map (`public/link-preview.png`). These tags need full addresses, so the site's address is written once, as `SITE_URL` in `vite.config.ts`, and the build fills it in. The build's base path and the end-to-end checks follow the same line, so a move to another address changes only it in the code. Leaving GitHub Pages also needs a new deploy step, and the README's and this doc's links name the address. Sites keep a preview for a while, so an old card can linger after a change. **(design call)**
- **React + TypeScript, no game engine.** The game is mostly screens of numbers and choices, which is UI work. **(owner)**
- **The game rules live in plain TypeScript, separate from React.** The simulation (tasks, staff, events, money) has no UI dependency, so it can be tested and tuned on its own. It uses a seeded random number generator, so a run can be replayed exactly in tests. **(owner)**
- **Laptop first, works on phone.** Design each screen at laptop size, then make sure it works at phone width (no sideways scrolling at 375 px). **(owner)**
- **"Book a demo" links to GoFreight's existing demo page**, <https://gofreight.com/get-demo>, and opens in a new tab. **(owner)**
  - **The link is tracked** (2026-12-22, #60): it carries marketing's campaign tags (`utm_campaign`, `utm_source=ff-tycoon`, `utm_medium=game`, `utm_content=end-screen`), so visits from the game can be told apart. It is written once, as `DEMO_URL` in `src/ui/EndScreen.tsx`. **(owner, from marketing)**
- **Lively world map with ships moving** between the ports of shipments the player handles. **(owner)**
- **Three languages at launch: English (default), Traditional Chinese and Simplified Chinese.** **(owner)** All player-facing text goes through translation: UI labels, log lines, tooltips, the end screen, and since M6 the events and the news ticker (later also the run story). The default comes from the browser language, falling back to English, and the player can switch in settings. **(design call)** Proper names (fictional customers, candidates) stay the same in every language. **(builder)**
  - **Chinese wording uses the terms Taiwan and mainland forwarders use**, e.g. OP / 操作 for Operations and 帳單 / 账单 for invoices. The owner asked for researched industry terms; they're recorded in [`docs/i18n/zh-glossary.md`](../../i18n/zh-glossary.md). **(owner)**
  - **Money shows as a plain "$" in every language**, not "US$". **(owner)**
- **Light and dark mode.** The game follows the browser's light/dark setting and falls back to light when the browser doesn't say. **(owner)** Settings also have a light/dark/follow-the-browser switch. **(design call)** Both themes keep the map, ships and task queues easy to read.
- **It's a side project for now.** No marketing or brand approval process is assumed. **(owner)** GoFreight appears by name, and its products' effects live with the rest of the balance numbers.
  - **GoFreight's logo** (2026-12-22, #61). It shows in four places: in the end screen's "Book a demo" box, above its line, after a finished run and a bankruptcy; as a quiet "A game by GoFreight" line at the foot of the start screen, the logo standing for the name (not a link); as the mark alone beside GoFreight's three products on the software screen and in the ribbon of its launch and "While you were away" cards, rivals getting none; and small in a corner of the link-preview picture. The full logo uses the colour file on light backgrounds (the light theme) and the all-white file on dark ones (the dark theme); the mark keeps its colours and sits on a small light chip on the dark theme and on the green ribbon, so its navy centre shows. The files come from GoFreight's website, unchanged, in `src/ui/brand/`; marketing may replace them there and every spot follows. It adds no mechanic, so it needs no first-time guidance (§16). **(owner: the places; design call: which file where, the chip)**
- **No launch deadline.** The build delivers playable steps rather than everything at once (§19). **(design call)**

## 4. The run at a glance

1. **Setup.** The player picks a difficulty mode (§13) and a city for their first office from a short list of major freight cities. **(owner)** The company starts with a bootstrap fund, the **owner as its only employee**, and a few **starter agents** in other countries, so shipping is possible from day one (§10). **How many starter agents depends on the difficulty.** **(owner)**
   - *M1:* five cities (Taipei, Shanghai, Singapore, Los Angeles, Rotterdam), $60,000 starting cash, Normal mode only with 2 starter agents. The mode picker is *Planned (M6.5 Difficulty modes, #35)*. *M6.2:* $50,000 starting cash (§14, Balance).
2. **Play.** In-game time runs day by day. The player can pause or speed up (except in Hardcore, §13). Tasks flow through the departments, staff work them automatically, and the player makes management decisions: hire, open departments, buy software, sign agents, open offices, take loans, and react to market events.
   - *M1:* the decisions are hiring and choosing which department the owner works in. *M2* adds signing agents, opening offices and choosing which office the owner works in (§10). The rest arrive with later milestones (§19).
3. **End.** The run ends after **10 in-game years**, or earlier through bankruptcy. The end screen shows the company value breakdown and a "Book a demo" button (§15).

**Pace: one real second per in-game day at 1×.** **(owner)** The player picks **pause, 1×, 3× or 5×**, so a full 10-year run (3,600 days; 30-day months, 360-day years) takes about **60 minutes at 1×, 20 minutes at 3× and 12 minutes at 5×**. **(owner)** This replaces the original "15–20 minutes at 1×" target: after play-testing, the owner wanted a calmer 1× and faster speeds for players who know what they're doing. Auto-pause on important moments (§16) lets the player react at any speed.

## 5. Core loop: tasks and queues **(owner)**

This is the heart of the game and was the owner's idea.

### Words used in this document **(owner)**
- **Task:** one piece of work for a department, such as "Quote · Acme Toys" or "Booking · SHA→LAX".
- **Workload:** how much work a task needs, as a plain number, for example 3. The screen shows progress as "1.5 / 3".
- **Speed:** how much workload an employee gets through per day.
- **Capacity:** how many tasks an employee can keep open at the same time.
- **Minimum duration:** the fewest days a task can take, however fast the employee is (see below).

### How work gets done
- Each **department has a queue of tasks**.
- A **task** has a **deadline**, a **workload**, and a **minimum duration**. The minimum duration is the time it can't be done faster than, because someone else has to reply: the carrier confirming a booking, the customer sending documents, a sailing cut-off. **(owner)**
- An **employee** keeps up to **capacity** tasks open at once and spreads their **speed** across them each day. A task can only absorb so much per day: **workload ÷ minimum duration**. Speed it can't absorb goes to the employee's other open tasks. **(owner)**
- **Example:** a booking with workload 1 and a minimum duration of 4 days absorbs at most 0.25 per day. An operator with speed 2 and capacity 2 spends most of the day waiting. With capacity 8, the same operator's whole day is used. This is why real operators juggle many shipments, and why software that raises capacity (§11) is valuable.
- When every employee's capacity is full, the remaining tasks wait in the queue.
- When a task is finished it **creates the next task(s) in the chain** below. The final tasks bring in the money.
- Software, upgrades and the spreadsheet overhead of a company without an FMS change workload, speed and capacity through effects (§11). *M3:* built. Task cards show progress against the changed workload ("0.0 / 2.3"), and staff chips show the changed capacity, so a chip can read "3/2" when an effect cuts capacity below what someone already holds. Nobody drops a task because of it; they just open no new ones until they're below it.

**Queue order:** earliest deadline first decides which waiting task gets opened next (ties go to the oldest task). Each employee also works their own open tasks in that order. **(design call, built)** The player doesn't reorder tasks, because that would be micromanagement.

**The tasks built so far** **(builder)** (M1, plus local charges in M2). *M6.2* halved every workload, so the table shows half of M1's; minimum durations and deadlines are M1's (§14, Balance):

| Task | Department | Workload | Minimum duration | Deadline |
|---|---|---|---|---|
| Quote | Sales | 0.5–1 | 1 day | 5 days |
| Booking (origin) | Operations | 0.75–1.25 | 4 days | 10 days |
| Arrival (destination) | Operations | 0.5–1 | 3 days | 8 days |
| Invoice | Accounting | 0.25–0.5 | 1 day | 5 days |
| Local charges | Accounting | 0.25–0.5 | 1 day | 5 days |

**Due labels** **(owner)**: each task card says **"due in N d"** while more than 3 days are left, a red **"due soon"** from 3 days down to the deadline day, and a red **"overdue"** once the deadline has passed. Each department's header shows a red **"N late"** badge while it has overdue tasks, and hides it at zero.

### The two ends of a shipment **(owner)**

Every shipment has an **origin** and a **destination**, the industry's terms. Each end is handled by either **one of the player's offices**, whose tasks appear on screen, or a **partner agent** (an *origin agent* or a *destination agent*), who works off-screen and takes a cut.

The **selling office** is the player's office whose Sales won the customer. It can sit at either end:
- **Export:** the customer ships out of the selling office's country. The selling office is the origin.
- **Import:** the customer is buying from overseas into the selling office's country. The selling office is the destination, and an origin agent (or another of the player's offices) books and loads the cargo overseas.

*M1:* the home office sells both exports (about 60% of requests) and imports; the far end is always a starter agent. *M2:* every office sells for itself, the same way. Each request goes to or from one of that office's **lanes** (the other covered regions, picked evenly). The far end is the player's own office in that region if it has at least one employee, otherwise the region's agent. **(builder)** An office with nobody in it yet doesn't work other offices' far ends.

### The task chain **(owner)**

```
SELLING OFFICE      Pricing ──► Sales ──► (won)
                                            │
ORIGIN END          your office:  Ops: booking ──► Customs: export (if opened) ──► Accounting: origin charges*
                    origin agent: handled off-screen
                                            │
                                       ship sails          while at sea: Customer Service inquiries
                                            │              go to the selling office
                                       ship arrives
                                            │
DESTINATION END     your office:  Ops: arrival ──► Customs: import (if opened) ──► Accounting: destination charges*
                    destination agent: handled off-screen

SELLING OFFICE      Accounting: invoice the customer ──► cash

* Only when that end is one of the player's offices other than the selling office.
  At the selling office's own end, its local charges go on the customer invoice.
```

*M1 builds the chain without Pricing, Customs, Customer Service or local charges:* Sales → Ops booking (or the origin agent) → the ship sails → it arrives → Ops arrival (or the destination agent) → Accounting invoice. *M2 adds local charges:* when the far end is one of the player's offices, its Ops booking or arrival creates a **Local charges** task in that office's Accounting.

- A **won** quote creates the origin tasks. A **lost** quote creates nothing (§7).
- **The ship sails on the map when the origin work is done.** That means the booking, plus export customs if the origin office has a Customs department. If the origin is an agent, the agent's work takes a few days off-screen (5 days in M1). **(owner)**
- **Destination work waits for the ship to arrive.** Route disruptions (§12) delay arrival and everything after it, including the money. **The voyage is part of the rules, not decoration.** **(owner)** Ships cover 750 km a day, about real slow-steaming speed: Shanghai → Los Angeles takes about 15 days and Shenzhen → Rotterdam about 25. **(builder)**
- **Billing** **(owner)**:
  - The selling office invoices its customer: an export customer when the ship departs, an import customer when it arrives. **(design call on timing, built)**
  - Any other office of the player's on the shipment bills its own local charges (origin or destination charges). This is one reason an office is worth more than an agent. *M2:* $250–$450 per shipment ($125–$225 since M6.2), paid when that office's Local charges task is done. A shipment with local charges isn't finished until they're paid. The task card shows a "Local charges +$amount" tag.
- **Agent ends** are off-screen. The agent takes its profit share: 25% of the shipment's margin. An own office at the far end takes no share.
- Customer Service tasks aren't part of the chain. They come up while the shipment is at sea, at the selling office, because the customer belongs to it (§9). *Planned (M4 Specialist departments & satisfaction, #10).*
- Customs is a revenue unlock (§6). Without a Customs department at an end, that end's customs step is skipped and earns nothing. *Planned (M4 Specialist departments & satisfaction, #10).*

### Missed deadlines **(owner)**

| Department | When a task misses its deadline | M1 |
|---|---|---|
| Pricing | The task goes on to Sales anyway, with the rough-rate factor (§7). Nothing is lost except win chance. | *Planned (M4 Specialist departments & satisfaction, #10)* |
| Sales | The quote is lost, and the customer went to a competitor. | Built |
| Operations | A penalty fee (missed carrier cut-off), and the customer's satisfaction drops. | $600 fee, charged once ($300 since M6.2); the task stays until done. Satisfaction *planned (M4 Specialist departments & satisfaction, #10)*. |
| Customs | A penalty fee, and satisfaction drops. | *Planned (M4 Specialist departments & satisfaction, #10)* |
| Customer Service | Satisfaction drops. | *Planned (M4 Specialist departments & satisfaction, #10)* |
| Accounting | The customer pays late, and you lose a small amount. | $150 late fee, charged once ($75 since M6.2). A late Local charges task costs the same (M2). |

## 6. Departments

### The specialist rule **(owner)**

There are two kinds of department:

- **Core departments**, available from the start: **Sales, Operations, Accounting.**
- **Specialist departments**, opened later as upgrades: **Pricing, Customer Service, Customs.** *Planned (M4 Specialist departments & satisfaction, #10).*

**Before a specialist department is opened, someone else does that work badly. After it's opened, a specialist does it well.** So opening a department is always a clear upgrade and never just extra complexity. That's also why the owner rejected a separate Documentation department: splitting it out of Ops added work without any benefit. **(owner)**

Opening a specialist department costs a one-time setup fee. It does nothing until someone is hired into it. **(design call)**

### Department list

| Department | Type | What it does | Before it's opened |
|---|---|---|---|
| **Sales** | core | Turns quote requests into won or lost shipments (§7). | — |
| **Operations** | core | Bookings at origin, arrivals at destination. Also handles tasks sent by partner agents (§10). | — |
| **Accounting** | core | Invoices customers and bills local charges (§5). Finishing these tasks brings in the money. | — |
| **Pricing** | specialist **(owner)** | Every quote request starts here. Finishing on time gives Sales the good-rate factor (§7). | Requests skip Pricing and go straight to Sales with the **rough-rate factor**, because salespeople guess rates. |
| **Customer Service** | specialist **(owner)** | Answers "where's my cargo?" inquiries while shipments are at sea. Answering on time keeps customers satisfied (§9). | Inquiries go into the **Operations queue** and eat Ops time. **(design call)** |
| **Customs brokerage** | specialist, **revenue unlock** **(owner)** | Export clearance at origin, import clearance at destination. Adds a Customs task to that end and extra revenue. | No customs revenue at that end. The step is skipped. |

Each office (§10) has its own departments. **(owner)**

**"Work here" in every department** **(owner)**: each department column has a **"Work here"** button that moves the owner into it; the column the owner is in shows "You work here" instead. Moving sends the owner's open tasks back to the queue with their progress kept. **(builder)** This replaced a separate "where you work" panel. *M3:* Work here is the first item in the staff row; in the department the owner works in, the owner's chip with its star takes that spot, and the "You work here" text is gone (§16). **(owner, from the mockup review)**

## 7. Winning quotes **(owner)**

```
win chance = salesperson win rate × pricing factor  + RMS bonus + satisfaction bonus + other bonuses
```

- **Salesperson win rate** is a stat of the employee who works the quote (§8).
- **Pricing factor:** **good rate** (e.g. ×1.0) if the Pricing task finished on time. **Rough rate** (e.g. ×0.6) if it was late or there's no Pricing department. **(owner: the idea of two rates or a factor; the numbers are builder tuning)**
- **RMS** speeds up Sales quoting and, once Pricing is opened, Pricing work too, **and** adds directly to win chance. **(owner)**
- **Satisfaction bonus** for happy repeat customers (§9). **(owner)**
- Market events can change any of these (§12).
- Clamp the result to a sensible range, such as 5–95%. **(builder)**

*M1:* there's no Pricing department yet, so every quote uses the rough rate: **win chance = win rate × 0.6**, clamped to 5–95%. *M3:* **win chance = win rate × 0.6 + points**, clamped the same way. GoFreight RMS adds 5 points (10 since M6.2, §14 Balance) and the Discount pricing policy another 5; Mothbinder adds none (§11). The good rate and the satisfaction bonus come with M4 Specialist departments & satisfaction (#10). *M6:* no event changes win chance; price events change the margin instead (§12).

The top bar shows the company's overall quote win rate.

## 8. Staff and hiring **(owner)**

### Employee stats
Each employee has:
- **Speed:** how much workload they get through per day (§5).
- **Capacity:** how many tasks they can keep open at once (§5).
- **Win rate:** only matters for Sales.
- **Potential:** how far they can grow: 1 to 5 stars they can earn. *M5:* built on 2026-12-22 (Growth and raises, below).
- **Salary:** paid monthly. It starts at what they asked for when hired.

Stats grow with experience toward potential. **(owner: the idea of potential; the growth curve is builder tuning)** *M5:* built on 2026-12-22 (Growth and raises, below).

**Salaries rise every year.** **(owner)** Each employee gets an automatic yearly raise, bigger for those whose stats grew that year, so a star employee becomes expensive over time. **(owner)** Raise sizes are builder tuning. *M5:* built on 2026-12-22 (Growth and raises, below).

**The owner** starts with speed 1.2, capacity 3 and a 45% win rate, and takes no salary. **(builder numbers)** *M6.2:* capacity 6, as every capacity doubled with the shipments (§14, Balance); a candidate's capacity is now 2–6 in Sales and 4–10 in Operations and Accounting, and nobody's capacity goes below 2.

**Staff on screen** **(owner)**:
- Each department shows its staff as small **chips** (avatar plus "open / capacity"), in **at most two lines**. When more staff don't fit, a **"+N"** chip opens the full list, everyone with their full stats. While people are still below, a bar over the list's foot says how many ("↓ 14 more"), since nothing else shows that it scrolls; a click on it brings up the next person. **(owner, from the M6 play-test)** The row never scrolls, so task lists start at about the same height in every column. **(owner asked; the two-line limit is builder)**
- Clicking a chip, **including the owner's** ("You"), opens a small **stats card**: speed per day, capacity, win rate (for Sales staff and the owner), and salary per month or "No salary".
- *M3:* chips and cards show the stats as the game uses them today. Under each changed stat the card lists where it comes from, e.g. "1.2 on their own", "−20% cut-over", "+10% Overtime". The card keeps the person's own **win rate** and adds a **win chance** line, the figure quotes actually use, with "45% win rate × 0.6 (rough rates)" and "+10 points GoFreight RMS" under it **(builder)**; the line shows the factor, so it's plain how the win rate leads to the win chance **(owner, from the M6 play-test)**.

### Hiring works like a gacha roll **(owner)**
- The player pays to **post a job ad** for a chosen department and office ($800 in M1).
- The game **rolls a few candidates** (3 in M1, **builder**). Each has their own stats, potential and asking salary. Better rolls ask for more money. *M3:* the Recruiter partnership upgrade makes it 4 (§11).
- The player reviews them and **hires one, or pays to re-roll** ($400 in M1; $200 with the Job board account in M3).
- **The player can hire several candidates from one roll.** **(owner)** The dialog stays open after a hire with a short "Hired {name}!" note. Each candidate sits in a **fixed slot**: a hired one becomes a "Hired ✓ {name}" placeholder of the same size, so the other cards never move. The dialog closes when the player closes it; **re-roll** refills every slot with new faces. Before each hire it shows the monthly cost, e.g. "Hiring Nora: −$3,200 / mo".
- Candidates come from **that office's country pool**, so each country has its own profile. For example, one country's candidates are cheaper but less experienced, another's cost more but have higher win rates. **(design call, built:** each country scales salary and skill; capacity is the same everywhere**)**
- **Names.** **(owner, 2026-12-21)** Each of the 20 countries has its own list of given names, written the way that country writes names: traditional Chinese characters for Taiwan, simplified for China, kanji and kana for Japan, Hangul for Korea, Thai and Arabic script for Thailand and the UAE, and Latin letters with the country's own accents everywhere else. A name is not translated: it shows the same in every language. An office hires from its own country's list, and while the list has names left a roll shows no name twice and none of anyone already working in that office. Given names only, common everyday ones, about as many women's as men's. *Built:* 300 names a country; once an office has used them all, any name not already in the roll may come again. A name stays a run of its own next to other text, so an Arabic name doesn't pull the number after it to its side, and a name on its own (a card's heading, an avatar letter) is set in its writing's language, so a Taiwanese name is drawn with Taiwanese letterforms in any game language. An avatar shows the name's first whole character; for a Thai name that starts with a vowel written before its consonant, the consonant. Saves keep their people's names. **(builder)**
- Rolls cost **in-game cash only. There is never real money.** **(design call)**

### Placement rules **(owner)**
- An employee **stays in the department they were hired for.**
- **Only the owner can move** between departments and offices. Early on, that's how a one-person company covers everything.
- The owner isn't paid a salary. **(design call)**
- **Letting an employee go.** The player can let an employee go for a one-off cost of one month of their salary. Their open tasks go back to the queue with the progress made, and the owner can't be let go. **(design call)** The owner first kept this for M5, then moved it into M6 Market events on 2026-12-15, because it is the player's answer to a slump (§12). **(owner)** It's a **Let go** button on the employee's stats card, with a confirm step that shows the cost, the tasks going back and the monthly saving; the cost counts as salaries. **(design call)** In Chinese, "Let go" is 資遣 / 辞退. **(owner, from the mockup review)** *M6:* built as written. The button reads "Let go · $X" and is also on each row of the department's "+N" staff list; X is the salary the card shows, policies such as Overtime included. Letting go is allowed even when the payment takes cash below zero, since it's meant as a way out of a slump, but not while the hiring dialog is open. Cancel or Esc goes back to the card; after a let-go, focus moves to that department's Hire button. A person's card opens on the side of their row (below, else above) with room for the confirm step too, so it doesn't move when the step opens; where neither side has that room, the whole card still stays on screen and scrolls inside itself. **(builder)**

### Growth and raises **(owner)**

*M5:* built on 2026-12-22 ([#12](https://github.com/carpusherw/ff-tycoon/issues/12)); the owner hasn't play-tested it yet. Designed with the owner on 2026-12-21, with the raise sizes argued from trial runs of the balance check (below). Loans, which this milestone first carried, were split off the same day (§14, Loans).

**Why.** Staff are the same on their last day as on their first, so a hire is a number the player buys once. The owner wants people to be worth caring about: a first hire who becomes the company's star, and a price for that. **(owner)** It also has to add nothing to manage, since the game already asks a lot of the player (§19, Later milestones). **(owner)**

**Goals**
- **The hiring roll has a find.** A cheap candidate with a lot of room to grow is the rare pull; an experienced one is good today and has little room left.
- **The player sees their people get better**, without clicking anything and without sums to follow: the stars and the stats say it. **(owner)**
- **The best people get expensive.** Someone who grew a lot costs clearly more than when they were hired, so late in a run the player weighs more people against software.
- **Pay rises the way it does in a real company:** a little for everyone, more for those who got better. A flat 5% a year for everybody reads wrong. **(owner)**

**Non-goals**
- Training, promotions, salary negotiation, and people quitting. Each adds a screen or a decision. **(owner)** They are parked (§18).
- Reaching the late cash targets with raises. The trials below show a yearly raise can't; the owner accepted that the late cash lines needn't be met. **(owner)**
- The owner's own stats growing. The first three years lean on the owner, and they are balanced as they are. **(design call)**
- Loans and the low-cash warning (§14, Loans).

**Anti-goals**
- **Something new to manage.** No new screen, and no decision beyond the two the player already has: whom to hire and whom to let go.
- **A raise the player didn't see coming.** The year's raises are always told, in the yearly report or the log.
- **The first three years get much harder.** A few points more risk is fine; the limit is about 5 points over today (§14, Balance). **(owner)**
- **A loophole around raises.** Letting a veteran go and hiring a new person at year-one pay must not undo the yearly raise (see Raises).

#### Approaches

*How people grow.*
1. **By the days they work, a star at a time (picked).** A day counts when the person has work on their desk. Stars come at set numbers of worked days, the same for every department, so an idle hire doesn't grow and a busy one grows at a pace the player can learn.
2. **By tasks finished.** What the owner was first shown. A person finishes very different numbers of tasks by department, by capacity and above all by software: an operator with GoFreight FMS finishes several times the tasks of one without. One set of thresholds would have some people at their ceiling within a year and others never near it. **(design call: 1 over 2; the owner said yes to "experience from the tasks they finish", and 1 keeps what that meant, that people grow by working.)**
3. **By time in the company.** Simplest, but an idle person grows too, and nothing about it rewards keeping people busy.

*How pay rises.* Measured with a throwaway yearly raise in the balance check, 100 simulated ten-year games a cell (500 for the first row):

| Raise a year, for everyone | Cash in years 5–8, months of costs | Cash in year 10 | Typical player bankrupt after year 3 | No-software player bankrupt after year 3 |
|---|---|---|---|---|
| None (today) | 39.7 | 57.4 | 1% | 6% |
| 2% | 36.1 | 52.0 | 5% | 8% |
| 3% | 35.3 | 50.8 | 7% | 15% |
| 5% | 32.3 | 46.7 | 9% | 26% |
| 10% | 24.7 | 36.4 | 17% | 58% |
| 20% | 4.0 | 20.8 | 50% | 79% |
| 10%, and everyone 5% faster a year for 4 years | 29.9 | 42.5 | 10% | 27% |

A company with the GoFreight suite pays about 22% of its revenue in salaries, so a raise barely touches it; a company without software pays 85–100%, so a few percent tips it over. No size of raise brings late cash near 6–15 months before it sinks the weak company. Growth takes back about half of a raise, because faster staff mean fewer hires. The simulated players never let anyone go and hire while losing money, so a person playing would do better than these shares; by how much wasn't measured.

1. **Raises only with stars earned**, plus 1–2% for everyone. Nobody is sunk; late cash stays where it is.
2. **A flat 3–5% for everyone**, plus more for stars earned. A harder middle game; it reads wrong for a real company.
3. **A cost that grows with profit**, such as a year-end bonus. Only this kind reaches the late cash targets, but it lowers the score without adding risk, and it needs its own design. Parked (§18).
4. **A mix (picked): about 2% for everyone and about 6% more for each star earned that year.** **(owner)** The owner took the risk that comes with it: about 1 in 10 typical players and about 1 in 4 no-software players bankrupt after year 3 "is not that worse". **(owner)**

#### Potential and stars

Stars are the only unit the player sees: potential is how many stars a person can earn, and growing is earning one. The word "level" isn't on screen. **(owner, from the mockup review)**

- Every employee but the owner has a **potential** of 1 to 5 **stars**: how many they can earn. A new hire has earned none. **(owner: stars, 1–5; design call: nobody starts with one, so everyone can grow at least once)**
- **A candidate's potential is rolled** apart from their stats, so a roll can hold a strong candidate with one star to earn and a weak one with five. Five is rare. Starting chances: 25%, 30%, 25%, 14% and 6% for one to five stars. **(builder numbers)**
- **Potential raises the asking salary only a little**: 2% a star to start with. **(owner: a little; builder: the number)**
- **A star comes with worked days.** A day counts for a person when they have at least one task on their desk that day. Stars 1 to 5 come at 120, 300, 540, 840 and 1,200 worked days: someone always busy earns two stars in their first year, then one a year, and the fifth early in their fourth year. **(builder numbers)**
- **What a star gives**, to start with **(builder numbers)**:
  - speed: 8% of the speed they were hired with;
  - win rate, for Sales staff: 2 points;
  - capacity: 1 more at the 1st and the 3rd star, so that what the hiring card says in words (below) is true of anyone with a star to earn. **(design call)**

  So a salesperson with five stars to earn, hired at 1.2 speed, capacity 4 and a 45% win rate, ends at 1.68, 6 and 55%.
- A person **stops growing at their potential**. Nothing else changes for them.
- **The owner** has no stars and never changes. **(design call)**

#### Raises

- **At each year end, every employee but the owner gets a raise:** 2% for everyone, and 6% more for each star they earned since the last year end. **(owner: the mix; builder: the two numbers, kept within 1–3% and 4–8%)** A hire who earned two stars in their first year gets 14%; a veteran at their potential gets 2%.
- **A star is worth more than it costs:** about 8% more work for 6% more pay. Growing people stays a good deal, and the 2% is the squeeze. The player isn't shown these figures (What the player sees).
- **A candidate's asking salary rises 2% a year** with the game's year, on top of what the roll asks. **(design call)** It is the same 2% as everyone's raise, so a new hire in year 6 costs what a year-1 hire with no star earned has come to cost, and letting people go to hire them again saves only what their stars added.
- The raise takes effect with the new year: the month end that closes the year still pays the old salaries.
- **The last year end gives no raise**, since the run ends there.
- Letting someone go costs a month of the salary they have now (§8, Placement rules).

#### What the player sees

The look and the words come from the owner's mockup review on 2026-12-21 ([`docs/mockups/m5-staff-depth.html`](../../mockups/m5-staff-depth.html)).

- **The numbers behind stars stay hidden.** **(owner)** The game never says what one star gives, and never shows how far the next star is. The player sees the stars, and the person's stats when they change.
- **Hiring card:** a "Potential" row lined up with the speed and capacity rows: five slots, the candidate's potential in solid gold and grey stars after it. **(owner)** Nothing more is written on the card. Hovering the stars (a tap on a phone) says in words what they mean: "Can earn 3 stars. With each star they work faster and can hold more tasks." A Sales candidate's adds "and win more quotes"; a candidate with one star to earn reads "With it they…". **(owner: words, no figures)** The asking salary and the monthly cost read as today.
- **Stats card:** under the name, as many stars as the person's potential: solid gold for those earned, a gold outline for those still to earn. **(owner)** No "level" words, no bar, no days to the next star. **(owner)** The stats show the numbers as they are now: what the stars gave is inside the "on their own" figure, with no line of its own, and the lines for software and policies stay as today (§8, Staff on screen). **(owner)** Hovering the stars says only how many are earned: "Has earned 2 of 5 stars", "Has earned every star they can", or "No star yet, can earn 4". **(design call)** Under the salary a line says what they were hired at.
- **Earning a star is a small moment, and never a pause.** **(owner)**
  - A line in the log: "Nora earned a star (2 of 5)." It gives no figures. **(design call, from the owner's rule above)**
  - A sparkle on the person's chip, once.
  - A small "↑" on their chip, and on their row in the "+N" list, for 7 days, so the player can find who it was. **(owner)**
  - **Someone folded into "+N":** the "+N" chip sparkles, once however many of its people earned a star that day; the log line and the "↑" are the same as for anyone. **(owner)**
- **"+N" staff list:** each row shows the person's stars as their stats card does, with their stats.
- **Yearly report:** a note under the Salaries row for the raises that start now, with the biggest one named: "Raises from this month: +$4,200 / mo · biggest: Nora +$600 / mo." **(owner: with the costs)** It is drawn as a note, with no figure in the amounts column, because it isn't part of the year's profit: the report's rule is that profit equals the change in cash (§14). **(design call)** With "Pause for big moments" off there is no report (§14), so the log carries the same line.
- **Money this month** and the top bar's net per month show the new salaries from the first day of the year, as any salary change does.

As built, where the build came out differently from the text above or settled what it left open **(builder)**:
- *As built:* in the light theme the stars are a darker gold than the mockup's, so they pass the game's 3:1 contrast rule; the dark theme keeps the bright gold.
- *As built:* the stars' words open when the pointer rests on them or on a tap, not from the keyboard (the stars aren't in the Tab order); a screen reader hears the words.
- *As built:* the "↑" on a chip shows its words when the pointer rests on it only; the "↑" in the "+N" list also shows them on a tap.
- *As built:* with reduced motion on there is no sparkle at all.
- *As built:* the stats card's "hired at" line shows only once the salary differs from it, so a new hire's card doesn't show one figure twice.
- *As built:* the shared star line in the log is for the whole company: when more than 3 people earn a star on one day, one line says how many.
- *As built:* the first-time note (below) is a tip: it hides nothing and puts no "new" dot on any button.
- *As built:* the test's limit on the save's uncompressed text went from 1,500,000 to 1,750,000 characters, since that text is no longer what is stored; the limit on the stored, compressed save is unchanged (§16, Saving).

In Chinese: potential is 潛力 / 潜力, earning a star is 升星 **(owner)**, and a raise is 調薪 / 调薪. The log says 「怡君升上 2 星（最多 5 星）。」 / 「怡君升到 2 星（最多 5 星）。」. 升級 / 升级 stays the Upgrades panel's word (§11). In English the game says "earned a star"; "star up" reads as game jargon and "rank up" as a promotion, which this milestone leaves out. **(design call)**

#### First-time guidance

Nothing this milestone adds starts hidden: the stars are on the first hiring card, where the player meets them.

- **One note, "Reading a candidate"**, the first time the hiring dialog opens in a run with the tutorial on. It outlines the first open candidate's whole stat block, every row, and says what each stat on the card means, one line each with the stat's name in bold as the card writes it:
  - "Speed: how much work they finish in a day."
  - "Capacity: how many tasks they can hold at once."
  - "Win rate: how often customers accept their quotes." (only when hiring for Sales, the one department whose card shows it)
  - "Potential: how far they can grow. People earn stars as they work, and get a raise each year end."

  The owner asked on 2026-12-22 for the note to cover every stat in one bubble, not the stars alone. **(owner)** "Got it" closes it, as for the other notes (§16, First-time guidance). It shows over the hiring dialog, which waits under it, and never covers the stats it explains. On a laptop it sits under the candidates, so the first one's Hire and the other cards stay in sight; on a phone it sits under them too when it fits there, else under the first candidate's stats. **(builder)**
- The first star earned and the first raise need no note: the log line, the sparkle and the yearly report's line say what happened where it happens.
- A run that started before this milestone and has the tutorial on shows the note the next time it hires.

#### Saves

Saves become **format 7** (§16, Saving). A save from before:
- every employee starts with no star earned and no worked days, and gets their potential by a fixed rule from their id, at the chances above, so the same save always loads to the same potential;
- candidates in an open hiring roll get their potential the same way;
- salaries stay as they are, and the first raise comes at the next year end.

Past time in the company isn't counted: it would hand a whole company its stars on loading and one large raise at the next year end. **(design call)**

#### Balance

This milestone moves these targets (§14, Balance):

| Target | Before | From M5 |
|---|---|---|
| Typical player bankrupt after year 3 | under 5%, must | under 12%, must **(owner)** |
| No-software player bankrupt after year 3 | under 10%, must | under 30%, must **(owner)** |
| Cash in months of costs, years 5–8 and year 10 | aims | reported only **(owner)** |
| Bankrupt in years 1–3 | 8–12%, must | 8–17%, must **(owner)** |
| Cash in months of costs, years 1–4 | 3–9, must | unchanged |
| Shipments per operator, both lines | musts | unchanged |
| The suite's company is worth more than the no-software one | must | unchanged |

- **Tuned towards:** about 1 in 10 for the typical player and about 1 in 4 for the no-software player. The raise numbers stay believable before they chase those: if the starting numbers leave the game safer than that, it is recorded, not tuned up.
- **The first three years may get a little riskier.** Stars and raises both start in year 1. In the trials above the share bankrupt by year 3 read 15% with no raise, 16% at 2–5%, 18% at 10% and 17% at 10% with faster staff, at 100 games each. The owner, shown those, took the rise: "from 15% to 16–18%, even 20, is acceptable". **(owner)** The check's own figure, at 500 games, reads 11.4% where that sample read 15%, so the same 5 points make its limit 17%. **(design call: reading the owner's figures as points over today)** If the share passes 17%, the builder may change what a star gives, the worked days a star takes, and the two raise sizes within their ranges. Start cash, the margin and when raises happen are the owner's; if nothing within the ranges holds the limit, the build stops and brings the owner the table. **(design call)**
- **Growth lifts shipments per operator.** The no-software line (20–50) is the one at risk late in a run; if it goes over, a star gives less.
- The check's simulated players stay as they are: they pick hires by speed × capacity ÷ salary, ignore potential and never let anyone go.
- The events' survival check is run again (§12).

**As built (2026-12-21).** The starting numbers above held every limit, so none was tuned. The balance check at 100 seeds (500 ten-year games a player), before M5 and with it:

| Target | Before M5 | With M5 | Limit | |
|---|---|---|---|---|
| Typical player bankrupt by the end of year 3 | 0.114 | 0.132 | 0.08–0.17, must | pass |
| Typical player bankrupt after year 3 | 0.010 | 0.016 | under 0.12, must | pass |
| No-software player bankrupt after year 3 | 0.064 | 0.168 | under 0.30, must | pass |
| Cash in months of costs, years 1–4 (worst year) | 4.0 | 3.7 | 3–9, must | pass |
| The same, years 5–8 (worst year) | 39.7 | 35.7 | reported | |
| The same, year 10 | 57.4 | 50.0 | reported | |
| Shipments per operator, no software | 24.0 | 24.5 | 20–50, must | pass |
| The same with GoFreight FMS and AI, years 7–10 | 104 | 119 | at least 100, must | pass |
| The suite's company is worth more than the no-software one | $54.3M | $58.2M | over 0, must | pass |
| The suite's bill ÷ revenue | 0.199 | 0.197 | at most 0.20, aim | pass |

- **The game is safer late than the owner allowed for:** about 1 typical game in 60 and 1 no-software game in 6 go bankrupt after year 3, against the 1 in 10 and 1 in 4 tuned towards. It is recorded, not tuned up, as said above.
- **Stars and raises nearly cancel for a company with software.** In one scripted ten-year game the last day's cash was $47.9M before M5; the higher asking pay made it $36.9M, stars then $76.1M (people who grow win and handle more), and raises $55.8M. Counted in months of costs, which rose with pay, late cash ends a little under what it was before M5 (the table).
- **The no-software company pays for it:** its salaries are most of its revenue, so the yearly raise is what sinks 1 in 6.

#### Left to the builder

- Every number above marked as a builder number, within the ranges given.
- How a worked day is counted in the day step, and where a star is earned. What the code calls a star is the builder's.
- Potential is drawn from a random stream of their own, as the events' schedule is (§12), so a seed's other results stay what they were and the balance check compares like with like.
- More than a few people earning a star in one office on one day may share one log line.
- The sparkle follows the browser's reduced-motion setting, as the game's other movement does.
- How the yearly report stores its raise figures.

## 9. Customers and satisfaction **(owner)**

*Planned (M4 Specialist departments & satisfaction, #10).* In M1, customers are named fictional companies that send quote requests (new prospects and repeat requests from active customers), but there's no satisfaction score yet.

- Customers are named, fictional companies.
- Each has a hidden **satisfaction score from 0 to 100**, shown simply on screen as **5 stars or a bar**. **(owner)** New customers start in the middle. **(design call)**
- Many things move the score a few points. **Good service** (deadlines met, inquiries answered on time) raises it. **Bad service** (Ops or Customs penalties, ignored inquiries) lowers it. **At 0 the customer leaves.**
- A higher score does two things: the customer **sends quote requests more often**, and quotes for them **win more easily** (the satisfaction bonus in §7). **(owner)**
- The customer portal & tracking product (§11) cuts down inquiries and raises satisfaction faster.
- **Rival forwarders:** a market event (§12; it arrives with M4, not with the other events) in which a competitor runs a price promotion. **Unhappy customers may leave for it, and happy ones stay.** This is a reason to keep satisfaction high, not just above zero. **(owner)**

## 10. Offices and agents **(owner)**

*M1:* one home office and the starter agents. *M2* builds signing agents, opening offices, agent handling tasks and switching between offices. Every agent has a made-up company name, shown on its map pin. Where the player also has an office in that region, the office pin replaces the agent's pin: the agent stays signed, keeps sending handling tasks and still counts in the legend's "Agents · M", but nothing on the map shows it. The player signs agents and opens offices on the map (§16).

Forwarders handle **both exports and imports**. At each end of a shipment, the work is done by one of the player's offices or by a partner agent (§5).

**Prices** **(owner)**:
- **Signing an agent** costs $5,000 once, plus its 25% profit share of each shipment it handles.
- **Opening an office** costs $50,000, plus monthly rent that depends on the country: $2,000 × the country's rent factor, for example $3,600 in Los Angeles and $1,400 in Ho Chi Minh City. The home office pays $2,000. Players see the rent amount, never the factor.
- Both costs equal what the agent or office adds to company value (§15), so expanding doesn't change the score by itself.
- A button the player can't afford is disabled, and the rules refuse it too, so cash never goes below zero because of it.

### The coverage rule **(owner)**
- Coverage is **by country, with big countries split into regions**: for example the US into West Coast, East Coast and Gulf, and China into north and south. The exact list is builder data.
- **A shipment can only be taken if both ends are covered**, by one of the player's offices or by an agent, in that country or region. No partner there means no shipment. This keeps "sign agents to open up the map" a clear, fun progression.
- **Starter agents depend on the difficulty**, for example more on Easy and fewer on Hardcore. **(owner)** M1 sets 3 / 2 / 1 for Easy / Normal / Hardcore; only Normal is playable so far. **(builder)** They're drawn at random from ports outside the home country.
- *M2:* **23 ports, each its own region** **(owner: the ports)**. The US is split into West Coast (Los Angeles), East Coast (New York) and Gulf (Houston), and China into north (Shanghai) and south (Shenzhen). The other 18 are Taipei, Singapore, Busan, Tokyo, Rotterdam, Hamburg, Sydney, Dubai, Vancouver, Manzanillo, Santos, Felixstowe, Genoa, Durban, Ho Chi Minh City, Mumbai, Jakarta and Laem Chabang. A full network is the home office plus 22 agents or offices.

| | **Agent** | **Office** |
|---|---|---|
| What it does | Handles its end of the player's shipments, off-screen, as origin or destination agent | The player's own staff handle that end and bill its local charges (§5) |
| Cost | Cheap to sign, then takes a **profit share** of each shipment it touches | One-time opening cost, plus **rent** and the **salaries** of its staff |
| Brings in customers? | **No.** It sells for itself, not for you. | **Yes.** Its own salespeople win local exporters and importers. |
| Extra tasks | **Sends the player handling tasks:** its own customers' shipments to or from the player's countries, where the player acts as its agent. These **skip Pricing and Sales** and go straight to Ops (plus Customs and local-charge Accounting where opened) for a smaller fee. **(owner)** | — |
| Volume | Both raise the volume of tasks on lanes touching that country or region, at all the player's offices. **(owner)** | |

- **Volume as built** **(owner)**: each office's new customers per day are M1's rate (0.35) × √(lanes ÷ 2). In plain words, 4× the places abroad gives 2× the new customers; a full network gives each office about 3.3× M1's. *M6.2:* the rate is 0.7, twice M1's (§14, Balance). Repeat requests from active customers work as in M1.
- **Agent handling tasks as built** **(owner)**: each agent sends about one every 12 days (an 8% chance a day), for a fee of $300–$500. *M6.2:* about one every 6 days (16%), for $160–$260 (§14, Balance).
  - It goes to one of the player's offices outside the agent's region that has someone in Ops (the owner counts while working there), picked evenly. With no such office, the agent sends nothing.
  - It can't be refused, and late fees apply as usual.
  - It skips Sales and goes straight to Ops: a booking for an export; for an import, the agent's 5 days of origin work and the voyage, then an arrival. The Ops task creates a Local charges task that bills the fee. There's no customer and no invoice.
  - Its task cards carry the agent's name and an "Agent job +$fee" tag (指定貨 / 指定货 in Chinese).
- **An office and an agent can coexist** in the same country or region. **(owner)** The player's office handles the player's own shipments there, the agent keeps sending its handling tasks to the player's other offices, and the region counts once as a lane. Ending an agent contract was left out of M2 **(owner)** and is parked (§18).
- **A new office starts empty.** **(builder)** Until it has at least one employee, it isn't a lane or a far end for the other offices (its region uses its agent, if any), and agents send it no handling tasks. Its own quote requests still come in and expire quietly, with no fee, until someone works there.
- **The intended progression:** sign agents early because they're cheap and open up the map, then open offices in the busiest places once the business can afford them. **(design call)**
- **Agent handling tasks** create a tension worth keeping: they're welcome when sales are slow, but they compete with the player's own higher-margin shipments when Ops is busy.

### Managing several offices **(owner)**
- **Each office has its own departments, staff and queues.** This keeps the "staff can't move" rule meaningful and gives each country its own hiring pool. Each job ad hires from its office's country pool.
- **Cash and software are shared** across the company. Each office pays its own rent.
- The player switches offices by **clicking its pin on the map** (or tabs on phone). *M2:* with two or more offices, an **office switcher** sits between the map and the departments: one button per office, plus previous / next arrows (keys **[** and **]**). On phone it's at the top of the Offices tab and scrolls sideways inside its row. Opening an office switches the board to it. **(owner)**
- A **company overview** flags the struggling office ("Los Angeles: Ops queue overloaded"). *M2:* the overview is the switcher's badges. A star marks the office the owner works in, a red "N late" counts its overdue tasks, and "No staff yet" marks an office with nobody in it.
- **The owner moves between offices instantly**, like changing departments **(owner)**: "Work here" in another office's department, or S / O / A in the office on screen, moves the owner there.
- Whether running several separate offices is fun or tiring is still to be **confirmed in play**.

## 11. Software and upgrades

*M3:* built, except the customer portal, which stays *planned (M4 Specialist departments & satisfaction, #10)*. Brainstormed with the owner on 2026-11-27; the decisions below come from that session, and the screen layout from the owner's mockup review on 2026-12-04 ([`docs/mockups/m3-software.html`](../../mockups/m3-software.html), §16). Every number below is a placeholder for M7 Balance & polish (#14) and lives in `src/rules/balance.ts` (`B.software`, `B.overhead`, `B.upgrades`, `B.effects`).

Every software product is a **monthly subscription**. **(owner)** Upgrades are paid in several ways (below). **(owner)**

**Who does what** keeps each product special:
- **Software mainly raises capacity:** it tracks follow-ups for staff, so they can keep more tasks open (§5). **(owner)** *M6.2:* GoFreight FMS also cuts the work of Operations tasks (below).
- **AI mainly raises speed or shortens minimum durations.** **(owner)**
- **Upgrades stay off both:** no upgrade raises capacity or shortens a minimum duration. Upgrades that make staff faster are small. **(design call)** *M3:* a test checks every upgrade in the catalog against this rule.

### How effects work **(owner: one shared effects list)**

Every product, upgrade, policy and temporary state (cut-over, spreadsheet overhead, outages, timed boosts) is described as data, as an **effect**:
- **what it changes:** one lever;
- **where it applies:** one office, one department of an office, or the whole company;
- **by how much;**
- **for how long:** permanent, a number of days, or while a condition holds.

Each day the rule engine adds up whatever is active. The items live in one catalog, and every number lives in `balance.ts`, so tuning cost against benefit never needs new code. A save stores what was bought and when, and the effects are worked out again from that. The same list is meant to carry M4's portal and satisfaction effects. *M6:* it carries the demand, price and cyberattack events (§12), named for their event wherever causes are listed.

**Levers effects can change:**
- staff speed and capacity;
- task workload, and the minimum duration (AI only);
- win chance;
- new and repeat customer requests;
- profit per shipment;
- task deadlines and late fees;
- rent and salaries;
- hiring (candidates per roll, re-roll cost);
- how often agents send handling tasks;
- whether a task makes progress at all (*M6:* a cyberattack stops bookings, §12). **(builder)**

How several effects on one lever combine is **(builder)**. It must stay predictable, and the screen shows the net result. *M3:* every lever combines the same way: **(base + adds) × multipliers**. A percentage is a multiplier, so two "+10% faster" effects give ×1.21; a flat change, such as +1 open task or +5 points of win chance, is an add. The order never matters. Each lever has a floor: capacity never below 1 (2 since M6.2), minimum duration never below 1 day, deadlines never below 2 days and late fees never below $0. Working out the effects draws no random numbers, so runs stay reproducible.

### Software lineup **(owner)**

All vendor names except GoFreight are fictional placeholders. They were checked against real companies on 2026-11-28 and renamed where a real freight business or software product came close (anti-goals).

| Product | Price per shipment | Requires | Good at | Weak spot |
|---|---|---|---|---|
| **Kludgeport 2003** (FMS) | $20 | — | Ops: +2 open tasks per person | **Clunky:** Ops 5% slower |
| **Gravalith Suite** (FMS) | $45, rising | — | Ops and Accounting: +2 open tasks per person | **Slow-moving:** price rises 10% a year, and it never improves |
| **Mothbinder** (RMS) | $20 | — | Sales quotes a little faster | **Stale rates:** no win-chance bonus |
| **GoFreight FMS** | $61 | launches in year 3 | Ops tasks need much less work, and Ops and Accounting: many more open tasks per person (invoices come from shipment data) | Arrives later, and switching costs (below) |
| **GoFreight RMS** | $58 | launches in year 4 | Sales faster (and Pricing, once M4 opens it) **and** win chance up | |
| **GoFreight FMS + RMS combo** | — | both | **A:** each shipment earns 5–8% more, because the quoted rate carries into the shipment and the invoice. **B:** invoice tasks need less work, because the invoice comes from the quote. **(owner: A+B)** | Tuned together with GoFreight FMS so it doesn't stack too strongly |
| **GoFreight AI** | $76 | launches in year 6; needs GoFreight FMS or RMS | Faster work and half the minimum duration on the departments its parent products cover: Ops and Accounting with FMS, Sales with RMS | |
| **Customer portal & tracking** | — | GoFreight FMS | Far fewer "where's my cargo?" inquiries, and satisfaction rises faster. *M4 (#10).* | |

*M6.2 numbers, per shipment* (§14, Balance), with M3's in brackets, when prices were per office per month:
- Kludgeport 2003 $20 ($300): Ops +2 open tasks (+1), Ops speed ×0.95.
- Gravalith Suite $45 ($900), rising 10% each year: Ops and Accounting +2 open tasks (+1). Its rise makes it cost less than GoFreight FMS until the end of year 4 and more from year 5 ($66 against $61, after $60 in year 4), which is its weak spot.
- Mothbinder $20 ($300): Sales speed ×1.10.
- GoFreight FMS $61 ($600): Ops and Accounting +6 open tasks (+3), and Ops tasks need 65% less work (new in M6.2).
- GoFreight RMS $58 ($500): Sales speed ×1.15 (×1.25) and +10 points of win chance (+5).
- GoFreight AI $76 ($600): speed ×1.15 (×1.30) and minimum durations ×0.5 (×0.75) on the departments its GoFreight parents cover.
- The combo: each shipment earns 5% more (6%; the low end of A's range, **builder**), and invoice tasks need 15% less work (30%).
- The open-task numbers doubled with the shipments; the rest were tuned with the balance check. GoFreight's three prices were first tuned to $65, $65 and $85; when the owner lowered the margin by 10% (§14, Balance), they were trimmed to the prices above, so the suite's bill stays under 20% of revenue. **(owner: the margin; builder: the prices)**

- **Only one FMS and one RMS at a time.** **(owner)**
- **Software was priced per office per month** in M3, and one subscription covers every office. Expanding raised software cost, which kept the cash flow display relevant. **(design call)** *M6.2:* software is priced per shipment instead (§14, Balance). **(owner)** Each product is billed at each month end on that month's shipments: an FMS and GoFreight AI on every shipment the company's offices handled, its agents' too, and an RMS only on the shipments the company sold. A company that grows still pays more, now in step with its shipments.
- **Vendors change over time** **(design call, the owner will judge it in play)**:
  - Gravalith's price rises 10% a year.
  - Kludgeport ages badly: from year 4 it has an occasional **outage day** with no Ops work in any office, a little more often each year. The log says so ("Kludgeport is down again, Ops lost a day"). *M3:* a 1% chance a day in year 4, 2% in year 5, and so on. The log line is the only sign; department headers show no outage tag. **(builder)**
  - Mothbinder stays the same.
  - GoFreight's price stays the same. Its edge is new products, never a yearly bonus.
- **Effects should make sense in the real world** (see the anti-goals). GoFreight's advantage must be clear, but a player who never buys it can still finish a run. GoFreight gets the same contract terms as every rival. **(owner)**

### Growing without an FMS **(owner)**

A small forwarder can run on spreadsheets and email, but a growing one can't. Two effects make that real, so most players buy a rival FMS before GoFreight launches:
- **Spreadsheet overhead:** without an FMS, every task in an office needs more work as that office's active shipments grow. It is zero up to about 10 active shipments and reaches +30% or more around 60 (the curve is builder tuning). Each department header shows the overhead as a tag, for example "Spreadsheet overhead +18%". The first time it gets noticeable, the log says so and names "an FMS", never GoFreight.
- **Lost paperwork:** once the overhead is noticeable, there's a small daily chance that a task gets lost, rising with volume. A lost task goes back to the queue with its progress reset, so the cost is time, plus a late fee if it then misses its deadline. **(design call: the owner may prefer that a lost invoice loses its money)** The log names it ("The Acme Toys invoice got lost in a spreadsheet").
- *M3, as built:*
  - **Active shipments** are those an office sold or works an end of that are already won and not yet done, from the booking through the last invoice or local charges. A request still at the quote stage doesn't count. **(builder)**
  - **Overhead** is 0 up to 30 active shipments, +30% at 120, and at most +50%. **(builder)** These are higher than the example above: with 10 and 60, a careful player who never buys software went bankrupt, and §2 says such a player must still finish a run.
  - It becomes **noticeable** at +5%, about 45 active shipments. From there the tag shows on every department header of that office, the log line fires once per run, and paperwork can get lost.
  - **Lost paperwork:** a daily chance per office of 2%, plus 0.1 point for each active shipment above 45, at most 15%. A lost task goes back to the queue with its progress reset and its deadline kept. The money is never lost, so the design call above stays open for the owner.
  - *M6.2:* the shipment counts doubled with the shipments: no overhead up to 60 active shipments, +30% at 240, noticeable at about 90, and lost paperwork 2% a day plus 0.05 point for each active shipment above 90, at most 15%.
  - *After the play-test (#48):* the tag says how to end it. Once Software is on screen the tag is a button that opens it, with the tooltip "Every task in this office needs N% more work while it runs on spreadsheets. Any FMS ends it." The Software screen's top line says "Any FMS ends spreadsheet overhead (now +N% in {city})", naming the office with the most, while any office shows the tag; it goes with the tag the day an FMS acts. Nothing here starts hidden and no note comes with it: the tooltip and that line are the explanation. **(owner asked; builder)**
- **Any FMS removes both.** Keyboard shortcuts stay available to everyone. Locking them behind an FMS was considered and dropped: it punishes clicks rather than the business, and phone players would never feel it.

### GoFreight arrives later **(owner)**

GoFreight is a startup that enters the market after the established vendors. That's more realistic, and it turns "buy GoFreight" from an obvious click into a real decision.

- **Launch years:** GoFreight FMS in **year 3**, RMS in **year 4**, AI in **year 6**. **(owner)** Each date moves by up to about two months at random, using the seeded RNG. **(design call)** The customer portal launches with M4 (#10). *M3:* days 721, 1081 and 1801, each moved by up to 60 days either way. The dates come from their own random stream, so they never change anything else in the run.
- **Easy mode:** GoFreight products are on the list from the start. **(owner)** Until M6.5 (#35) adds the mode picker, every game is Normal and uses the launch years above. *M3:* the rules already do this for Easy, and tests use it.
- **Normal and Hardcore:** at the start the list offers only the rival vendors above. A growing company will probably need one of them early or mid-game to keep up. **(owner)**
- **Each launch is an important moment** **(owner)**. The clock pauses (when "Pause for big moments" is on, §16), and a short card shows the news with **See software** and **Later**. With the setting off, the card still pops up and the game keeps running. **(owner, from the mockup review)** The card's form is picked at random **(owner)**:
  - news ("Startup GoFreight launches a cloud FMS");
  - a referral from one of the player's agents ("Your Hamburg agent switched to GoFreight FMS and recommends it"), only when the player has an agent;
  - a customer's remark;
  - a meeting at the trade show, only while a trade-show booth is running.

  Every form has the same effect; only the words change. *M6:* the news ticker also carries the launch news, for 10 days (§12); the card and the pause rule stay.
- **Saves from M2** **(design call)**: a run saved before M3 loads with no software. Products whose launch date has passed are on the list at once, and one card lists them ("While you were away: GoFreight launched FMS and RMS"). Spreadsheet overhead and lost paperwork start gently over the first 90 days, so a returning player has time to buy an FMS instead of slowing down at once. *M3:* built as written; both rise in a straight line from nothing to full over those 90 days. A save paused at a year end shows the card first, then the report.

### Switching vendors **(owner)**

Switching is a real decision with a short-term cost and a long-term gain, like a real software switch. The player picks the timing: switching just before peak season or during a crisis hurts more than in a quiet month.

| Cost | When | Value (tuning) |
|---|---|---|
| **Contract** | every vendor, GoFreight included | one year, renews on its own, paid monthly |
| **Early-exit fee** | leaving before the contract year ends | half of the remaining months' fees |
| **Paying twice** | switching | one month of both systems |
| **Migration fee** | switching | about $3,000 per office |
| **Cut-over** | any new system | its departments work 20% slower: 3 weeks when switching, 2 weeks for a first FMS (no old data to move) |

*M3, as built:* the contract is 360 days. The early-exit fee is half of (whole months left to the anniversary × the monthly price × offices). Paying twice means the old product is billed once more at the month end it leaves in. The migration fee is $3,000 per office. Cut-over makes the new product's departments 20% slower for 21 days after a switch, or 14 days for a first product in any category (RMS and AI too, not only a first FMS). **(builder)** The confirm step shows every fee before the player decides, from the same functions that charge it; with a dollar too little, it refuses and changes nothing. *M6.2:* the early-exit fee's monthly price is the product's price per shipment × the shipments of the last 30 days, the same figure the Software screen shows, and the migration fee stays $3,000 per office. A product is billed on the whole month's shipments whenever in the month it was bought, so in a switch month both products bill that month's shipments. **(builder)**

- *Long-term benefits:* GoFreight's stronger effects, plus the FMS + RMS combo and GoFreight AI, which all require GoFreight products.
- Cancelling an FMS without a replacement returns the company to spreadsheets (above). **(design call)**
- **Leaving at the contract's end is free.** The player can switch renewal off; the product then ends at its next anniversary with no fee. Only leaving earlier costs the early-exit fee. **(design call)**
- **Products that depend on another one end with it.** If the player drops the last GoFreight product that GoFreight AI needs, AI ends at the same time with no early-exit fee of its own, and the FMS + RMS combo simply stops while either is missing. The combo has no price of its own and turns on by itself when both are owned. **(design call)**
- **A new office joins the company's software as it is.** Opening an office raises each subscription by one office's price from the day it opens, with no migration fee and no cut-over, since its staff start on that system. The Open office button shows the extra software cost next to the rent ("+$1,800 / mo rent · +$400 / mo software"). **(design call)** *M3:* bills count the offices open at each month end, so an office opened mid-month pays that whole month. **(builder)** *M6.2:* with prices per shipment, an office adds to the bill only through the shipments it handles, so the Open office button shows only the rent (§14, Balance).

### Upgrades **(owner)**

**Upgrades are ROI decisions:** the player weighs what an upgrade costs against what it earns back, and the balance phase tunes both sides. **(owner)** A lever can have many upgrades; several different ones can each make staff a little faster.

Every upgrade answers four questions **(owner)**:
- **Shape:** a single item, a **track** with levels, a **timed** item that wears off after some months, or a **policy**, a company-wide rule the player can switch off at any time **(design call: policies)**.
- **When:** available from the start, with price as the limit. Only an item that makes no sense early unlocks later, such as one that needs two offices.
- **Where it's bought:** the office on screen, a department header, the hiring dialog, or company-wide. *M3:* the owner placed them at the mockup review: company items in the top bar's Upgrades dialog, office items behind the Office upgrades button, header items behind each department's Upgrades button, and hiring items under the candidates (§16).
- **Cost:** a one-time price, a monthly cost added to the office's costs, both, or a lever traded away instead of money, such as faster staff who keep fewer tasks open.

To avoid micromanagement, only a few upgrades are bought per office; the rest are company-wide. Rotating, limited-time offers were left out of M6 and are parked (§18).

**Upgrades and software are costs, not assets.** Unlike signing an agent or opening an office, buying one doesn't add to company value (§15). It pays back only through more profit, which is what makes it an ROI decision, and a purchase late in the run is worth less. **(design call, from the owner's ROI framing)**

**Starting list** **(design call: the owner accepted the approach and will adjust items in play; numbers are placeholders)**. *M3:* all 19 are built, at the costs below. After the play-test four Sales upgrades, bought in the Sales header, were added for 23 in all (the last four rows), so Sales has upgrades of its own. **(owner: approved the builder's list; numbers are placeholders for M7)**

| Upgrade | Shape | Where | Cost | Effect |
|---|---|---|---|---|
| Office equipment | track I / II / III | office | $2,000 / $4,000 / $7,000 | staff +3% / +6% / +10% faster |
| Espresso machine | single | office | $1,500 + $100 / mo | staff +3% faster |
| Printer that never jams | single | Accounting header | $1,200 | Accounting +8% faster |
| Owner's standing desk | single | company | $800 | owner +10% faster |
| Open-plan office | single | office | $5,000 | staff +8% faster, but 2 fewer open tasks each, never below 2 (1 and 1 before M6.2) |
| Overtime | policy | company | salaries +10% | staff +10% faster |
| Company website | track I / II | office | $3,000 + $150 / mo, then $6,000 + $300 / mo | requests +10% / +20% |
| Trade-show booth | timed, 3 months | office | $4,000 | requests +30% |
| Marketing campaign | timed, 2 months | office | $3,000 | new customers +50% |
| Customer gift baskets | timed, 12 months | company | $2,500 | repeat requests +20% |
| Discount pricing | policy | company | profit per shipment −10% | win chance +5 points |
| Accept rush requests | policy | company | quote deadline 1 day shorter, booking deadline 2 days shorter | requests +20% |
| Move to a cheaper building | single | office | $4,000 | rent −25%, new customers −10% |
| Cut-off wall calendar | single | Ops header | $600 | late-booking fee $300 → $200 ($600 → $400 before M6.2) |
| Payment reminder letters | single | Accounting header | $400 | late-invoice fee $75 → $50 ($150 → $100 before M6.2) |
| Recruiter partnership | single | hiring dialog | $300 / mo | 4 candidates per roll instead of 3 |
| Job board account | single | hiring dialog | $1,500 | re-rolls $200 instead of $400 |
| Agent gala dinner | timed, 12 months | company | $5,000 | agents send +25% handling tasks |
| Inter-office video calls | single, unlocks at 2 offices | company | $400 / mo | +10% speed on tasks where both ends are the player's offices |
| Quote templates | single | Sales header | $2,500 | each quote needs 20% less work |
| Headsets | single | Sales header | $1,200 | Sales +8% faster |
| Shared sales inbox | single | Sales header | $1,000 + $150 / mo | quotes get 1 more day before they're due |
| Sales training | single | Sales header | $3,000 + $200 / mo | win chance +3 points |

*M6.2:* the prices above are M3's. The round meant to reprice every upgrade to pay back in about a year (§14, Balance), but left them alone; §14 says why. Only the effects counted in open tasks or late fees changed, with the shipments.

*M3 builder readings*, each easy to change **(builder)**:
- Video calls make those tasks need 1/1.1 of the work, because speed belongs to a person, not a task.
- The wall calendar lowers the Ops late fee, which M1 charges for a late booking and a late arrival alike.
- Quote templates lower a quote's workload rather than let Sales keep more quotes open, because no upgrade raises capacity (above).
- The shared inbox's extra day adds to Accept rush requests' day less, and a quote still gets at least 2 days.

**Tracks show their whole row of levels** **(owner, at the play-test)**: "I ● II ○ III ○" with the owned levels filled, then each level's effect: the owned ones (the acting one marked "now"), the next one with its price and Buy, and later ones locked "after level II". A finished track shows every level filled and "All levels ✓". A real talent tree is planned in [#22](https://github.com/carpusherw/ff-tycoon/issues/22).

## 12. Market events **(owner)**

*M6:* built ([#13](https://github.com/carpusherw/ff-tycoon/issues/13)) and play-tested by the owner on 2026-12-17. Designed with the owner on 2026-12-15; the owner reviewed the first round of the mockup on 2026-12-16 ([`docs/mockups/m6-events.html`](../../mockups/m6-events.html)) and settled its last questions the same day. Every number below is a placeholder for M7 Balance & polish (#14) and lives in `src/rules/balance.ts` (`B.events`).

A random event system makes every run tell a different story and keeps the map alive.

**Why now:** after play-testing M3.5 the owner found the game already asks a lot of the player, and Specialist departments (M4) would add more to manage. Colleagues who saw the game mostly asked whether real-world events are in it. So events are built next, before M4. **(owner)**

**Goals**
- The freight news a forwarder knows shows up in the run: a blocked canal, a strike, a tariff, a pandemic.
- The map shows it: ships stop, queue or sail the long way round.
- No new panel to manage. The player answers an event with what they already have: hiring, the policies (§11), and letting staff go (§8), which moves into this milestone for that reason. **(owner)**

**Non-goals**
- **Difficulty modes and the mode picker** (§13). They were split out to M6.5 Difficulty modes (#35); every game stays Normal. **(owner)**
- **Rotating upgrade offers** (limited-time deals each month, an idea from the M3 brainstorm). Left out; parked in §18. **(owner)**
- **Events that need M4:** a rival forwarder's promotion (needs satisfaction, §9), inquiry floods during delays (needs Customer Service), and rates going stale (needs Pricing). They arrive with M4 (#10). Until then a price event moves margin directly. **(owner)**
- Events that ask the player to choose ("pay to reroute, or wait"). An event happens; the player's answer is in how they run the company.
- Events that change demand on one lane only. Demand and price events act on the whole company.
- A Lunar New Year shutdown (it's a calendar rule, not an event) and a carrier alliance reshuffle (it only makes sense with Pricing).
- Loans (#54) and the run's story on the end screen (M7).

**Anti-goals**
- **It takes a political side** (§2). A tariff or a conflict never names a country or a side. A tariff is "a new round of tariffs" and acts on all trade; a conflict is "fighting near the southern Red Sea" and happens only there, never at a strait whose name would point at a country. Seas, canals and port cities are named, as the map already names them. **(design call)**
- **It names a real company.** Carriers and ships in event text are made up (§2, and the agent guide). The stuck-ship headline keeps its Chinese pun as 運河大排長龍 / 运河大排长龙, without the carrier's name. **(owner)**
- **A run ends on an event the player couldn't answer.** There are no loans yet (§14), so a slump is sized to be survivable without one. **(design call)** Simulated runs of full games check it (`npm run simulate-events`): a company that keeps hiring to its workload survives nearly as often with events as without them. Measured in M6 over 1,000 ten-year runs each, a company that hires as work comes in went bankrupt in 8.2% of runs without events and 9.7% with them, 1.5 points more, give or take 0.6. Letting an idle person go when requests fall changed nothing measurable; letting people go all through a slump raised bankruptcies to 16.5%. Slumps may pile up on Normal: allowing only one at a time made no measurable difference for that company. *M6.2:* measured again on the balanced game, the same company went bankrupt in 5.7% of runs without events and 6.5% with them, 0.8 points more, give or take 0.3. With the margin then lowered 10% (§14, Balance), it goes bankrupt in 9.3% of runs without events and 11.2% with them, 1.9 points more, give or take 0.6. Letting an idle person go still changes nothing measurable (11.3%), and letting people go all through a slump gives 17.6%, 8.3 points more than without events (16.5% in M6). The events still sink far fewer than 1 game in 20 more for the company that hires as work comes in, so their numbers stay as they are. *M5:* measured again with staff growth and raises, the same company went bankrupt in 12.9% of runs without events and 14.9% with them, 2.0 points more, give or take 0.7. Letting an idle person go still changes nothing measurable (15.0%), and letting people go all through a slump gives 19.9%, 7.0 points more than without events. The events' numbers stay as they are.
- **The news nags.** One card per event, never one per stage.

### Approaches

How a run decides which events happen, and when:

1. **A schedule drawn in advance.** When a game starts, the run's events are drawn from their own random stream, as GoFreight's launch dates are (§11), and stored in the save. Pacing is guaranteed, and drawing them changes no other random result in the run. The cost: events can't react to how the player is doing.
2. **A dice roll each day.** Simplest to write, but events clump or go missing for a year, and on the main random stream every roll would shift every other random result.
3. **A fixed timeline written by hand.** Easy to tune and to demo, but every run tells the same story.

**The owner picked 1.** **(owner)**

- **What and when are drawn at the start; where is picked when the event is announced** **(design call)**. A port event picks among the ports the company uses (its offices' and agents' ports), a canal event prefers a canal the company's lanes pass through, and a ship event picks one of the company's ships at sea. The pick uses the events' own random stream, so it never changes anything else in the run. A ship event picks only among ships carrying a shipment the company sold, not ones it handles for an agent, and is dropped when it finds none. **(builder)** Pirates instead wait up to 10 days for one of those ships to sail into pirate waters, so the ship on the map is where the card says it is; then they're dropped. **(builder)**
- **Pacing** **(design call)**: no event before day 180, then 3–5 a year, with at least 20 days between two announcements. The same event doesn't return within a year. About one event in ten is a fun one. The pandemic comes at most once a run, between years 3 and 8. Slumps can overlap and their cuts multiply. **(owner, 2026-12-16)** The rest of year 1 (days 180–360) gets 1–3 events, and nothing is announced in the run's last 30 days. **(builder)**
- **An older save** draws its schedule when it's first loaded, with the first announcement at least 30 days later. It gets the schedule a new game with its seed would have, without the events before that. **(builder)**

### The events **(owner: the list)**

22 events. "Warning" is how long before the start the news announces it; "none" events are accidents and start at once.

**Routes and ports**

| Event | Warning | Lasts | What happens |
|---|---|---|---|
| Ship stuck in a canal | none | 6–10 days | The Suez or Panama canal is closed. |
| Canal drought | 14 days | 60–120 days | Ships using the Panama canal wait 3–6 days at its entrance. |
| Conflict near a strait | 7 days | 120–240 days | The southern Red Sea is closed, so Asia–Europe ships sail round the Cape. |
| Port strike | 10 days | 5–12 days | One port is closed. |
| Port congestion | 7 days | 30–60 days | Every ship arriving at one port waits 3–6 days offshore. |
| Typhoon | 3–5 days | 2–4 days | One or two neighbouring ports in East Asia are closed. |

**Ships and carriers**

| Event | Warning | Lasts | What happens |
|---|---|---|---|
| Ship accident (a fire, or boxes lost overboard) | none | — | One of your ships arrives 5–10 days late and needs an incident task. |
| Pirates | none | — | One of your ships is held for 7–14 days and needs an incident task. The waters are real ones (the Gulf of Aden, the Strait of Malacca, the Gulf of Guinea) or, now and then, the Caribbean, and the ship is one whose path crosses them. |
| Carrier bankruptcy | 7 days | — | Each of your ships at sea has a one-in-four chance of being stranded (at least one is, and at most twelve; six before M6.2): 10–20 days late, with an incident task each. |
| Cyberattack on a carrier | none | 4–8 days | Your offices' booking tasks make no progress, and their deadlines move by the same number of days. |

**Demand and prices** (company-wide)

| Event | Warning | Lasts | What happens |
|---|---|---|---|
| Peak season | 14 days | 60 days | Requests +30%, margin +15%. |
| E-commerce boom | 14 days | 120 days | Requests +20%. |
| Tariff | the announcement is the warning | rush 30–45 days, then slump 90–150 days | Requests +40% until the tariff takes effect, then −25%. One tariff in three is paused early, ending the slump; one in five is extended, by 30–60 days. The player isn't told which in advance. |
| Fuel surcharge jump | 7 days | 60 days | Margin −15%. |
| Rate war (too many ships) | 14 days | 150–210 days | Margin −10%. |
| Pandemic (at most once a run) | 14 days | crash 75 days, then boom 180 days | Crash: requests −50%. Boom: requests +50%, margin ×2.5, and every port you use is congested. |

**Fun** (about one event in ten)

| Event | Warning | Lasts | What happens |
|---|---|---|---|
| Rubber duck spill | none | — | Boxes of bath toys go overboard: one of your ships arrives 3–5 days late and needs an incident task. |
| Viral toy craze | 7 days | 21 days | Requests +50%. |
| Seagulls take over the cranes | none | 2–3 days | One port is closed. |
| Ghost ship | none | — | One of your ships goes silent and arrives 7 days late. Nothing to do but wait. |
| Sea monster sighted in a strait | 3 days | 10–20 days | The Strait of Malacca is closed. |
| Your company makes a trade magazine's cover | none | 30 days | Requests from new customers +25%. |

How the pieces work:

- **A closed canal or strait:** a ship takes whichever gets it there sooner, waiting at the entrance or sailing another way. So a stuck ship makes a queue at the canal, and a long conflict sends ships round the Cape. A ship already at sea turns from where it is. Where no other way exists, ships wait. **(design call)** As built **(builder)**:
  - A ship compares the day it would arrive by waiting at the entrance with the day it would arrive by the shortest way round every closed gate; the earlier wins, waiting on a tie. It chooses when it leaves port, when a closure starts and when its wait ends, and a ship that turned keeps its new course if the gate reopens.
  - A ship never detours through the Panama Canal unless its usual lane uses it, so Asia–Europe ships go round the Cape, as the cards say.
  - The map has a lane through the Sunda Strait that is open only while the Strait of Malacca is closed, so that detour costs about 2 days instead of most of the way round the world.
  - A queue (the drought, port congestion, the pandemic's boom) holds each ship once, for 3–6 days, and never makes it turn.
- **A closed port:** ships bound for it wait offshore, and ships due to leave it wait in port. A ship held in port hasn't departed: its departure, and the invoice that goes out at departure (§5), wait until it sails. **(design call)** A ship that waited in its port sails on its usual timetable from the day it leaves, so it isn't counted as late. **(builder)**
- **Surprises and warnings** **(builder)**: an event without a warning acts from the day it's announced, but a ship due in port, or due past the entrance, on that very day still gets through, since nobody could have known. After a warning there is no such grace: a strike stops ships from its first day.
- **A late ship** pushes back whatever follows its arrival: the destination work, and the payment where the invoice follows arrival. Nothing else is charged for the delay; customer satisfaction arrives with M4.
- **While a route is closed, new quotes on lanes that must detour are priced on the longer voyage**, since margin grows with days at sea (§7). Quotes already decided keep their price. **(design call)** As built, a quote is also priced on the wait where a ship leaving today would wait at a closed canal or strait; queues and closed ports don't change prices. **(builder)**
- **An incident task** is an Operations task at the office that sold the shipment, named for the event. It is extra work only: the ship's delay is set by the event, and the task holds nothing else back. It has a deadline, and missing it costs the Operations late fee (§5). **(design call)** *M6:* workload 2–3, a minimum duration of 3 days and a deadline 8 days out. **(builder)** *M6.2:* workload 1–1.5, halved like every other task's.
- **A carrier bankruptcy** strands ships when it starts, not when it's announced, and only ships carrying a shipment the company sold. A ship already waiting somewhere waits that much longer. With none at sea, it is only news. Its card counts the ships it could strand, so the count can be smaller than the map's "Ships at sea": "3 of your ships at sea could be theirs", or "None of your ships at sea can be theirs." **(builder)**
- **Demand and price events are effects** in the shared list (§11), so every number they change shows its cause wherever the screen already lists causes. Route, port and ship events act on the ships themselves.
  - "Requests" means all three sources of work: new customers' requests, repeat requests, and the handling work agents send (§10). The magazine cover moves only the first. **(design call)**
  - "Margin" means the profit on quotes decided while the event runs, as with Discount pricing (§11). Shipments already sold, handling fees and local charges don't change. **(design call)**
- **During a cyberattack** the stalled bookings still take up their staff's open-task slots, and an agent's work at its own end carries on (it never becomes one of your tasks). **(builder)** Bookings the player handles for an agent stall too. Each day a booking stands still, its deadline moves on by a day, so its "due in N d" label doesn't change while it waits. Its card counts the open bookings ("3 bookings can't move until the systems are back"), or says there are none and that new ones will wait too; its row in the news list says "Booking tasks make no progress". **(builder)**
- **The good and the bad:** surges reward a company that built capacity; slumps reward one that kept cash. Four of the 22 are plain good news, and the tariff and the pandemic each have a good half. **(owner: not every event is bad)**
- **GoFreight products help by what they already do**, such as AI absorbing a surge. Event-specific help (RMS refreshing rates in a spike, the portal cutting inquiry floods) arrives with M4.

### What the player sees

- **The news ticker:** one line that shows announcements ("Dock workers at Rotterdam threaten to strike · in 10 days"), starts and ends, and GoFreight's launch news (§11; the launch card is unchanged). Clicking it (key **N**) opens the **news list**: what's coming, and what's happening now with its effect and days left. With nothing to say it shows a quiet line, so the layout never moves. It's a strip along the top edge of the map card, so it takes no height from the departments. **(owner, from the mockup review)**
  - **It scrolls like a TV ticker**, one line after another, and **stops while the mouse is over it**. A click anywhere on the strip opens the news list. **(owner, from the mockup review)** Keyboard focus stops it too, and it goes on from where it stopped. A touch screen has no hover; there a tap opens the list. For a player whose device asks for reduced motion it doesn't scroll: it shows one still line with a "+N" for the others. A screen reader hears the newest headline and its timing as the strip's name ("News: Dock workers at Rotterdam threaten to strike · in 10 days"); the strip doesn't announce each change, because every event already opens its own card. **(builder)**
  - *M6, as built* **(builder)**: the newest line comes first. An announcement stays until its event starts, a running event until it ends, an "over" line for 5 days and a GoFreight launch for 10. Ship events and bankruptcies end without one. A start or an end names the event as the news list does, with its place, port, ship or carrier: "Port strike · Busan: started", "Port strike · Busan: over" (港口罷工 · 釜山：已開始 / 已結束); an event that acts everywhere has no place ("Peak season: over"). The news list has a row only for what's coming and what's running, and GoFreight's launches: an event that is over leaves it, and the ticker and the log say it ended. Every line passes at the same speed, however long the list.
  - **Timing:** "in N days" before an event starts, then "N days left", counting N on its first day and 1 on its last; the pandemic counts its crash, then its boom. A tariff shows when it takes effect ("takes effect in N days" in the list), then "nobody knows how long". A ship event shows "Late by N days", the delay its card gave. **(builder)**
  - **A click on an event in the news list opens its card again. (owner, from the play-test)** **(builder):** each row is a button; a click closes the list and opens the card. A GoFreight launch's row opens the Software screen, as its card's See software does.
- **One card per event** **(owner)**: the clock pauses when an event is announced, or when it starts if it has no warning. "Pause for big moments" (§16) switches the pause off, as for launch cards: the card still shows, and the game runs on. The card says what will happen, when, for exactly how long (only a tariff's length is unknown; a bankruptcy gives a range, since each stranded ship draws its own), and what it means for the company right now ("3 of your ships are heading for Rotterdam", or "None of your ships use this canal"). An event that touches nothing of the company's still gets its card and its pause. **(owner, from the mockup review)** The owner chose this as a starting point, to review after the play-test. The card keeps the words it was made with, so a card read late, with "Pause for big moments" off, still makes sense. Its one button is Got it. **(builder)**
  - **Opened again** from the news list or the map, it is the same card **(owner, from the play-test)**, with two more things, since its words are from the day it was announced ("closed from today, for 6 days") **(builder)**: the day it's from on its News line ("News · Day 798"), and a Now line under For you with where things stand today in the news list's words for that event ("Suez Canal closed · 3 days left", "Day 812 · in 10 days", "nobody knows how long"); once the event is over, the news' own words for its end, and no Now line for a ship event or a bankruptcy, whose end the news never tells. The first slump's line about letting staff go isn't repeated. It holds the clock like the Software screen, only with "Pause for big moments" on, and changes nothing in the game: no news pause. Cards still waiting and the year report wait for it, and if that event's own card is still waiting, the click just lets that card come up. Got it or Esc gives focus back to the ticker, or to the sign on the map. Once the run has ended, nothing opens.
- **A picture on every card,** under the headline, to make the events more fun. **(owner)** Each of the 22 events has its own, and the ship accident has one for each of its two headlines (a fire, or boxes lost in heavy seas), drawn in the game's colors so it follows both themes, with no words in it so one drawing serves every language. They are drawn in the mockup's style. **(owner: the style, from the mockup review)** From the owner's look at all 23 **(owner)**: the conflict shows two warships with no flag, firing, while a container ship sails away; the pirates' ship is many times the size of their skiff; the bankruptcy shows shrinking stacks of coins and a captain with empty pockets; the tariff shows a cartoon politician at a podium with a chart of rising rates, and no name, flag or country.
- A later stage (the start of an announced event, a tariff taking effect, the end) shows in the ticker and the log only.
- **The map** marks the canal, strait or port with its name and days left. Waiting ships stop where they wait; rerouted ships follow their new path. A ship's tooltip says why it's late. As built **(builder)**:
  - Ships waiting at one place form a line. The first to arrive stands at the place itself, on its course. The markers of several events at one place stack.
  - **A line with no room (builder, 2026-12-22, #57: the owner left the choice to the builder).** Ships stop less than a day's sail before the place, nearer than the gap a line needs, so the later ships of a line were drawn on one spot. Now the others gather in a small group beside the first, like ships at an anchorage. The group sits just back from the entrance, on the side the ships came from. Its spots fill outward in rings, at sea before land.
    - A ship keeps its spot while it waits. A freed spot goes to the next ship to arrive. When the first sails on, the next in line moves up to the entrance.
    - A ship in the group may stand a little behind where it stopped, and off its lane. The rule that a waiting ship is never drawn further back than where it stopped now holds for the first in line only.
    - On its first day of waiting a ship still stands where it stopped, and slides to its spot that day. Until then it can be closer to the first in line than a quarter of a ship.
    - The two lines at one canal gather on their own sides and keep clear of each other. Their first ships stand at the canal's two entrances, which the map draws close together.
  - The pandemic's boom marks no port, since it congests them all.
  - A late ship's tooltip gives its whole delay and every cause, oldest first ("Southern Red Sea closed and waiting at Rotterdam"); while it waits, the last one says where.
  - **A click on an event's sign on the map opens its card again. (owner, from the play-test)** **(builder):** each tag opens its own event's card, and the ring at a canal or strait opens its event's card, or the news list when several events are there. A ring at a port sits on the port's dot, so the dot, pin and ring still open the port; only the tag opens the card there. Where a tag is drawn over something else, the tag wins; inside a canal's or strait's ring as drawn, the ring wins over a pin's head or label under it, though a port's own dot still opens the port **(design call)**. A click is placed by where the pointer or finger was, not by the element the browser picks for a tap. A sign never hides a whole pin when another spot exists: short of room, its stack leaves at least half of every pin head showing **(builder)**. Tags and canal rings are at least 32 px to tap, and each tag is a button for the keyboard and screen readers, named by its text. Enter opens it, never Space, which always pauses, as on pins (§16) **(owner, from the play-test)**. A ship under a tag loses its hover title there.
- **The departments:** incident tasks appear in Operations like any task. During a cyberattack, Operations carries a tag such as "Carrier systems down · 5 d left", like the cut-over tag (§16). *M6:* an incident task carries an "Incident" tag and is titled with the event's headline and the customer. A stalled booking looks greyed, with a dashed edge, and keeps its text readable. **(builder)**
- **Phone:** the same ticker, and the news list opens as a bottom sheet.
- **First-time guidance** (§16) **(design call)**: in a game with the tutorial on, the ticker starts hidden and appears on **day 150** with a note that points at it: "New: the news. From now on the market can turn: strikes, storms, booms and slumps. Most are announced here a week or two ahead." The first event comes after day 180. With the tutorial off, and in an older save, the ticker shows from the start. Letting staff go is not hidden; the first slump's card adds one line saying where to find it. *M6, as built* **(builder)**:
  - Until day 150 key N does nothing and the shortcut list leaves its row out. The ticker carries the red "new" dot until the news list first opens.
  - An older save still on its tour on day 0 is a new game in all but name, so its ticker appears on day 150 with the note.
  - "The first slump" is the first tariff, fuel surcharge, rate war or pandemic. Its card says "You can let staff go from their card."

### Left to the builder

*M6, as built:*
- **A ship keeps a record of its voyage only once something disturbs it:** the course it sails, where and until when it waits, and what made it late. An undisturbed ship sails its usual lane from its departure day to its arrival day, exactly as before.
- **Tests:** drawing the schedule changes no other random result, but once an event acts the run differs. So the existing tests start their games with events off, as they do with the tutorial, and events have their own tests.
- **Save format 5:** the schedule, the events' random stream, the live events (each with its card's words, so the card can open again) and the news lines, and each disturbed ship's voyage. A format 4 save migrates, with new fixtures and the same size budget (§16, Saving).
- The news list doesn't hold the clock, like a department's upgrades list.
- The order of the ticker's lines, how fast it scrolls, and how long a piece of news stays in it (What the player sees, above).
- All text in three languages. Event names and headlines come from the mockup's copy table; the card texts follow its samples. Carriers and ships in the news have made-up names, each checked against real carriers, forwarders and software companies.
- The simulated-run check behind the "couldn't answer" anti-goal (above). It softened two numbers: a tariff's slump cuts requests by 25%, not 40%, and a rate war cuts margin by 10%, not 20%.

## 13. Difficulty modes **(owner)**

*M1 plays Normal only.* Easy, Hardcore and the mode picker are *planned (M6.5 Difficulty modes, #35)*; they were split out of M6 on 2026-12-15 so events ship first. **(owner)**

| Mode | Pace | Events | Starter agents | Clock |
|---|---|---|---|---|
| **Easy** | Slower | Fewer bad, more good. Maybe more starting cash. | More | Auto-pause on important moments |
| **Normal** (default) | The baseline the game is tuned around | Balanced | Some | Auto-pause on important moments |
| **Hardcore** | Faster | More frequent and harsher bad events. Maybe shorter ticker warning. | Fewer | **Never pauses on its own**, not even while hiring or during market events, like real life |

- **GoFreight availability:** from the start on Easy. Mid-run on **both** Normal and Hardcore, on the same schedule (§11). **(owner)**
- The Hardcore rules above are examples. More are to be brainstormed later. **(owner)**
- **Every score is labeled with its mode**, such as "$8.2M · Hardcore", so players compare like with like. **(owner)** Luck still differs between runs in the same mode, which is accepted. **(owner)** The M1 end screen already shows the mode.

## 14. Money

**Revenue:** the player's own shipments (customer invoices), local charges billed by the player's other offices, customs fees, and agent handling fees.

**Costs:** salaries (monthly, rising yearly), office rent (monthly), software subscriptions (monthly), agent profit share (per shipment), penalties, recruiting (job ads and re-rolls), expansion (signing agents and opening offices), department setup fees, one-time upgrades, and loan interest and repayments.

*M1:* revenue is customer invoices only. Each shipment's margin grows with the length of the voyage, and the agent's share comes off it. Costs are salaries, $2,000 a month office rent, the agent's share, late fees, and job ads and re-rolls. Salaries and rent are paid at each month end.

*M2:* revenue adds local charges and agent handling fees (§5, §10). Costs add expansion ($5,000 per agent, $50,000 per office, paid at once) and each office's rent.

*M3:* costs add software subscriptions, switching fees (migration and early exit) and upgrades, both one-time prices and monthly costs. The Money panel and the yearly report gain Software and Upgrades lines, and profit still equals the change in cash. A policy paid in a lever instead of money (§11) shows up where that lever does, such as higher salaries for Overtime. **(design call)** As built:
- The **Money panel** rows are Payments received, Salaries, Office rent (N offices), Software (N offices), Upgrades (monthly costs), Net and Cash. While Overtime is on, the salaries row reads "Salaries (+10% overtime)". A cost of nothing reads "$0".
- The **yearly report** and the end screen's final year add **Software** (subscriptions) and **Upgrades** (purchases, monthly costs, migration and early-exit fees) after Expansion. Their salaries row stays a plain "Salaries", because a report doesn't record whether Overtime was on during the year. **(builder)**
- Every price shown before a decision is what the decision charges.
- *M6.2:* the Software row reads "Software (per shipment)": each open product's price × the shipments it would bill from the last 30 days, as the Payments received row counts the last 30 days. It is an estimate of the next bill, which counts the month's own shipments (§11).

**Cash flow is always visible** **(owner)**: the top bar shows the **net per month** (e.g. "+$1,100 / mo" or "−$500 / mo"). The player can open a breakdown of revenue, salaries, rent, software and loans, and see how a decision would change it before confirming (e.g. "Hiring Nora: −$3,200 / mo"). **(design call)** *M1:* the "Money this month" panel shows invoices paid in the last 30 days, salaries, rent, net cash flow and cash on hand; the hiring dialog shows each candidate's monthly cost. *M2:* the first line reads "Payments received (last 30 days)", because local charges and handling fees count too, and rent is the total for all offices. Each Open office button shows the new rent ("+$1,800 / mo rent") before the player confirms. *M3:* with software, it shows both ("+$1,800 / mo rent · +$1,700 / mo software"). *M6.2:* rent only again, since an office no longer has a software price of its own (§11).

### Yearly report **(owner)**
At the end of each year the clock pauses (with auto-pause on, §16) and a **"Year N report"** opens with that year's numbers: payments received (invoices paid in M1; local charges and handling fees too from M2), salaries, rent, late fees, **hiring (job ads and re-rolls)**, **expansion (agents and offices)** (M2), **software** and **upgrades** (M3), **profit**, cash at the start → end of the year, quotes won / lost and the win rate, shipments delivered, and staff at year end. Profit counts every cost, so **profit always equals the change in cash** over the year. **"Continue"** (or Enter / Space / Esc) resumes at the speed the player had. With auto-pause off, no report pops up. The final year's report is shown on the end screen instead (§15).

### Loans **(owner)**
*Planned ([#54](https://github.com/carpusherw/ff-tycoon/issues/54)).* The owner took loans out of M5 on 2026-12-21: the risk of bankruptcy is still low, so a loan has little to answer yet. **(owner)** The low-cash warning waits with them. Until then, **the company goes bankrupt when cash is below zero at a month end.**

- **The player can take a loan at any time**, up to a limit based on company value, with monthly interest and repayments. **(design call)**
- **Emergency loan:** if cash goes below zero, the bank steps in automatically at a worse rate. **(design call)**
- **Game over** happens when a repayment is due and can't be paid. **(owner)**

### Balance **(owner)**

*M6.2:* built on 2026-12-19 ([#42](https://github.com/carpusherw/ff-tycoon/issues/42)); the owner hasn't play-tested it yet. Designed with the owner on 2026-12-18, from measurements of simulated full games. The owner added the round before difficulty modes (§13), so the modes are built on numbers that hold. What the build measured, what it missed and where it departs from the plan below are under "As built", at the end of this section.

**Why.** The owner found the game too easy, and the top bar's shipments per operator always low: a real operator handles 20–50 shipments a month, and 100–200 with a modern system. **(owner)** Measured on Normal with events on, for a simulated player that hires when its queues outgrow its staff and buys software and upgrades:

- **Shipments per operator** read about 11 a month in a first year and 27 in year 10. The best month of any of 60 games was 36.
- **After year 3 nothing can go wrong.** Cash grows from about 4 months of fixed costs in year 1 to about 135 in year 10, and profit from 14–24% of revenue in years 1–3 to about 76% from year 6.
- **Software is the cause.** A company that never buys software or upgrades keeps a profit of 22–33% of revenue in every year and ends with about 21 months of costs in cash (measured with the shipments already doubled, below). Software cuts the salaries a shipment costs by about two thirds and lets the company carry almost twice the shipments, for a bill under 1% of revenue. This is the owner's Milestone 3 note, that upgrades and software are too cheap (§19), with a number on it.

**Targets** on Normal, as the balance check (below) measures them: the typical game of the simulated player above, unless a line names another. "Fixed costs" are a month's salaries, rent, software bill and upgrade costs, as the Money panel adds them up.

| Measure | Today | Target |
|---|---|---|
| Shipments per operator a month, for a player that never buys software | 11 in year 1 | 20–50 in every year **(owner)** |
| The same for the player above, in years 7–10, when it has GoFreight FMS and AI | 27 in year 10 | 100 or more **(owner)** |
| Cash in months of fixed costs, years 1–4 | 4–8 | as today |
| The same, years 5–8 | 22–92 | 6–15 |
| The same, year 10 | about 135 | at most 24 **(owner)** |
| Games that go bankrupt in years 1–3 | about 1 in 10 (§12) | as today, within 2 points |
| Games that go bankrupt after year 3 | almost none | under 1 in 20 |
| The same for a player who expands as fast as cash allows | not measured | about 1 in 4, caught by a slump (§12). Provisional: the check has no such player yet |
| A company that never buys software | finishes | still finishes: under 1 in 10 bankrupt after year 3 (1 in 20 in the plan) **(owner)** |
| A company with the GoFreight suite | — | ends with a higher company value (§15) than the player that never buys software |
| The GoFreight suite's bill, as a share of the year's revenue | under 1% | at most about 20% **(owner)** |
| An agent's shipment, for a company with the GoFreight suite | earns its handling fee | still earns money after the software's prices |

The cash targets were agreed with the owner as "6–12 months in years 5–10". The trials below reach that in years 5–8; by year 10 the best they do without sinking games in the middle years is 19–27 months, so year 10 gets its own line. Yearly raises (§14, with M5) will close the rest. *M5 design, 2026-12-21:* trial runs showed raises can't (§8, Growth and raises), and the owner accepted that the late cash lines needn't be met; from M5 they are reported only. **(owner)**

The 20% is a limit on the price list, not a rule in the game: no bill is ever cut off, and the player never sees a cap. It keeps GoFreight from looking expensive. **(owner)**

**When targets pull apart** **(design call)**
- *Must pass before the round ships:* the first three years as today; both shipments-per-operator lines; the company that never buys software still finishes, under 1 in 10 of its games bankrupt after year 3; under 1 in 20 bankrupt after year 3 for the player above; an agent's shipment still earns money.
- *Tuned towards, and a miss is recorded with its number:* cash in years 5–8, then the bill's cap, then cash in year 10. The cap holds before the year-10 line does: what is left of the late surplus waits for raises. The trials met the cash lines at prices of 38–47% of revenue with today's effects; at the cap the effects are about half of today's, which hasn't been tried.
- *Reported only:* the player who expands as fast as cash allows.

**Not in this round**
- Yearly raises. They arrive with M5 Staff depth (#12), which gets its own balance pass. **(owner)**
- The Sales queue that passes 200 tasks late in a run (§19). M4's Pricing department changes it (#10).
- What upgrades do, and how they are laid out (#22). Their prices are retuned, below. *As built:* they weren't (As built, below).
- The events' numbers (§12), unless the check shows a slump no longer bites or sinks a careful company.
- The end-of-run story, illustrated icons and phone polish. They stay in M7 Balance & polish (#14).

**Anti-goals**
- **The first three years change.** They are where the game already works: thin, and risky for a beginner.
- **GoFreight reads as a tax.** Every price sits next to what the product does, and the whole suite's bill stays under the cap above.
- **The player has more to learn.** The one new idea is "per shipment".
- **The screen gets harder to read.** Twice the shipments means twice the task rows and twice the ships. If a laptop or a phone suffers, the build limits what is drawn, never what the rules count.

**Approaches**

*How the operator number becomes real:*
- **Twice as many shipments, each half the work and half the money.** Chosen. **(owner)** The whole company moves towards a real forwarder, which moves many more shipments than the game's and earns less on each; staffing decisions stay as they are. Tried: shipments per operator read 24 in year 1, 34 in year 3 and 57 in year 10.
- **Less Operations work per shipment only.** One operator is then enough for the first two years, so hiring for Operations stops being a decision, and the rest of the company stays far from real.

*How the late game stops running away.* Each was tried over 15 to 30 simulated games, by changing numbers from outside the rules; the build measures again with the real ones.
- **Pay less for owning both ends of a shipment.** No effect: cash in year 10 was 132 months, against 137.
- **Earn less on every shipment** (60% or 45% of today, with and without more starting cash). It sinks the early game: 6 to 14 of 15 games went bankrupt in the first three years.
- **Yearly raises of 8%**, for staff and for new hires alike. 11 of 30 games went bankrupt after year 3, most in years 4–6, and the survivors still ended with 51 months of costs in cash.
- **Rates that slide 5% a year.** 83 months in year 10, and nothing the player can do about it.
- **Upgrades that do 60% less.** No effect: 150 months, against 164.
- **Software priced near what it saves.** Chosen. With a price per shipment on each product ($120 on GoFreight FMS and RMS and $150 on AI, where a shipment earns about $1,030), cash was 5, 8, 15 and 27 months of costs in years 3, 5, 7 and 10, with 2 of 30 games bankrupt early and 1 later; at $150, $150 and $180 it was 4, 5, 11 and 19 months, with 2 early and 3 later. Those prices come to about 38% and 47% of what a shipment earns, which is why the effects are resized too (below).

*How software is priced:* per office (as built, §11) doesn't grow with the company; per person grows with headcount, but a seat is small next to a salary; **per shipment** takes a slice of every shipment at any size, costs a small company little, and matches the price to the saving. Chosen. **(owner)**

**Decisions**
- **Twice the shipments, half the size.** **(owner)** Everything that makes shipments doubles: new prospects, and the handling tasks agents send. Everything counted per shipment or per task halves: workloads, margins, local charges, handling fees and late fees. Each person holds twice as many open tasks, and what is counted in shipments doubles, such as the spreadsheet overhead's thresholds (§11). A company's staff, cash and score stay close to where they were (tried: the same staff and a little more cash); the check confirms it before anything else changes.
- **Software is priced per shipment.** **(owner)** Each product has a price per shipment, billed at each month end on the shipments delivered that month:
  - **An FMS and GoFreight AI** bill every shipment the company's offices handled, its own and its agents': the count behind the top bar's shipments per operator. A real office opens a file for an agent's shipment too.
  - **An RMS** bills the shipments the company sold. An agent's shipment was never quoted, so it pays no RMS price.
  - **An agent's handling fee** is tuned so its shipment still earns money after the FMS and AI prices.

  The trials billed all six products on every delivery, an RMS too, so they overstate an RMS's bill. Every vendor prices this way, each kind of product on the shipments named above. It replaces "per office per month" (§11):
  - Opening an office no longer adds to the software bill, so the Open office button shows only the rent.
  - The Money panel's Software row, and every monthly figure the Software screen shows, come from the last 30 days' deliveries, as the Payments received row already does. The Software screen shows both: the price per shipment, and what that comes to a month now. **(design call)**
  - The early-exit fee is half of the months left times the product's last monthly bill. The migration fee stays per office. Gravalith's yearly rise applies to its price per shipment. **(design call)**
- **A product's price follows what it saves.** A company with the whole GoFreight suite keeps a profit within a few points of the same company without it. What it gains is size: fewer people for the same shipments, and room to carry more. **(design call)**
- **GoFreight's big effect is on Operations.** FMS and AI together lift what an operator carries to the target of 100 or more, three to four times what it is without software. That is the owner's real-world figure and the number the top bar shows (§2: each product proves its value in the player's numbers). What the suite does for Sales and Accounting is sized so that its whole bill fits the cap. Rival products do less and cost less, by the same rule. **(design call)**
- **Upgrades: prices only.** Each is priced to pay back in about a year for a company of the size that can first afford it. **(design call)** *As built:* not done; the prices stay as they were (As built, below).
- **The balance check.** One command plays full games and prints every target above next to its measured value, with a pass or a miss: for the player above, for one that never buys software, and for one that expands as fast as cash allows. The targets live beside the balance numbers. It takes minutes, so it isn't part of `npm test`. **(builder: the command and the players)**
- **Every later milestone keeps the numbers in shape.** **(owner)** A milestone that adds or changes a rule or a number says in its design which targets it moves, runs the check, and records the result in its pull request, as each design already includes its first-time guidance (§16). The agent guide gets the rule.
- **Saved games carry on.** A game saved before this round keeps its open tasks and shipments at their old size until they finish; new requests use the new numbers. The game keeps only a count of deliveries a day, so billing an RMS needs a count of the sold ones beside it: the save format moves up one version, with its migration and fixtures, as the agent guide says. A save from before counts all its past deliveries as sold. **(design call)**
- **First-time guidance.** Nothing new appears on the screen. Any note or tour step that quotes a price or a number changed here is updated (§16). *As built:* no note or tour step quotes a number the round changed, so none changed. One thing is new on the screen: the "+N more tasks" line under a long task list (As built, below).

**Left to the builder**
- Every number, tuned against the targets with the check.
- How the doubling is done where two numbers could carry it, such as open tasks per person or minimum durations.
- What the map and the task lists draw when there are twice as many ships and tasks.
- The survival check for events (§12, `npm run simulate-events`) is measured again, and §12's figures updated.

**As built** *(M6.2)*

*The check, before and after.* `npm run balance` played 100 seeds in each of the five home cities for each of its three players: 1,500 full games, on Normal with events on. "Before" is the game before this round; "after" is the round's final numbers, with the margin 10% lower (below).

| Measure | Target | Kind | Before | After | Verdict |
|---|---|---|---|---|---|
| Shipments per operator a month, a player that never buys software (its worst year) | 20–50, years 1–10 | must | 11.6 | 24.0 | pass |
| The same, the player above in months with GoFreight FMS and AI (worst year) | 100 or more, years 7–10 | must | 25.8 | 104 | pass |
| Cash in months of fixed costs, years 1–4 (worst year) | 3–9 | must | 8.3 | 4.0 | pass |
| The same, years 5–8 (worst year) | 6–15 | aim | 96.5 | 39.7 | **miss** |
| The same, year 10 | at most 24 | aim | 140 | 57.4 | **miss** |
| Share of games bankrupt by the end of year 3 | as before, within 2 points: 0.08–0.12 | must | 0.100 | 0.114 | pass |
| Share bankrupt after year 3 | under 0.05 | must | 0.006 | 0.010 | pass |
| The same, for a player that never buys software | under 0.10 (0.05 in the plan) | must | 0.028 | 0.064 | pass |
| Company value on the last day, the player above minus the one that never buys software | above $0 | must | +$59.3M | +$54.3M | pass |
| The GoFreight suite's bill ÷ revenue | at most 0.20 | aim | 0.003 | 0.199 | pass |
| An agent's shipment: the lowest handling fee minus GoFreight FMS's and AI's prices | above $0 | must | — (priced per office) | +$23 | pass |
| Share bankrupt after year 3, a player that expands as fast as cash allows | about 0.25 | report | 0.006 | 0.020 | — |

The player above, year by year (the typical game):

| Year | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Shipments per operator a month, before | 11.6 | 15.5 | 16.4 | 18.2 | 19.7 | 23.2 | 25.7 | 26.6 | 27.1 | 27.3 |
| The same, after | 24.0 | 32.8 | 38.2 | 55.2 | 65.1 | 81.9 | 102.7 | 113.9 | 117.4 | 119.8 |
| Cash in months of fixed costs, before | 4.5 | 5.6 | 6.1 | 8.3 | 24.5 | 46.8 | 73.2 | 96.5 | 118.8 | 139.5 |
| The same, after | 4.0 | 5.7 | 5.6 | 6.3 | 13.9 | 21.1 | 30.5 | 39.7 | 48.7 | 57.4 |
| Software bill ÷ revenue, after | 0 | 0 | 0.07 | 0.12 | 0.12 | 0.20 | 0.20 | 0.20 | 0.20 | 0.20 |

*The first three years.*
- **Bankrupt by the end of year 3: 0.114, inside 0.08–0.12.** The doubling alone made the first three years safer: at the old $60,000 the share fell from 0.100 to about 0.05. Most likely twice as many shipments of half the size make income steadier, and quotes finish sooner; that wasn't measured. No number the plan allowed to change reaches those games, so the build first lowered the starting cash, which the plan had kept. Less cash brings the typical player back (0.082 at $40,000), but it adds a new way to lose: a cautious player that starts alone and hires only with cash to spare is bankrupt by month 6 in a quarter of games at $45,000 and three quarters at $40,000, where none were before. That is the anti-goal "the first three years change". **$50,000** has no such cliff and moved every player part of the way back, to 0.062.
- **The owner then lowered the margin per shipment by 10%**, to bring early bankruptcies back to about 1 in 10: a request now earns $360 + $54 a transit day before its jitter ($900 for a 10-day voyage, from $400 + $60 and $1,000). **(owner)** It makes years 2 and 3 thinner, not the first months: a cautious start is bankrupt by month 6 in 2 games of 100, as with the full margin. The check stores 0.10 again as the share "as before", the game before the round, and holds later milestones to it within 2 points. What it cost, all accepted by the owner:
  - The company that never buys software goes bankrupt after year 3 in 0.064 of games, over the plan's 1 in 20, so its line is now under 1 in 10. **(owner)** Singapore carries most of it (21 of its 32 late bankruptcies).
  - The cautious player that starts alone is bankrupt by year 3 in 0.38 of games, against 0.24 with the full margin.
  - Late cash and company value fall: 57.4 months of costs in year 10 against 67.4, and the typical company with the GoFreight suite is worth $70.1M on the last day against $90.1M.
  - GoFreight's prices were trimmed from $65, $65 and $85 to $61, $58 and $76, so the suite's bill stays under 20% of revenue (0.199). GoFreight FMS stays dearer than Gravalith's year-4 price of $60 (§11).

  Share of games bankrupt by month 6 · by year 1 · by year 3, 100 games a cell:

  | Player | Before the round, $60,000 | After, $60,000 | After, $50,000 | After, $45,000 | After, $40,000 | After, $50,000 and the margin 10% lower (built) |
  |---|---|---|---|---|---|---|
  | Hires as work comes in (the player above) | 0 · 0.05 · 0.13 | 0 · 0.01 · 0.07 | 0 · 0.03 · 0.09 | 0 · 0.04 · 0.10 | 0 · 0.04 · 0.11 | 0 · 0.04 · 0.15 |
  | Starts alone, hires only with cash to spare | 0 · 0.06 · 0.48 | 0 · 0.04 · 0.21 | 0.02 · 0.03 · 0.24 | 0.26 · 0.27 · 0.50 | 0.75 · 0.76 · 0.80 | 0.02 · 0.05 · 0.38 |
  | Expands as fast as cash allows | 0.01 · 0.22 · 0.46 | 0.01 · 0.08 · 0.41 | 0.04 · 0.13 · 0.40 | 0.05 · 0.23 · 0.54 | 0.08 · 0.21 · 0.53 | 0.04 · 0.22 · 0.65 |

*What missed, and why.*
- **Cash in years 5–8 and in year 10 (aims).** Both fell by more than half, from 96.5 to 39.7 and from 140 to 57.4 months, but neither can be met with the suite's bill at the 20% cap. In year 8 the typical company takes in $15.7M, pays $3.4M in salaries and $3.1M for software, and keeps $9.0M, 57% of revenue. Fifteen months of costs is less than one year's profit, and nothing takes the surplus back. The trials above met these lines only with software at 38–47% of revenue. They wait for yearly raises (M5) or a higher cap, as "When targets pull apart" planned.
- **The player that expands as fast as cash allows** reads 0.020 after year 3, not about 1 in 4: it goes bankrupt early instead (272 of 500 games by year 3), so the line says nothing about late slumps yet.

*Where the build departs from the plan above.*
- **Starting cash is $50,000**, not $60,000 (above).
- **The margin per shipment is 10% lower**, $360 + $54 a transit day, where the plan kept margins as they were (above). **(owner)**
- **Upgrade prices didn't change.** Priced by the payback rule for a company of the size the plan assumed (8 people an office, year-3 revenue), 13 of the 23 would cost more than 5 times what they do now: the website 22.5 times, the gift baskets 49 times ($123,000). That is out of a first-year company's reach, while the tutorial brings upgrades in on days 60–120 as small buys, and upgrade prices made no measurable difference to the cash lines. The owner chooses from two price lists in the round's pull request: the payback valued on revenue, and on profit.
- **GoFreight RMS adds 10 points of win chance**, not 5. The operator line's hardest year is year 7: GoFreight AI arrives in year 6, and the Ops staff hired before it stay. Only more shipments lift that year, and on a typical win chance of about 27% (a 45% salesperson at rough rates), 10 points is about 37% more quotes won. 12 points grew late companies so much that the largest save of the ten-year stress test went over its budget (§16, Saving).
- **GoFreight FMS cuts the work of every Ops task by 65%.** It is the lever that lifts shipments per operator; GoFreight AI still makes staff faster and halves the waits.
- **Gravalith costs more than GoFreight FMS from year 5** ($66 against $61 a shipment), because its price rises 10% a year. §11 names that rise as its weak spot; holding it under GoFreight for ten years would mean a start price of about $25 or no rise.
- **The handling fee is $160–$260**, $10 above half the old $300–$500, so an agent's shipment still earns money after GoFreight FMS's and AI's prices: $23 at the lowest fee, with the prices trimmed.

*What was left to the builder.*
- **The doubling is carried by open tasks per person.** Every capacity doubled, workloads halved, and minimum durations and deadlines stayed, so a booking still takes its 4 days.
- **Every monthly software figure on screen is an estimate:** a price times the shipments of the last 30 days. The Money panel, the Software screen, the confirm steps and the early-exit fee all use it; the bill itself counts the month's own shipments.
- **The screen at double volume.** A late company has twice the ships and tasks. Measured on a laptop with its processor slowed 4×, a company 8¾ years in with 751 ships at sea took 5.24 times as long per day as the same seed's game before the round. So the map draws at most 250 ships and a department column its 80 most urgent tasks, after which a day took 1.44 times as long. The day step was then made faster, because each finished quote used to search the whole customer list. Measured again the same way, a day now takes 1.30 times as long with the limits, and 4.77 times without the map's limit. The day step itself is now quicker than before the round; what is left is mostly the larger game, copied and read each day. What the rules count doesn't change: the "Ships at sea" tag, the column's task count and its late badge count everything (§16).
- **Saves** are format 6 (§16, Saving).
- **The survival check** for events was measured again; §12 has the figures.

## 15. Scoring and the end screen

**Final score = company value** **(owner)**:

```
company value = cash − outstanding loans
              + network       (each office ≈ what it would cost to set up again; each agent contract a little)
              + customer book (each customer ≈ one year of the profit they bring, weighted by their satisfaction)
```

The formula shape is a **(design call)**. The weights are builder tuning.

*M3:* software and upgrades don't add to company value; they pay back through profit (§11). **(design call, built)**

*M1:* company value = cash + network ($50,000 per office, $5,000 per agent) + customer book (what active customers paid over the last 360 days). Loans are planned (#54) and the satisfaction weighting with M4 Specialist departments & satisfaction (#10). *M2:* the same formula, now with every office and agent the player adds. Signing or opening costs exactly its network value, so it moves money from cash to network. The customer book counts customer invoices only, not local charges or handling fees. In Chinese, "Network" is 版圖 / 版图 **(owner)**.

**End-of-run screen:**
- The headline value with its breakdown, e.g. "Cash $2.1M + Network $1.4M + Customer book $4.7M = **$8.2M** · Normal". *Built.*
- **The final year's numbers** **(owner)**: the same figures as the yearly report (§14), titled "Your final year (year 10)". After a bankruptcy it shows "Your last full year". *Built,* with the Expansion row since M2 and the Software and Upgrades rows since M3.
- A short story of the run: offices opened, staff hired, events survived. *Planned (M7 Balance & polish, #14).*
- A **"Book a demo with GoFreight"** button linking to the existing demo page, with the line "Real forwarders run on GoFreight. See it for real." **(owner: book a demo; the owner approved the wording)** Plus "Play again".

**Bankruptcy screen:** the same breakdown, the year the company fell, and the same button with "See what would have kept you afloat." **(design call, built)**

**The end isn't abrupt** **(owner)**: when a run ends, the board freezes (the clock stops and nothing can be clicked) and a short scene plays over it, then cross-fades into the end screen.
- A **completed** run gets **fireworks** and "10 years in business!" for about 2.5 seconds. **(owner)**
- A **bankrupt** run gets a **"Closed" stamp** dropping onto the board for about 1.8 seconds, because fireworks would be wrong for a bankruptcy. **(builder)**
- Any click, tap or key **skips** straight to the end screen. With reduced motion turned on, the scene is static and the fade is short. Reloading a finished run goes straight to the end screen, without replaying the scene.

## 16. Screens and UI

**Main screen (laptop)** **(owner: layout; details builder)**:
- **Fixed height:** the screen fills the browser window. Each department's task list scrolls inside its column (its header and staff stay put) and the log inside its card, so a growing list never moves the page. **(owner)** *After issue #38:* each task list keeps room for at least one task card on a laptop, whose screen should scroll as little as it can, and two on a phone, which scrolls on most screens anyway; the laptop's log keeps about four lines, and the phone's Money and Log tabs the whole Money card. Where the window is too short for the board with that room, the screen grows to just the height it needs and the page scrolls, so every button and list can be reached; a 1280 × 800 laptop window still doesn't scroll for a company with one office. A finger on a list that has nothing left to scroll that way scrolls the page. While a dialog or sheet is open, the page behind it stays where it is, and closing it leaves it there. A guide bubble stays inside the window, over the edge of a target too big to leave room beside it. **(builder)**
- A **top bar** with cash, net cash flow per month, the in-game date ("Year X of 10 · Day N"), the speed buttons (pause / 1× / 3× / 5×), company win rate, shipments per operator per month, staff count, a **keyboard-shortcuts** button and a **settings gear**. **(owner)** *M3:* two buttons side by side, **Software** (key **W**) and **Upgrades** (key **U**), each opening its own dialog. Software lists the products by category, with each one's effect, weak spot, price, contract anniversary and renewal switch, and walks through a confirm step that shows every fee and the new net cash flow. Upgrades lists the company-wide items and the policies. **(owner, from the mockup review)**
- Below it are the **world map**, the office switcher (with two or more offices, §10), the **department columns** of the office on screen with staff and task queues, and a **side panel** with "Money this month" and the "What happened" log. Upgrades and loans join it in later milestones; agents and offices are handled on the map. **(owner)** *M3:* the layout comes from the owner's mockup review **(owner)**:
  - **Office upgrades:** a button at the right end of the office row above the departments, which now shows even with one office (without the arrows). It opens "{city} office upgrades" for the office on screen. On phone it sits at the top of the Offices tab. *After #48:* Shift+U opens it too. With two or more offices the window shows the board's office row under its header (every office by name, the one on screen highlighted, the previous / next arrows at its ends), and [ and ] work in it. A chip, an arrow or a key changes the office on screen in place, so the title and list follow and the board shows that office once it closes. No other dialog takes [ or ]. **(owner asked; builder)** The first version had only two arrows by the title, which didn't read as switching offices. **(owner)**
  - **Department upgrades:** an **Upgrades** button just left of Hire in the department header. It opens a popover on laptop and a bottom sheet on phone. *After the play-test:* Sales has items of its own too, so every header has the button; on laptop the popover opens under the button's right end, or under its left end where that would go past the screen's edge (Sales, the leftmost column). **(owner: the Sales upgrades; builder: the popover's side)** *After issue #26:* it opens under the button when the whole list fits there, otherwise above it, and where it fits on neither side it scrolls inside itself; it is placed again when the window is resized or the page scrolls. The edges it keeps inside are the screen's, not the window's: on a window wider than the screen, the screen sits in the middle and cuts off whatever leaves it. **(builder)**
  - **Buying never changes a dialog's height:** Buy turns into a same-size "Bought ✓" (or "Running" for a timed item, "All levels ✓" for a finished track). *After the play-test:* a track shows its whole row of levels, "I ● II ○ III ○", with each level's line (§11); every line keeps its size as levels are bought. On phone a track's price and Buy sit under its levels. **(owner: the level row; builder: the layout)**
  - **Tags** sit on their own line under the department header's tools row: "Spreadsheet overhead +N%" on every department of an office that has it, and "Cut-over −20% · N d left" on the departments a new product is cutting over. *M6:* "Carrier systems down · N d left" on every office's Operations during a cyberattack (§12). *After #48:* the overhead tag is a button with a "›" that opens Software, its tooltip saying any FMS ends it (§11); while Software is still hidden it stays a plain tag. **(builder)**
- **Hiring buttons** **(owner)**: each department header has its own **"Hire · $800"** button for the office on screen, right-aligned in the header's tools row, so it never moves when the owner moves in or out or when a late badge appears. Its tooltip is one line, e.g. "Post a job ad for Operations: 3 candidates (⇧ O, or H when you work here)". In Chinese the button reads 招募 · $800 / 招聘 · $800, and the tooltip names the department with the glossary's hiring verb and department name: **招募業務 / 招募 OP / 招募會計** and **招聘销售 / 招聘操作 / 招聘财务**, replacing M1's 為…招募 / 为…招聘. In M1 these buttons sat in a Hire card in the side panel. *M3:* the tools row holds the "N late" badge on the left and Upgrades then Hire on the right, with Hire rightmost and in the same place as before; it stays one line at 1280 px and 375 px. Work here moved out of it into the staff row, as its first item (§6). The tooltip's candidate count includes the recruiter's extra one. **(owner, from the mockup review)**
- Numbers that change constantly (cash, cash flow, date, win rate, shipments per operator, task progress) keep a fixed width, so the layout doesn't jitter as they tick. **(owner asked; builder)**
- **Resuming keeps your speed:** after any pause, resuming returns to the last speed the player chose (1× on a fresh load). While a pause reason holds the clock (a year-end report, the hiring dialog), the speed buttons are locked. **(owner)**

**Task cards** show the task's name, its due label (§5), and progress as "1.5 / 3" with a bar. Each employee chip shows how many of their capacity slots are in use (e.g. "3/4"). **(design call)** *M6.2:* a department column draws its 80 most urgent tasks, then one line, "+N more tasks", so a late game's long queues don't slow the screen. The column's task count and its late badge still count every task. The line appears only once a column holds more than 80 tasks, late in a run, and has no first-time note: it explains itself. **(builder)**

**Settings** sit **behind the gear** in the top bar, in a dialog **(owner)**: language, theme (follow the browser / light / dark), pause at each year end, and New game (asks to confirm first). *M3:* "Pause at each year end" is renamed **"Pause for big moments"** (重大時刻暫停 / 重大时刻暂停) **(owner)**, with the hint "Year-end reports, news cards, hiring and the software and upgrade screens pause the game." *M3.5:* the hint names the notes too: "Year-end reports, news cards, new-feature notes, hiring and the software and upgrade screens pause the game." **(owner, from the mockup review)** Settings gain a **Tutorial** checkbox with the hint "Shows the next new game around and brings in upgrades and software step by step. Turning it off shows everything now."; see First-time guidance below.

**Keyboard shortcuts** **(owner asked; bindings are builder, approved by the owner)**. Keys are physical keys, the same in every language, and they're ignored while typing in a form field or when combined with Ctrl / Cmd / Alt:

| Key | Action |
|---|---|
| Space | Pause or resume |
| 1 / 3 / 5 | 1× / 3× / 5× speed |
| S / O / A | Owner works in Sales / Operations / Accounting of the office on screen |
| Shift+S / Shift+O / Shift+A | Post a job ad for Sales / Operations / Accounting of the office on screen |
| H | Post a job ad for the office and department the owner works in |
| [ / ] | Previous / next office (M2) |
| W | Open the Software dialog (M3) |
| U | Open the company Upgrades dialog (M3) |
| Shift+U | Open the office upgrades of the office on screen (#48) |
| N | Open or close the news list (M6) |
| ? or / | Show the shortcut list |
| In the hiring dialog: 1 / 2 / 3 (4 with the recruiter, M3), R, Esc | Hire that slot's candidate, re-roll, close |
| In the year report: Enter, Space or Esc | Continue |
| In office upgrades: [ / ] | Previous / next office (*After #48*) |

Tab is left alone so it keeps moving keyboard focus. There's no key for expanding. **(owner)** While a dialog is open, only that dialog's keys work. Every button with a shortcut shows it in its **tooltip as "action (key)"**, with the key drawn as a small keycap, e.g. "Pause (Space)" or "3× speed (3)". **(owner)**

**Phone** **(owner)**: the top bar, map and a bottom tab bar stay fixed and the active tab scrolls. The tabs are **Offices | Money | Log** (辦公室 / 办公室). Offices holds the office switcher and the department **sub-tabs, one per department** ("Sales · 4 tasks · 1 late"), opening on the owner's department, because stacking all three columns was unplayable. **(owner asked; sub-tabs builder)** In M1 the tabs were Departments | Hiring | Money | Log; the Hire buttons moved into the department headers in M2. Taps replace hovers. On the small phone map, only the offices, the agents (with their names) and ports with a ship at sea are labeled.

**World map:** stylized continents, ports, office and agent pins, coverage by country or region, and **ships moving along real-ish sea routes**. During events, affected ships reroute or stop visibly. Clicking an office pin opens that office. **(owner: lively map; drawing approach is builder)** *M1:* an SVG map with 12 ports, the office and agent pins, and ships sailing at 750 km a day; hovering a ship shows its customer and route. *M6:* ships wait at closed canals and ports and sail the long way round; §12 says what the map shows during an event. The news ticker runs along the map card's top edge. In a laptop window under 1024 px wide, the map's view reaches a little higher so the ticker covers no port. **(builder)** *M6.2:* the map draws at most 250 ships. Past that, ships an event names come first, then ships an event holds, then a fixed pick of the rest that stays the same from day to day while the same ships are at sea. A ship that isn't drawn has no route line either. The "Ships at sea" tag still counts every ship. **(builder)**

*M2:* the map has **23 ports** (§10) and is where the player expands. **(owner, from the mockup review)**
- **Pins and ports are buttons.** Each has a hit area at least 32 px across, and opens with a click, a tap or Enter, never Space, because Space always pauses or resumes.
  - An **own-office pin** switches straight to that office. The office on screen has its label outlined in the accent color.
  - An **agent pin** or an **uncovered port** opens a small **pin popup**. Clicking the same pin again, clicking away from it or pressing Esc closes it. Where hit areas overlap, a click goes to the pin or port nearest to where it lands.
- **The pin popup** shows the city, one short line ("Not part of your network yet", 尚未納入版圖 / 尚未纳入版图, or "Agent: {name}. Handles your shipments here.") and up to two buttons, each on one line:
  - **Sign agent · $5,000**, in blue like agent pins. Its tooltip: "Handles your shipments to and from {city} for 25% of the profit, and sends you its own".
  - **Open office · $50,000**, in green like office pins, with "+$R / mo rent" on its own line. Its tooltip: "Your own staff win local customers and bill local charges".
  - A button the player can't afford is disabled, and the popup says "Not enough cash: you have $C."
  - The popup keeps the same size whatever it shows. After signing it stays open, and a same-height "Signed {name} ✓" line takes the Sign agent button's place. Opening an office closes it and switches the board to the new office.
  - It doesn't hold the clock.
- **Labels are placed automatically** so they never overlap; offices first, then agents, then plain ports. A crowded label may sit farther from its pin, with a thin dashed leader line back to it. **(owner)** On laptop every label shows.
- **The legend** shows "Your offices · N" and "Agents · M", with no region count. **(owner)**
- A port dot that a pin head covers is drawn on top of the pin, so it stays visible and tappable. **(builder)**
- **Phone map** **(owner)**: the map is drawn wider than the screen (1.6× its width in M2, about 220 px tall) in a strip that scrolls sideways; the page itself still never scrolls sideways. The strip centers on the office on screen, as far as the map's edges allow: at once on load, then smoothly when the office changes (at once with reduced motion). **(builder: the timing)** A label that doesn't fit near its pin is hidden; the pin stays tappable. On a landscape phone the map is capped in height and shows the whole world without scrolling. **(builder)** *M6:* the map is drawn 1.44× the screen's width at the same height, showing more sea above Europe, so the news ticker on the strip's top edge covers no port's pin. **(builder, for the owner to check at the play-test)**
- **On phone the popup is a bottom sheet** **(owner)** that slides up below the map, so the map stays visible and its pins stay tappable. Its content is centered, and a backdrop tap, Esc or its close button closes it. On laptop the popup stays anchored to the pin.

**Hiring screen:** shows the rolled candidates side by side in fixed slots with their stats and salary, plus Hire and Re-roll buttons (§8). Potential is added in M5 Staff depth (#12; §8, Growth and raises). **(owner: gacha-style review)** *M3:* with the Recruiter partnership a roll fills a **fourth slot** (key 4). The recruiter and the job board account are offered under the candidates. **(owner, from the mockup review)** *M5:* on each card the stats' dots and the stars start at one shared edge, after the longest label, and each value ends at the card's right edge; on a phone each label sits on its own line, the dots under it from the left and the value at the right. **(owner, 2026-12-22)**

**Auto-pause** on Easy and Normal for important moments: event warnings, loan warnings, a customer about to leave, the end of a year, and the hiring screen. **(design call)** The player can switch it off. **On Hardcore the clock never pauses on its own** (§13). **(owner)** *M1:* the clock pauses at each year end (with the yearly report) and holds while the hiring dialog is open, both controlled by the "Pause at each year end" setting (on by default). Bankruptcy and the end of the run always stop the clock. The other moments come with their features. *M6:* an event card pauses the game the way a launch card does (§12).

*M3:* the setting is now "Pause for big moments" (above). With it on, launch cards pause the game too, and the Software, Upgrades and Office upgrades dialogs hold the clock while open, like hiring **(builder: "like hiring" read from the owner's words)**. With it off, cards still pop up and nothing holds the clock. **Launch cards** show the product, its effect and its price, with **Later** (or Esc) and **See software**, which opens the Software dialog. Only one dialog shows at a time: a card waits for an open dialog, and a year report waits for the card. *M3.5:* each also waits for an open popover (a department's upgrades, the "+N" staff list or a map pin's popup) and shows as soon as it closes; what holds the clock doesn't change. The Esc that closes a popover doesn't also put away the card it lets through. While a card, note or year report waits behind a popover with its pause stopping the clock, the banner still says why the game is paused, the speed keys and buttons stay off, and the banner's Resume closes the popover instead of playing on, so what waited shows with the clock still stopped; Space does the same over a map pin's popup, and does nothing while an upgrades list or a "+N" staff list is open, because those hold the game's keys. **(builder)**

### First-time guidance

*M3.5:* built ([#24](https://github.com/carpusherw/ff-tycoon/issues/24)). Designed with the owner on 2026-12-10; the look and the words come from the owner's mockup review the same day ([`docs/mockups/m3.5-guidance.html`](../../mockups/m3.5-guidance.html)). The reveal days live in `src/rules/balance.ts` (`B.guidance`).

**Why:** by Milestone 3 the main screen shows everything at once, and a first-time player has no help beyond button tooltips. M4 adds more departments, so guidance is built first; later milestones then only add their own notes. **(owner)**

**Who it's for:** a forwarder (§1). They know what a quote, a shipment and an agent are, and the map, "Money this month" and the "What happened" log read fine to them. What they don't know is **how to run the departments** and **the game's controls**: speed and shortcut keys. **(owner)** So guidance teaches the screen and never explains the freight business.

**Goals**
- A first-time player gets through the first minutes knowing where work arrives, how to move the owner, how to hire, and how to run the clock.
- The screen starts smaller and grows as the player gets used to it.
- A returning player loses no more than one click to it.

**Non-goals**
- Explaining freight terms.
- One-time tip cards for moments such as the first late task or the first payroll. The owner chose pointing bubbles and hidden parts instead (see Approaches). **(owner)**
- A handbook page or a slideshow before play.
- Replaying the tour in the middle of a run. Its lines are written for day 0 ("You're the only employee for now"). It may come later if players ask.
- Writing the guidance for M4 and later features now. Each later milestone writes its own (see "Later milestones" below).

**Anti-goals**
- **A player gets stuck in it.** Every bubble can be skipped or closed with one key or one click.
- **A hidden part the player needs right now.** Nothing the log or a tag talks about may be out of reach (see the overhead rule below).
- **It reads like an ad.** No bubble names GoFreight or any product; the Software note says "a freight management system".
- **It nags.** Each bubble shows once per run.

#### Approaches

1. **Bubbles that point at the real screen** (a guided opening). It shows where things are, which is exactly what the player is missing. It costs the most to build, because a bubble must follow its button on both the laptop and the phone layout.
2. **One-time tip cards** when something first happens, reusing the news card. Cheap, but a card that says "click Work here" without showing where is weak for the department problem.
3. **Hide parts until they matter.** A calmer first screen; it changes the tests and what old saves must do.

**The owner picked 1 and 3 together**, and dropped 2. **(owner)**

For *when* a hidden part appears, a trigger from play ("a department first falls behind") was tried and dropped. In 600 simulated first years, a player who never moves had a late task by day 21 (median), while one who moves and hires had none in year 1 in 94% of runs, so the same button would appear anywhere from week 3 to never. **Fixed days** give every player the same pace. **(owner)**

#### The guided opening

A new game with the tutorial on (see "Who gets it") opens paused on day 0 with a series of **six bubbles**. Each bubble points at one part of the real screen, which is outlined while the rest dims.

| # | Points at | Says (English) |
|---|---|---|
| 1 | The map, with the starter agents' pins outlined | "This is your network. The blue pins are your {n} starter agents, so you can already ship to and from their countries. Later, click any port to sign an agent or open an office." |
| 2 | The three department columns | "Every shipment moves through your departments as tasks: the quote in Sales, the booking and arrival in Operations, the invoice in Accounting. Staff pick tasks up on their own." |
| 3 | The owner's chip and a Work here button (on a phone: the owner's chip and the Operations and Accounting sub-tabs, where Work here is) | "You're the only employee for now. You work in one department at a time, and tasks in the others wait. A quote that waits too long is lost, and other late tasks cost a fee. Move with Work here, or press S, O or A." |
| 4 | A Hire button | "When a department can't keep up, hire. A job ad costs $800 and brings 3 candidates." |
| 5 | The keyboard-shortcuts button | "Most buttons have a key. Hover a button to see it, or press ? for the whole list." |
| 6 | The speed buttons | "The clock is paused. Press Space or 1× to start. A day takes one second; 3× and 5× go faster, and Space pauses again." |

- **The map comes first, and says the game starts with agents.** **(owner)** The count comes from the game ({n} is 2 on Normal, §10), and the prices and the candidate count come from the balance numbers.
- **Steps 1–5 move with Next and Back**; the screen behind them can't be clicked. The owner starts in Sales, where the first quotes arrive, and a player who tried Work here during the tour would start the run in the wrong department, so nothing is changed by the tour. **(design call)**
- **Step 6 ends the tour by doing:** the speed buttons and the speed keys work, and starting the clock closes the bubble. The bubble's own button reads "Start" and does the same. This is why the clock step is last. **(design call)**
- **Skip tutorial** is on every bubble. It closes the tour and leaves the game paused on day 0. It skips the opening only: the hidden parts below still appear on their days. **(design call)**
- **Keys:** Enter or → for Next, and on step 6 they start the clock like Start; ← for Back, Esc for Skip tutorial. Enter on a focused Back or Skip tutorial presses that button instead. The game's own shortcuts are off during the tour, except Space, 1, 3 and 5 on step 6, which start the clock.
- **The tour always holds the clock**, whatever "Pause for big moments" says, because the player chose it by leaving the tutorial on. **(design call)**
- **Phone layout:** the tour switches to the tab and department sub-tab that hold what it points at. **Touch-only devices**, which have no shortcuts button (whatever their width): the wording says "tap" and leaves out keys, and step 5 is left out, so the tour has five steps. **(builder)**
  - Step 3 outlines the owner's chip and the Operations and Accounting sub-tabs, with the arrow on the chip. **(owner, from the mockup review)**
  - On step 1 the map strip scrolls so the office and the starter agents' pins are all in view when they fit, then goes back to centering the office after step 1. **(builder)**
  - A bubble never outlines a pin scrolled out of the strip, even partly. **(builder)**
  - When no scroll position shows the office and every starter agent's pin, step 1 shows the whole map fitted to the strip's width instead, so every pin is in view. The strip keeps its height, with the map in its middle on the sea; the pins are drawn bigger on the smaller map so they and their labels stay readable. After step 1 the strip goes back to its close view, centred on the office, without a glide. **(owner, decided on 2026-12-10 after play-testing)**
- **Reloading mid-tour** starts the tour again from step 1. **(builder)**
- Each bubble is a dialog for screen readers and keyboard users: focus moves into it and stays there, and it follows the color tokens, both themes and the reduced-motion setting.
- **The look** **(owner, from the mockup review)**: the bubble has an arrow and a step count ("Step 3 of 6", 第 3 步，共 6 步); what it points at is outlined, and the rest of the screen fades toward the page background. On a phone it's the same anchored bubble with an arrow, not a card docked to the screen's edge. It sits on the side with the most room and never covers what it points at **(builder)**.
- The final words, including the touch-only wording, live in the game's language files (`src/i18n/`) in all three languages; the mockup's copy table was their source. Step 1 in Chinese uses the owner's sentence: 所以你現在就能處理往返他們國家的貨 / 所以你现在就能处理往返他们国家的货. **(owner)**

#### Parts that start hidden

In a game with the tutorial on, **Software and all three kinds of upgrades start hidden** **(owner)** and appear in a fixed order on fixed days **(owner)**:

| Day | What appears | The note says |
|---|---|---|
| 60 (end of month 2) | The **Upgrades** button in every department header, and the hiring dialog's two offers (the recruiter and the job board account) | "New: department upgrades. Small buys that make one department faster or cheaper. Each department has its own list." |
| 90 (end of month 3) | The **Office upgrades** button | "New: office upgrades. Equipment and marketing for everyone in this office." |
| 120 (end of month 4) | The company **Upgrades** button (U) | "New: company upgrades and policies. A policy has no price, but trades one thing for another." |
| 360 (end of year 1) | The **Software** button (W) | "New: Software. A freight management system keeps paperwork from slowing you down as you grow." |

- **The order runs small to big:** a department item is the simplest buy, an office item works the same way for everyone in the office, and company policies with their trade-offs are the hardest to judge. Software comes last because spreadsheet overhead rarely shows in year 1 (§11). **(owner)**
- *M6:* the news ticker joins them on day 150, with its own note (§12).
- **Pace:** at 1× a month is 30 real seconds, so the three upgrade buttons arrive after about 1, 1½ and 2 minutes of play, and Software after 6.
- **The overhead rule:** if any office shows the "Spreadsheet overhead" tag before day 360, Software appears that day, so the log never tells the player about "an FMS" they can't buy. **(design call)** As built, the department headers draw the tag from the next day's overhead, so Software appears at the end of the first day on which that overhead is noticeable for any office: the day before the log's overhead line. **(builder)**
- **How a part arrives:** the day's month-end finishes, then a bubble points at the new button with the note and one button, **Got it** (Enter or Esc). It behaves like a launch card (above) and shares its queue: with "Pause for big moments" on it pauses the game, with it off it shows without pausing, it waits its turn behind any open dialog or popover, and on day 360 the year report waits for it. **(design call)**
  - A note shows only its text and Got it. "New" (新功能) is the note's name for screen readers and the dot's hidden text, not a visible label. **(owner, from the mockup review)**
  - The department-upgrades note outlines only the one Upgrades button it points at: the Sales header's on a laptop, and the department on screen on a phone. All three department headers get the button and the dot. **(builder)**
  - On a phone, a note whose button is on another tab switches to that tab first (the Offices tab for office upgrades). **(builder)**
- **A "new" dot** sits on a button that has just appeared until the player opens it once. **(design call)** The dot is red, the late badge's color, and sits at the far right of the tools row, so it's never next to the late badge at the left. **(owner, from the mockup review)** There's one dot per part: opening any department's Upgrades clears the dot on all three. **(builder)**
- **While a part is hidden:** its button isn't drawn, its key (W, U or Shift+U) does nothing, and the shortcut list leaves its row out. A hidden upgrade or product can't be bought by any other route. The department header keeps Hire in the same place, and the office row shows only once it has something to show (two offices, or the Office upgrades button). **(builder)**
- **The hiring dialog's offers** appear with the department upgrades because they are bought the same way, one small item at a time. Until then a roll has 3 slots and no offers row. **(design call)**
- **A launch card's "See software" button** shows Software if it's still hidden. Nothing in M3 needs this, since GoFreight FMS launches in year 3, but Easy mode (M6.5) launches GoFreight from the start.
- Which parts have appeared is part of the run and is saved with it.

#### Who gets it

- **Settings** gain a **Tutorial** switch. **(design call)**
  - It decides how the *next* new game starts.
  - It starts **on** for a browser that has never played. A browser that already holds anything from the game when M3.5 first loads (a save, a backup or stored settings) starts with it **off**. Some earlier players leave no trace and will look new; they can untick it on the setup screen.
  - *As built:* "never played" means the settings, the save and the backup are all known to be absent. The first load stores only that choice, so the language keeps following the browser until the player picks one. A browser whose storage can't be read counts as played (tutorial off), so it isn't held on day 0 by a tour it can't save as done. **(builder)**
  - Switching it **off** during a run makes every hidden part appear at once, without notes or dots; notes still waiting go, launch cards stay. Switching it back **on** during a run hides nothing again.
  - During a run, Settings shows it ticked whenever that run still has hidden parts, even if the setting was unticked on the setup screen before continuing a guided save, so unticking it shows everything as its hint says. Otherwise it shows the stored setting. The setup screen's checkbox still means the next new game. **(builder)** Settings can't be opened during the tour; Skip tutorial is the way out of it.
  - In Settings it's a checkbox, after "Pause for big moments", with the hint quoted above. **(owner, from the mockup review)**
- **The setup screen** shows the same switch as a checkbox above the city list, "Show me around (tutorial)", so a returning player can turn it off before starting. **(design call)** It sits above the "Pick the city" line. **(owner, from the mockup review)**
- **Once a player has finished year 1 with the tutorial on**, the switch turns itself off for the next new game, since they have seen every part appear. They can tick it again. **(design call)** It happens when a run with guidance passes day 360 while the clock runs, and it changes only the setting, never the running game: that run's Software note still shows. **(builder)**
- **Old saves** (format 3 and earlier) open with every part visible and no tour. **(design call)** *M3.5* is save format 4 (see Saving).

#### Later milestones

**Every later milestone includes guidance for what it adds.** **(owner)** Its design says, for each new part of the screen and each new mechanic:
- whether it starts hidden, and when it appears: a fixed day, or a moment in play;
- the note that introduces it, and what the note points at.

For example, in M4 the moment the player can first open a specialist department gets a note that points at where to do it. The details belong to M4's design.

So M3.5 builds the notes to be reused: a note is what it points at, its text and when it shows, and "when" can be a day or a moment in play. M3.5 itself uses days and the overhead rule. Adding a note in a later milestone should need no new machinery. With the Tutorial switch off, no note shows and nothing new starts hidden.

#### Words

New player-facing words, confirmed at the owner's mockup review **(owner)**: Tutorial 新手教學 / 新手教程, Skip tutorial 跳過教學 / 跳过教程, Next 下一步, Back 上一步, Start 開始 / 开始, Got it 知道了, New 新功能, and the setup checkbox's "Show me around (tutorial)" 帶我認識一下（新手教學） / 带我熟悉一下（新手教程）. They're in the glossary (`docs/i18n/zh-glossary.md`) with where the game uses each.

#### Left to the builder

*M3.5:* the owner reviewed the bubble's look in the mockup (above). The rest, as built:
- **The run's guidance is saved with it:** whether the tour is still to take, which parts have appeared, and which still carry the dot. A game with the tutorial off has none. The tour's step isn't saved, which is why a reload starts the tour again.
- **Notes are data:** each is what it points at, its text and when it shows (a day or a moment in play). A hidden part can't be bought, by any route, because the game's rules check it, not only the screen.
- **One queue:** a note is due after the day's month end, year report and year-end pause are worked out, and it joins the launch cards' queue, so on day 360 the year report waits for the Software note.
- **Tests:** the existing tests start their games with the tutorial off; the tutorial has its own unit and end-to-end tests.
- Save format 4: a migration from 3, new fixtures, and the same 1,500,000-character budget (see Saving).

### Saving **(owner: no lost progress; details builder)**
- **One save slot**, autosaved to `localStorage`: at every month change, when the player pauses, and when the tab is hidden or closed. The setup screen offers Continue, or a city to start a new run. **(design call)** If storage isn't available, the game still runs and just doesn't save.
- **Saves stay small.** Finished shipments and history older than **360 days** (the longest window anything reads) are pruned at each month end and on load, and money received and shipments delivered are kept as one total per day (M2). This changes no score or report number. A full 10-year save stays under a budget of **1,500,000 characters** **(owner, M2; it was 500,000 in M1)** (*M5:* 1,750,000 on the uncompressed text, below), checked by a test, even with every region covered and four offices. Browsers keep about 5.2M characters per site, so this leaves room for the backup copy. This fixed an owner-found bug where a late-game save outgrew storage and the game quietly resumed years earlier. *After issue #50:* every save stores a pruned copy, what a reload would hold, so a save made between month ends (a pause, a dialog, a hidden tab) no longer carries every quote lost and shipment finished since the last month end; the game in memory isn't changed by saving. **(builder)**
- **The stored save is compressed** (#50). The save's text is deflated and written about 15 bits to a character, behind a first character that no JSON text starts with; a save stored as plain text before #50 still loads, and a compressed save that doesn't read back whole is treated like any unreadable save: copied to the backup slot as stored, and the player is told. The size budget above stays on the plain text; the stored save has its own limit, in the same test. Measured for #50 on a company of about 300 people with thousands of open quotes: 9.5 million characters in memory mid-month, 3.3 million once pruned, and about 210,000 stored, where it had outgrown the browser's 5.2 million. The format is described in `src/app/compress.ts` and tested beside it and in `persistence.test.ts`. **(builder)**
- **Saves never fail silently.** Whenever a save can't be written, a warning appears ("Couldn't save your progress — storage is full or blocked.") and clears after the next successful save; the end screen says so too. **(owner)**
- **Old saves keep loading.** Each save carries a format version. On load it goes through a **migration chain** that upgrades it step by step to the current version, then it's checked. A set of real saves from each released version is kept as **frozen test fixtures** that must still load and play; a format change adds a new version, a migration step and new fixtures, and never edits old ones. **(owner)** *M2* is format version 2: an M1 save loads into it and plays on, and its agents get names. *M3* is format version 3: it stores each subscription and upgrade with its days, and the effects are worked out again on load. An M2 save loads with no software, the "While you were away" card and the 90-day overhead ramp (§11). The size budget stays at 1,500,000 characters; the test's big company buys GoFreight and every upgrade except the three that bring more customers (website, trade show, marketing) **(builder)**. *M3.5* is format version 4: it stores the run's guidance (First-time guidance, above). An M3 save loads with every part visible and no tour, and a save that claims a tour still to take after day 0 isn't accepted. *M6* is format version 5: it stores the run's market events and each disturbed ship's voyage (§12). An M3.5 save loads with the schedule a new game with its seed would have, starting at least 30 days on, and with the news ticker showing; its ships land on the days they were going to. The size budget stays at 1,500,000 characters, and in a stress run with events on a day still steps in under 20 ms. **(builder)** *M6.2* is format version 6: it keeps a count of the shipments sold each day beside the deliveries, since an RMS bills only those (§14, Balance). An M6 save loads with its staff's capacity doubled, and the candidates' of an open job ad, while its open tasks and shipments keep their old size; its past deliveries all count as sold. The save also stores its shipments, tasks and customers as rows under one header instead of one object each, which brings it to about 57% of the old size: at twice the shipments, a ten-year save had reached 1.65–1.70 million characters. The game in memory doesn't change. In the stress run the largest save is now about 1.32 million characters. **(builder)** *M5* is format version 7: each employee stores their potential, the stars they earned, the days they worked, the day of their last star, the salary they were hired at and the stars a raise has already paid for, and each yearly report stores its raises (§8, Growth and raises). An M6.2 save loads with every hire given a potential from their id, no star earned and no day worked, their salary as what they were hired at, and the first raise at the next year end; candidates of an open job ad get their potential the same way, and the old yearly reports have no raises. The test's limit on the save's uncompressed text goes to 1,750,000 characters, since the stored save is compressed (#50); the stored save's own limit is unchanged. **(builder)**
- **Nothing is overwritten without a backup.** A save that can't be loaded is copied to a **backup** slot, and the setup screen says so in one plain line. If even the backup can't be written, starting a new game asks to confirm first. **(owner)**
- **Confirm before replacing a run.** Starting a new game over a saved run (from the setup screen or settings) asks first ("Your current run (Year 3, Day 120) will be replaced") and keeps the old run in the backup slot. **(owner)** A "Restore backup" button is a future idea (§18).

## 17. Left to the builder

- All balance numbers: starting fund, salaries and raises, prices, workloads, minimum durations, deadlines, speed and capacity ranges, factors, growth curves, event probabilities, starter agent counts and the score weights. M1's values are in `src/rules/balance.ts`; a first round of tuning was M6.2 Balance round 1 (#42; §14, Balance), and the last is M7 Balance & polish (#14).
- Visual style, the art for the map and ships, fonts and colors, in both light and dark themes (keeping it readable and professional for a business audience). Chosen by the owner in M1: see the visual style doc.
- The numbers for every software product and upgrade, and how several effects on one lever combine (§11). M3's choices are in §11 and `balance.ts`.
- Map drawing approach and map data. M1 uses SVG with hand-drawn coastlines.
- The list of starting cities, ports, sea lanes, and the coverage countries and regions.
- Names of fictional customers, candidates and rival vendors.
- Candidate count per roll (3 in M1), rarity tiers (if any), and re-roll cost.
- Build tooling and tests. M1 uses Vite, Vitest and Playwright, deployed to GitHub Pages by GitHub Actions.
- Sound (optional).

## 18. Ideas parked for later

- Endless mode unlocked after the first run.
- A "challenge of the week" with a shared event sequence, for fair comparisons.
- Passing the score and the player's choices to the demo booking.
- Hosting on gofreight.com.
- A Documentation department. It was rejected for now because splitting it out of Ops adds work without benefit (§6).
- Ad-hoc one-off partners for uncovered countries, with worse margins and more delays (§10).
- More Hardcore rules (§13).
- Rotating upgrade offers: a few limited-time offers each month that disappear if skipped, such as a radio campaign or a discounted trade show (from the M3 brainstorm). The owner left them out of M6 on 2026-12-15. **(owner)**
- A "Restore backup" button for the backup save slot (§16). **(owner)**
- Ending an agent contract (§10). The owner left it out of M2. **(owner)**
- Staff training, promotions, salary negotiation and people quitting. The owner left them out of M5: each adds a screen or a decision (§8, Growth and raises). **(owner)**
- A cost that grows with profit, such as a year-end bonus, to take back a rich company's late surplus. Yearly raises can't do it (§8, Growth and raises).

## 19. Milestones

The game is built in playable steps. Each milestone has its own plan under `docs/superpowers/plans/`.

### Milestone 1: playable core — shipped 2026-11-05

Plan: [`2026-11-04-m1-playable-core.md`](../plans/2026-11-04-m1-playable-core.md). One office plays a full 10-year run through Sales → Ops → Accounting with starter agents, ships on a world map, gacha hiring, salaries, cash flow, bankruptcy, the company-value end screen with "Book a demo", three languages, light and dark themes, browser saves and GitHub Pages hosting.

**Changed after the owner's play-test** (all recorded above as **(owner)** decisions; the plan's original numbers, such as a 290 ms day, are superseded):
- Pace: 1 s per in-game day, with a new 5× speed (§4); resuming keeps your speed (§16).
- Due labels "due in N d" / "due soon" / "overdue" and the per-department "N late" badge (§5).
- "Work here" in each department (§6).
- Staff chips in two lines with "+N", and a stats card for every employee including the owner (§8).
- Hiring several candidates from one roll, in fixed slots, with the dialog staying open (§8).
- The yearly report with hiring costs, where profit equals the change in cash (§14), and the final year on the end screen (§15).
- The end-of-run fireworks or "Closed" stamp (§15).
- Keyboard shortcuts with keycap tooltips, settings behind a gear, the fixed-height laptop layout and phone department sub-tabs (§16).
- Plain "$" in every language and researched forwarder wording in Chinese (§3).
- Saves: pruning, a size budget, the migration chain with frozen fixtures, backups, a confirm before replacing a run, and a warning whenever a save fails (§16).

### Milestone 2: expansion — built 2026-11-06, play-tested 2026-11-27

Plan: [`2026-11-05-m2-expansion.md`](../plans/2026-11-05-m2-expansion.md). Scope issue: [#9](https://github.com/carpusherw/ff-tycoon/issues/9). The player signs named agents and opens offices from the map, across 23 ports. Agents send handling tasks, each office sells for itself, and an office at the far end bills local charges. The player switches between offices and moves the owner among them, and the switcher flags late or empty offices. M1 saves load as save format 2.

**Decided by the owner** (recorded above as **(owner)** decisions, made on the plan, at a mockup review and during the build):
- Prices: $5,000 per agent, $50,000 per office plus rent by country (§10).
- 11 new ports, for 23 in total (§10).
- Each office's new customers grow with the square root of its lanes (§10).
- Agent handling tasks: about one per agent every 12 days, $300–$500, only to offices with Ops staff (§10).
- Expanding happens on the map: pin popups instead of an Expand dialog, a bottom sheet on phone (§16).
- Hire buttons in each department header, with the Chinese hire copy 招募業務 / 招募 OP / 招募會計 and 招聘销售 / 招聘操作 / 招聘财务; the side panel is Money and Log again; phone tabs Offices | Money | Log (§16).
- Keys: [ and ] switch offices, and S / O / A and Shift+S / O / A act on the office on screen (§16).
- The phone map is 1.6× the screen's width and scrolls sideways (§16).
- Pins and ports open with Enter, a click or a tap, never Space, which always pauses (the owner's M1 rule, §16).
- The save budget went up from 500,000 to 1,500,000 characters: with a full network, a 10-year save still reaches about 1,000,000 after trimming its history (§16).
- Chinese: "network" is 版圖 / 版图 and "not covered" is 尚未納入版圖 / 尚未纳入版图 (§3's glossary).
- Ending agent contracts was left for later (§18).

**Builder choices, accepted at the owner's play-test:**
- A new office counts for the rest of the network only once someone works there (§10).
- "No staff yet" shows on any empty office, including the home office after the owner leaves it.
- An agent in a region where the player also has an office has no pin of its own, so the map doesn't show it, though it keeps sending handling tasks (§10).
- In a Taipei game, part of the Taipei pin opens Shanghai, whose port sits right under it; every port can still be reached (§16).
- The "sent you a shipment to handle" log line comes about twice a day with a full network, and may crowd the log.

**How it was built:** the map work and the final tests were each split into two steps so they could run alongside the rest; nothing changed for the player. The owner play-tested it and found no big issues, so nothing changed after the play-test.

### Milestone 3: software and GoFreight — built 2026-12-04, play-tested 2026-12-10

Plan: [`2026-11-27-m3-software.md`](../plans/2026-11-27-m3-software.md). Scope issue: [#11](https://github.com/carpusherw/ff-tycoon/issues/11). The player subscribes to software from a rival lineup, and GoFreight FMS, RMS and AI launch mid-run with a news card. A company without an FMS slows down as it grows and starts losing paperwork. Switching vendors costs fees and a cut-over. 23 upgrades and policies trade money for speed, customers or lower costs. Software and upgrade costs show in the Money panel, the yearly report and the end screen, never in company value. M2 saves load as save format 3.

**Decided by the owner** (recorded above as **(owner)** decisions, made in the brainstorm on 2026-11-27 and at the mockup review on 2026-12-04):
- One shared effects list for software, upgrades, policies and temporary states, ready for M4's satisfaction and M6's events (§11).
- Software is a monthly subscription; only one FMS and one RMS at a time (§11).
- GoFreight arrives later: FMS in year 3, RMS in year 4, AI in year 6, and from the start on Easy. Each launch gets a card in one of four forms (§11).
- Growing without an FMS costs spreadsheet overhead and lost paperwork, and keyboard shortcuts stay free for everyone (§11).
- Switching costs: contracts, early exit, paying twice, migration and cut-over, with GoFreight on the same terms as every rival (§11).
- Upgrades are ROI decisions, and the 19-item list was accepted for play (§11).
- Rival names are checked against real companies and renamed where one comes close; they became Kludgeport 2003, Gravalith Suite and Mothbinder (§11).
- Layout: Software (W) and Upgrades (U) as two top-bar buttons; Office upgrades in the office row; a department Upgrades button next to Hire; buying never changes a dialog's height (§16).
- Work here moves into the staff row as its first item, and the overhead tag stays on the department headers (§6, §16).
- "Pause at each year end" becomes "Pause for big moments", covering launch cards; with it off, cards pop up without pausing (§16).
- Chinese: 合約週年日 / 合同周年日, 運價管理系統 / 运价管理系统, 維護試算表的隱形成本 / 维护电子表格的隐性成本, 文件遺失 / 文件丢失, 每票毛利, 每票利潤 / 每票利润 (§3's glossary).

**Builder choices, accepted at the owner's play-test:**
- Only won shipments that aren't done yet count as active for spreadsheet overhead; a quote doesn't (§11).
- Overhead starts at 30 active shipments and reaches +30% at 120, not 10 and 60: with the lower numbers, a careful player who never buys software went bankrupt (§11).
- The save-size test's big company leaves out the three upgrades that bring more customers. With unlimited cash they grew it to about 4,500 customers and 471 staff, which no real player can afford. A real player who buys them over and over could still pass the 1,500,000 budget; trimming idle customers or a smaller save would fix that (§16).
- The Software, Upgrades and Office upgrades dialogs hold the clock only while "Pause for big moments" is on, like hiring (§16).
- The stats card keeps the person's own win rate and adds the win chance quotes actually use, with its breakdown (§8).
- A Kludgeport outage shows only in the log, with no tag on the department header (§11).
- The yearly report's salaries row is a plain "Salaries", without "(+10% overtime)" (§14).
- On a phone, the software screen's total ("Software: $39,100 / mo for 23 offices ($1,700 per office)") wraps to two lines with 23 offices in English. Every price and money row stays on one line.
- Policies cost what they trade:
  - Discount pricing and the FMS + RMS combo change a shipment's profit at the moment its quote is decided, together with the win chance, so switching Discount pricing on just before a quote can't give the bonus without the cut.
  - Overtime's extra salary is charged for the days it was on that month, so switching it off before month end doesn't avoid it.
  - The Money panel's salaries line shows exactly what the next payroll takes, and hiring shows each candidate's salary as payroll charges it (§11, §14).

**Changed after the owner's play-test:**
- Launch cards no longer say the clock is paused (§16).
- A button's tooltip no longer opens when a dialog closes and gives focus back to it; it opens on focus only when the player tabs there (§16).
- Every Money panel line stays on one line with a huge fortune, and its numbers use the body font (§14, §16).
- Four Sales upgrades, bought in the Sales header: quote templates, headsets, a shared sales inbox and Sales training (§11, §16).
- Upgrade tracks show their whole row of levels (§11, §16).

**Left for later:**
- Prices feel too cheap, and late in a run demand growth overloads Sales with hundreds of open tasks: [M7 Balance & polish, #14](https://github.com/carpusherw/ff-tycoon/issues/14).
- A real talent tree for upgrades: [#22](https://github.com/carpusherw/ff-tycoon/issues/22).

**How it was built:** the rules were built in two lanes side by side, while a third lane checked the rival names and made the mockup. After the owner's mockup review, the screens were built in three parts split by screen area. Each step had its own code review, and a final review of the whole milestone found the three policy loopholes fixed above.

### Milestone 3.5: first-time guidance — built 2026-12-10

Plan: [`2026-12-10-m3.5-guidance.md`](../plans/2026-12-10-m3.5-guidance.md). Scope issue: [#24](https://github.com/carpusherw/ff-tycoon/issues/24). A new game with the tutorial on opens paused on day 0 with a six-step tour of the real screen (five on a touch-only device), which ends by starting the clock. Department upgrades with the hiring offers, Office upgrades, company Upgrades and Software start hidden and appear on days 60, 90, 120 and 360, or Software earlier the first day spreadsheet overhead shows. Each arrives with a note and a red dot until opened. A Tutorial setting and a setup checkbox decide who gets it. M3 saves load as save format 4, with everything visible.

**Decided by the owner** (recorded above as **(owner)** decisions, made in the design on 2026-12-10 and at the mockup review the same day):
- Bubbles that point at the real screen, plus parts that start hidden; no tip cards, no handbook, no replaying the tour mid-run (§16).
- The tour: six steps with the map first, Next and Back with the screen behind them inert, the clock step last and ending by starting the clock, Skip tutorial on every bubble, and the tour always holds the clock (§16).
- Fixed reveal days in a fixed order, from department upgrades to Software, each with a note that shares the launch cards' queue and pause rules, and a "new" dot until first opened (§16).
- Who gets it: on for a browser that never played, off for one holding anything, a setup checkbox, off for the next game after year 1, and switching it off mid-run shows everything (§16).
- Notes are data, so later milestones add their own without new machinery, and every later milestone's design includes its guidance (§16, below).
- From the mockup review: the mockup is the look to build, in both themes; its copy table is the source of every new string in all three languages; on a phone, step 3 outlines the owner's chip and the Operations and Accounting sub-tabs; the step count reads "Step 3 of 6" (第 3 步，共 6 步); the dot is red; the "Pause for big moments" hint names the notes; the phone gets the same anchored bubble; the rest of the screen fades toward the page background; a note shows only its text and Got it; the setup checkbox sits above the "Pick the city" line, and Tutorial in Settings is a checkbox with a hint (§16).
- Chinese: 新手教學 / 新手教程, 跳過教學 / 跳过教程, 下一步, 上一步, 開始 / 开始, 知道了, 新功能, and 帶我認識一下（新手教學） / 带我熟悉一下（新手教程） (§3's glossary).
- After play-testing on 2026-12-10: on a phone, when the starter agents are too far apart to share the map strip's window with the office, tour step 1 shows the whole map fitted to the strip (§16).

**Builder choices:**
- The run's guidance is saved with it; the tour's step isn't, so a reload starts the tour again from step 1 (§16).
- A note is due after the day's month end, year report and year-end pause, so on day 360 the year report waits for the Software note (§16).
- The overhead rule reads what the department headers show, so Software appears the day before the log's overhead line (§16).
- The year-1 switch-off changes only the setting, never the running game (§16).
- One dot per part: opening any department's Upgrades clears all three (§16).
- Existing tests start with the tutorial off; the tutorial has its own unit and end-to-end tests.
- Touch-only wording says "tap" and leaves out keys (§16).
- The first load stores only the tutorial choice, so the language keeps following the browser; storage that can't be read counts as played (§16).
- The department-upgrades note outlines only the one Upgrades button it points at; all three headers get the button and the dot (§16).
- On a phone, tour step 1 scrolls the map strip to keep the office and the starter agents in view when they fit, and a bubble never outlines a pin scrolled out of the strip (§16).
- While something waits behind a popover with its pause stopping the clock, Space and Resume close the popover instead of playing on (§16).
- In a running game, Settings shows the tutorial ticked while the run still has hidden parts (§16).

**How it was built:** eight tasks. The owner reviewed a mockup of the bubble, the note, both checkboxes and every new word first, while the rules (save format 4, then the reveals and notes) were built alongside it. After the mockup review, the Tutorial setting and the bubble with its notes and dot were built side by side, then the tour, then the end-to-end and layout checks. Checking the tour on a phone in a browser led to two fixes: the map strip keeps the starter agents in view on step 1, and a bubble no longer outlines a pin scrolled out of the strip. Each step had its own code review, and a final review of the whole milestone found that a note or the year report could show over an open popover; that fix and its follow-up (a waiting report can no longer be skipped) are described in §16. The owner play-tested the build on 2026-12-10 and passed it, deciding the phone step-1 case above. At the end, 1,094 unit tests and 108 end-to-end checks pass.

### Milestone 6: market events — built 2026-12-16

Plan: [`2026-12-16-m6-market-events.md`](../plans/2026-12-16-m6-market-events.md). Scope issue: [#13](https://github.com/carpusherw/ff-tycoon/issues/13). Each run draws its events in advance: 22 of them, from a stuck ship in a canal to a pandemic, the first after day 180 and 3–5 a year from year 2. Canals, straits and ports close, ships wait or sail the long way round on the map, ship events bring incident tasks to Operations, and demand and price events act through the shared effects list. A news ticker along the top of the map, a news list (key N) and one card with a picture per event tell the player. The player can let an employee go for a month's salary. M3.5 saves load as save format 5, with their events starting at least 30 days on. Built, not yet play-tested by the owner.

**Decided by the owner** (recorded above as **(owner)** decisions, made in the design on 2026-12-15 and at the mockup review on 2026-12-16):
- Events come before Specialist departments, on Normal only: difficulty modes moved to M6.5 (#35), the three events that need M4 moved there, and rotating upgrade offers were parked (§12, §13, §18).
- The 22 events, drawn at the start of a run from their own random stream (§12).
- Not every event is bad: four are plain good news, and the tariff and the pandemic each have a good half (§12).
- Slumps may overlap, and their cuts multiply (§12).
- No real companies; the stuck-ship headline keeps 運河大排長龍 / 运河大排长龙 (§12).
- Letting an employee go moved here from M5, as the player's answer to a slump; in Chinese it is 資遣 / 辞退 (§8).
- From the mockup review: one card per event, pausing under "Pause for big moments", even for an event that touches nothing of the company's; the ticker as a strip along the map card's top edge that scrolls like a TV ticker, stops under the mouse and opens the news list on a click; a picture on every card, in the mockup's style (§12).

**Builder choices, for the owner to check at the play-test:**
- A ship near a closed canal or strait takes whichever arrives sooner, waiting or the shortest way round; it never detours through Panama unless its lane uses it, and a Sunda Strait lane opens while Malacca is closed (§12).
- Pirates wait up to 10 days for a ship to enter their waters (§12).
- The rest of year 1 gets 1–3 events, nothing is announced in a run's last 30 days, and an older save gets the schedule a new game with its seed would have (§12).
- A surprise lets through a ship due that very day; a warned event doesn't (§12).
- A ship that waited in its own port isn't counted late (§12).
- Quotes are also priced on the wait at a closed canal or strait (§12).
- The ticker's order, how long each line stays, and how it counts days; a late ship's tooltip lists every cause, oldest first (§12).
- Letting go is allowed even when it takes cash below zero, from the stats card and the "+N" list (§8).
- On the phone the map is drawn 1.44× the screen's width instead of 1.6×, and in laptop windows under 1024 px its view reaches higher, so the ticker covers no port (§16).
- Simulated runs softened two numbers: a tariff's slump cuts requests by 25% and a rate war cuts margin by 10% (§12).

**Open for the owner's play-test:** whether pausing for every event is too much, and whether letting go answers a slump. The owner also decides whether slumps keep piling up on Normal; in simulated runs, allowing only one at a time made no measurable difference (§12). If Normal goes to one at a time, piling up becomes a Hardcore rule (#35).

**How it was built:** the rules came first, one after another: the save format and the schedule, then ships waiting and sailing round, then the life of an event, then its effects. Letting go and the 22 pictures were built alongside them. Then the ticker, card and list, the map, and the departments, then the end-to-end checks and the simulated runs. Each step had its own code review.

### Milestone 6.2: Balance round 1 — built 2026-12-19

Plan: [`2026-12-18-m6.2-balance-round-1.md`](../plans/2026-12-18-m6.2-balance-round-1.md). Scope issue: [#42](https://github.com/carpusherw/ff-tycoon/issues/42). A new command, `npm run balance`, plays full games and prints every target of §14 beside its measured value. The game then changed in three steps, each measured with it. Twice as many shipments, each half the work and half the money, with every capacity doubled. Software is priced per shipment instead of per office. GoFreight FMS also cuts the work of every Operations task, and the prices and effects were tuned to the targets. A shipment-per-operator figure that read 11–27 a month now reads 24–33 in the first two years and about 120 late in a run with GoFreight. The company starts with $50,000, and after reviewing the build the owner lowered the margin per shipment by 10%, so the first three years are as risky as before the round. A department column draws its 80 most urgent tasks and the map at most 250 ships. M6 saves load as save format 6, stored as rows. Built, not yet play-tested by the owner.

**Decided by the owner** (recorded above as **(owner)** decisions, made in the design on 2026-12-18):
- The targets of §14: 20–50 shipments per operator without software, 100 or more with GoFreight FMS and AI, cash that stops running away after year 3, and a suite bill of at most about 20% of revenue (§14).
- Twice the shipments, each half the size, rather than less Operations work alone (§14).
- Software priced per shipment: an FMS and GoFreight AI on every shipment the offices handle, an RMS on the shipments sold (§11, §14).
- Every later milestone runs the balance check and records the result in its pull request (§14, below).
- After the build: the margin per shipment 10% lower, bringing early bankruptcies back to about 1 in 10, with the line for the company that never buys software loosened to under 1 in 10 bankrupt after year 3 (§14, As built).

**Builder choices, for the owner to check at the play-test:**
- Starting cash $50,000 instead of $60,000 (§14, As built).
- GoFreight RMS adds 10 points of win chance instead of 5 (§7, §14).
- Upgrade prices left as they were, with two payback price lists in the pull request to choose from (§11, §14).
- GoFreight's prices trimmed to $61, $58 and $76 with the lower margin, and Gravalith costs more than GoFreight FMS from year 5 (§11).
- The 80-task column and its "+N more tasks" line, with no first-time note; the 250-ship map, where a ship not drawn has no route line (§16).
- A save from before the round doubles its staff's open tasks and keeps its tasks at their old size (§16, Saving).

**Open for the owner:** the cash lines in years 5–8 and year 10 still miss, and wait for yearly raises (M5) or a higher cap; the player that expands as fast as cash allows needs another look before its line means anything; and late in a run Sales can carry hundreds of open quotes (554 in one measured game), left to M4 (§14).

**How it was built:** the balance check came first, then the compact save, then the doubling, the save format, the price per shipment and GoFreight FMS's cut to Operations work, each measured with the check. Tuning took eight rounds of 60 games a player, then a 600-game confirm and a 1,500-game record run. After the owner's review the margin was lowered, GoFreight's prices were trimmed in 100-seed runs, and the record run was made again. Last came the screen at double volume, measured on a slowed laptop before and after its limits. Each step had its own code review.

### Save size: issue #50 — built 2026-12-21

Scope issue: [#50](https://github.com/carpusherw/ff-tycoon/issues/50). The owner's company, about 300 people with thousands of open quotes, outgrew the browser's storage between month ends, and the "Couldn't save" warning came and went. Three fixes that change no rule: every save stores a pruned copy, the stored save is compressed while older plain saves still load (§16, Saving), and the day's step finds expired quotes by id instead of searching the lists once for each, which took a day's step for that company from about 55 ms to about 10 ms. No number in `npm run balance` moves, and the save format version stays 6.

**How it was built:** the owner's save growth was reproduced first with a scripted player, then each fix was measured on its dumped saves. The quote change was checked to give the same results: the balance check's output and a 60-day replay of the dumped saves were identical before and after.

### Staff names: issue #52 — built 2026-12-21

Scope issue: [#52](https://github.com/carpusherw/ff-tycoon/issues/52). The owner kept seeing the same names: every office hired from one list of 42. Now each country has 300 given names in its own writing, and a roll skips the names already in the office (§8, Names). A roll still takes one random number per name, so no number in `npm run balance` moves, and the save format version stays 6.

**How it was built:** the tests came first: a list for every country, each in its writing by Unicode script, rolls without repeats, whole avatar letters and an isolated Arabic name. The balance check's JSON was byte-identical before and after.

### M5 Staff depth: issue #12 — built 2026-12-22

Plan: [`2026-12-21-m5-staff-depth.md`](../plans/2026-12-21-m5-staff-depth.md). Scope issue: [#12](https://github.com/carpusherw/ff-tycoon/issues/12). Every hire now has a potential of 1 to 5 stars and earns them one at a time with the days they work: each star makes them faster, a Sales person also wins more quotes, and the 1st and 3rd add capacity. At each year end everyone but the owner gets a raise, 2% plus 6% for each star earned that year, and a candidate's asking pay rises 2% a year. The hiring card shows the potential as stars, the stats card and the "+N" list show the stars earned, a new star brings a log line, a sparkle and a "↑" for 7 days, and the yearly report names the raises. A guided run gets one note at its first job ad that explains each stat on a candidate's card. M6.2 saves load as save format 7. No number needed tuning (§8, Balance). Built, not yet play-tested by the owner.

**Open for the owner:** the game is safer late than the limits allow, about 1 typical game in 60 and 1 no-software game in 6 bankrupt after year 3, against the 1 in 10 and 1 in 4 tuned towards (§8, Balance); the light theme's darker gold for the stars; and the "↑" on a chip, whose words don't show on a phone tap (§8, What the player sees).

**How it was built:** the rules came first, each with its tests: the save format and potential, then earning stars, then the yearly raise. Then the balance check, which needed no tuning, and the events' survival check. Then the screens: the hiring card, the stars on the staff, and the yearly report with the first-time note. Each task was reviewed.

### Later milestones

The roadmap and the milestone order live in [GitHub milestones](https://github.com/carpusherw/ff-tycoon/milestones), with one scope issue each. The order may change there without editing this doc; the *Planned (…)* markers above name the milestone and its issue.

- **M3.5 First-time guidance:** [#24](https://github.com/carpusherw/ff-tycoon/issues/24), built 2026-12-10 (§16, and above). The owner added it on 2026-12-10, before M4: the screen had become too much for a first-time player, and M4 adds more to it. **(owner)**
- **M4 Specialist departments & satisfaction:** [#10](https://github.com/carpusherw/ff-tycoon/issues/10), after M6; #11 and #24, which it needed, are built (§6, §7, §9, the customer portal from §11, and the three events that need it from §12).
- **M5 Staff depth:** [#12](https://github.com/carpusherw/ff-tycoon/issues/12), designed 2026-12-21 and built 2026-12-22 (§8, Growth and raises, and above). Letting staff go moved from here to M6 and is built there. Loans moved to [#54](https://github.com/carpusherw/ff-tycoon/issues/54) on 2026-12-21: the owner left them out because the risk of bankruptcy is still low. **(owner)**
- **Loans:** [#54](https://github.com/carpusherw/ff-tycoon/issues/54), not scheduled (§14, Loans).
- **M6 Market events:** [#13](https://github.com/carpusherw/ff-tycoon/issues/13), built 2026-12-16 and play-tested by the owner on 2026-12-17 (§12, letting staff go from §8, and above).
- **M6.2 Balance round 1:** [#42](https://github.com/carpusherw/ff-tycoon/issues/42), built 2026-12-19 (§14, Balance, and above). The owner added it on 2026-12-18, before difficulty modes. **(owner)**
- **M6.5 Difficulty modes:** [#35](https://github.com/carpusherw/ff-tycoon/issues/35), after #42 (§13). #13, which it needs, is built.
- **M7 Balance & polish:** [#14](https://github.com/carpusherw/ff-tycoon/issues/14), blocked by all of the above.

From M4 on, every milestone's design includes the guidance for what it adds (§16, First-time guidance). **(owner)**

From M6.2 on, every milestone that adds or changes a rule or a number also says which balance targets it moves and runs the balance check (§14, Balance). **(owner)**

The owner moved M6 ahead of M4 on 2026-12-15: the game already asks a lot of the player and M4 adds more to manage, while the people the owner showed it to mostly asked for real-world events. M6 was narrowed to events on Normal, and the difficulty modes became M6.5. The milestone names keep their numbers, so they no longer give the build order. **(owner: the order and the split; builder: keeping the names)**

The owner swapped M3 and M4 on 2026-11-27, so GoFreight arrives sooner. Until Pricing opens, RMS speeds up Sales; the customer portal waits for Customer Service and satisfaction. **(owner)**

Small Milestone 1 leftovers are tracked in [#6](https://github.com/carpusherw/ff-tycoon/issues/6).
