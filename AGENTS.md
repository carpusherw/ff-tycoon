# FF Tycoon — agent guide

A browser-based freight forwarding management game, built as a side project that doubles as GoFreight marketing (the end screen offers "Book a demo").

- Design (source of truth): `docs/superpowers/specs/ff-tycoon-design.md`
- Current build plan: `docs/superpowers/plans/2026-12-21-m5-staff-depth.md`

## Tracking

- There is no Jira for this repo. Track work in GitHub issues, and reference them in branches (`<issue>-<topic>`), commits (`Refs #N`) and PRs (`Closes #N`).
- Never push to `main`; open a PR.

## This repo is public

- Every rival vendor, customer and candidate is fictional. Never name or mock a real forwarder or software vendor.
- Keep internal GoFreight details (customers, tickets, internal systems) out of code, docs and commits.
- Market events use generic wording ("conflict near a strait"), never real countries or sides.

## Architecture

- `src/rules/` is the game's rule engine: pure TypeScript with no React, DOM, `window` or `localStorage`. Rule functions mutate the `GameState` passed to them; the app clones the state before each change.
- Randomness only comes from the seeded RNG stored in the state (`src/rules/rng.ts`), never `Math.random()`, so runs are reproducible in tests.
- Every tuning number lives in `src/rules/balance.ts`; per-country numbers (hiring pool, rent factor) live with the country data in `src/rules/world.ts`.
- The site's address is written once, as `SITE_URL` in `vite.config.ts`. Vite's base path, the link-preview tags in `index.html` and the end-to-end checks' address follow it, so a move changes that one line in the code (leaving GitHub Pages also needs a new deploy step).
- Front end only: progress is saved in `localStorage`, and every storage access is wrapped in `try/catch`.
- Any change to GameState's shape bumps `CURRENT_SAVE_VERSION` (`src/app/migrations.ts`), adds a migration step and a new fixture folder (`npm run save-fixtures`); never edit the fixtures of a released version. A version that hasn't merged yet may delete and regenerate its own folder. After writing fixtures, run `npx vitest --clearCache`, or the tests may not see the new folder.
- A milestone that adds or changes a rule or a tuning number says in its design which balance targets it moves (`src/rules/balanceTargets.ts`), runs `npm run balance`, and puts the table in its pull request (design §14, Balance).

## Words

Use these terms in code and copy: **task** (never "job", except the hiring "job ad" and the "Agent job" tag on an agent's handling task), **workload**, **speed**, **capacity**, **minimum duration**, **origin**, **destination**, **agent**, **office**, **local charges**.

## UI rules

- All player-facing text goes through `t()`. English (`en`) is the source of keys; Traditional (`zh-Hant`) and Simplified (`zh-Hans`) Chinese must have every key.
- Chinese wording follows `docs/i18n/zh-glossary.md`.
- Follow the browser's light/dark setting (fall back to light) and use the CSS color tokens, never hard-coded colors.
- Laptop first, but no horizontal scroll at 375 px wide.
- A new part of the screen or a new mechanic comes with its first-time guidance: whether it starts hidden, when it appears, and the note that introduces it (design §16, First-time guidance).

## Commands

```
npm test           # unit tests (Vitest)
npm run typecheck  # tsc --noEmit
npm run build      # production build to dist/
npm run e2e        # Playwright end-to-end checks
npm run balance    # balance check: full games against the targets (minutes)
```

Run `npm test` and `npm run typecheck` before every commit. Never skip hooks with `--no-verify`.
