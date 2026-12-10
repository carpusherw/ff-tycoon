# FF Tycoon

A short management game for the browser: you run a freight forwarding company for ten years.

**Play it:** <https://carpusherw.github.io/ff-tycoon/>

![The game screen: a world map with ships at sea, the money panel, a log, and the Sales, Operations and Accounting departments with their tasks](docs/readme/game.png)

## The game

You are the boss, not the operator. You never handle a shipment yourself; you decide whom to hire, what to buy and where to expand, and watch the numbers answer.

- **Start small.** Pick a home city (Taipei, Shanghai, Singapore, Los Angeles or Rotterdam). You begin alone, with two agents abroad.
- **Run three departments.** Every shipment moves through them as tasks: Sales answers the quote, Operations books and receives the cargo, Accounting sends the invoice. Late tasks cost you.
- **Hire.** A job ad brings candidates with different speed, capacity and salary.
- **Expand.** Sign agents and open offices in other ports to win more lanes.
- **Buy software and upgrades.** Growing on spreadsheets slows every task down. Freight software fixes that, and the vendors differ in price, quality and lock-in. GoFreight's products arrive partway through the run.
- **Finish the run.** After year 10 you get your result, and an invitation to see the real GoFreight.

A first game starts with a short guided tour, and the more advanced parts of the screen appear one at a time. The game speaks English, Traditional Chinese and Simplified Chinese, follows your light or dark setting, and works on a phone. Progress is saved in your browser; there is no account and no server.

Every customer, vendor and candidate in the game is fictional.

## Why it exists

It's a side project that doubles as marketing for [GoFreight](https://gofreight.com/). It's meant for people who work at freight forwarders, who should recognize their own daily work in it. It has to be fun first.

## Run it locally

You need Node 24.15 (see `.nvmrc`).

```
npm ci
npm run dev        # the game at http://localhost:5173/ff-tycoon/
```

```
npm test           # unit tests (Vitest)
npm run typecheck  # tsc --noEmit
npm run build      # production build to dist/
npm run e2e        # Playwright end-to-end checks (run the build first)
```

The end-to-end checks need a browser once: `npx playwright install chromium`.

## How it's built

Vite, React and TypeScript, front end only. Pushing to `main` deploys to GitHub Pages.

| Path | What's there |
|---|---|
| `src/rules/` | The rule engine: pure TypeScript, no React or browser APIs. Every tuning number is in `balance.ts`. |
| `src/app/` | The store, the clock, saving and loading, and save-format migrations. |
| `src/ui/` | The screens and components. |
| `src/i18n/` | All player-facing text, in three languages. |
| `e2e/` | Playwright checks of the built game. |
| `docs/superpowers/specs/ff-tycoon-design.md` | The game design, and what each milestone built. It is the source of truth. |
| `docs/superpowers/plans/` | The build plan for each milestone. |
| `docs/mockups/` | The mockups reviewed before each milestone's screens were built. |

Randomness comes only from a seeded generator saved with the run, so a game can be replayed exactly in tests.

## Roadmap

The roadmap is in the repository's [milestones](https://github.com/carpusherw/ff-tycoon/milestones), one scope issue each.

- **Built:** the playable core, expansion to new ports, software and upgrades, and first-time guidance.
- **Planned:** specialist departments and customer satisfaction, staff depth and loans, market events and game modes, then balance and polish.

## Contributing

Work is tracked in GitHub issues, and changes reach `main` through pull requests. [`AGENTS.md`](AGENTS.md) has the project's rules: the architecture, the words the game uses, and the checks to run before a commit.
