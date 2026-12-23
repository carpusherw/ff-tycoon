# FF Tycoon

> [!IMPORTANT]
> **This repository is archived.** FF Tycoon has moved to its own address, <https://tycoon.gofreight.com/>, and is no longer updated here.

A short management game where you run a freight forwarding company for ten years. See how much you can earn!

**Play it:** <https://tycoon.gofreight.com/>

![The game screen: a world map with ships at sea, the money panel, a log, and the Sales, Operations and Accounting departments with their tasks](docs/readme/game.png)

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
