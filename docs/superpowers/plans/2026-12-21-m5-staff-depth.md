# M5 Staff depth: build plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development to build this task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff earn stars as they work, up to a potential shown when hiring, and pay rises each year end.

**Architecture:** Growth and raises are two pure rule functions in a new `src/rules/growth.ts`, called from the day step. A star changes the employee's own `speed`, `capacity` and `winRate`, so every reader (effects, stats card, simulated players) sees the grown figure with no change. Potential comes from a stateless hash of the run's seed and an id, so the main random stream is untouched and old saves get the same rule.

**Tech stack:** TypeScript 7, React 19, Vitest 5, Playwright 1.64. No new dependency.

**Spec:** `docs/superpowers/specs/ff-tycoon-design.md`, §8 "Growth and raises". Mockup: `docs/mockups/m5-staff-depth.html` (its section 5 holds every string in three languages).

**Where:** branch `12-staff-depth-build` from `main`; this file lands as `docs/superpowers/plans/2026-12-21-m5-staff-depth.md`, and AGENTS.md's "Current build plan" points at it. Issue #12; commits say `Refs #12`, the pull request `Closes #12`.

## Global constraints

- `src/rules/` stays pure: no React, DOM, `window`, `localStorage`, `Math.random()`.
- Every tuning number lives in `src/rules/balance.ts`, under a new `B.growth`.
- All player-facing text goes through `t()`; `en`, `zh-Hant` and `zh-Hans` have every key; Chinese follows `docs/i18n/zh-glossary.md` (add 潛力 / 潜力, 升星, 調薪 / 调薪). A star earned is never 升級 / 升级.
- The word "level" is not on screen. No number is tied to a star on screen, and nothing shows progress to the next star.
- Colors come from CSS tokens (a new gold token, light and dark). No horizontal scroll at 375 px.
- GameState's shape changes once, in Task 1: save format 7, a migration step, a `v7` fixture folder. Run `npx vitest --clearCache` after writing fixtures.
- `npm test` and `npm run typecheck` before every commit. Never `--no-verify`. Stage files by explicit path.
- Public repo: fictional names only, no local paths in commits or pull request text.
- Words: task, workload, speed, capacity, office.

## Review focus

- **A format-6 save with the hiring dialog open** loads with a potential on each candidate, and hiring one still works. (Task 1)
- **Someone with nothing on their desk** gains no worked day; nobody passes their potential; the owner never gains a star or a raise. (Task 2)
- **A year end that bankrupts the company, and the last year end,** give no raise and no raises line; a company of the owner alone records no raises. (Task 3)
- **A right-to-left name** in the raises note and the star log line reads in order, and the note still names someone let go after the year end. (Tasks 3, 7)
- **A 300-person office** steps a day no slower than today within noise, and its "+N" chip sparkles once however many earned a star. (Tasks 2, 6)

---

### Task 1: State, potential and save format 7

**Files:**
- Modify: `src/rules/types.ts`, `src/rules/balance.ts`, `src/rules/staff.ts`, `src/rules/newGame.ts`, `src/app/migrations.ts`, `src/app/validateSave.ts`, `src/app/saveGuards.ts`, `scripts/save-fixtures.ts`
- Create: `src/rules/growth.ts`, `src/rules/growth.test.ts`, fixture folder `v7`
- Test: `src/rules/staff.test.ts`, `src/app/migrations.test.ts`, `src/rules/step.test.ts` (the long-run hash)

**Interfaces (produces):**
- `Employee` gains `potential: number` (0 for the owner, else 1–5), `stars: number`, `workedDays: number`, `starDay: number | null`, `hiredSalary: number`, `raiseStars: number` (stars held at the last year end).
- `Candidate` gains `potential: number`.
- `YearReport` gains `raises: { total: number; topName: string; topOfficeId: string; topAmount: number } | null`.
- `GameState.version` is `7`; `CURRENT_SAVE_VERSION = 7`.
- `B.growth = { potentialChance: [0.25, 0.30, 0.25, 0.14, 0.06], potentialSalary: 0.02, starDays: [120, 300, 540, 840, 1200], starSpeed: 0.08, starWinRate: 0.02, capacityAtStars: [1, 3], raiseAll: 0.02, raisePerStar: 0.06, askingPerYear: 0.02, markDays: 7, sharedLogOver: 3 }`.
- `potentialOf(seed: number, id: string): number` in `growth.ts`: a hash of the id mixed with the seed, one draw against `potentialChance`. It reads and writes no state.

Steps:
- [ ] Write failing tests: `potentialOf` is 1–5, the same for the same seed and id, and over 10,000 ids lands within 2 points of each chance.
- [ ] Write failing tests: a rolled candidate has `potential === potentialOf(s.seed, candidateId)`; its salary is the old formula × `(1 + 0.02 × potential)` × `1.02 ^ floor(s.day / 360)`, rounded; the main `rngState` after a roll equals what it is today for the same seed.
- [ ] Write failing tests: a hire copies `potential`, starts with `stars 0`, `workedDays 0`, `starDay null`, `raiseStars 0`, `hiredSalary` = their salary; the owner has `potential 0`.
- [ ] Write failing migration tests: a v6 save's employees get `potentialOf(seed, id)`, zeros, `hiredSalary` = current salary, salaries unchanged; open candidates get `potentialOf(seed, candidateId)`; past year reports get `raises: null`; loading the same save twice gives the same potentials.
- [ ] Implement, then update the guards in `validateSave.ts` and `saveGuards.ts` (potential 0–5, stars ≤ potential).
- [ ] Run `npm run save-fixtures`, `npx vitest --clearCache`, update the long-run hash in `step.test.ts`, run `npm test` and `npm run typecheck`. Commit.

### Task 2: Worked days and stars

**Files:**
- Modify: `src/rules/growth.ts`, `src/rules/step.ts`, `src/i18n/en.ts`, `src/i18n/zhHant.ts`, `src/i18n/zhHans.ts`
- Test: `src/rules/growth.test.ts`, `src/rules/step.test.ts`

**Interfaces (produces):** `growStaff(s: GameState): void`, called in `stepDay` right after the first `assignTasks` and before `progressTasks`.

Rule: every employee but the owner who holds at least one task gains a worked day. When `stars < potential` and `workedDays >= B.growth.starDays[stars]`, they earn one star: speed grows by 8% of the speed they were hired with (new speed = speed × (1 + 0.08 × (stars + 1)) ÷ (1 + 0.08 × stars)), win rate by 0.02 for Sales staff, capacity by 1 when the new star count is in `capacityAtStars`; `starDay` becomes today. Log `log.starEarned` with `{ name, n, max }` per person, or one `log.starsEarned` with `{ count }` when more than `sharedLogOver` people earned one that day.

Steps:
- [ ] Write failing tests: 120 days with a task give the first star and 119 don't; a day with no task doesn't count; the fifth star comes at 1,200; a potential-2 person stops at 2.
- [ ] Write failing tests: a salesperson hired at speed 1.2, capacity 4, win rate 0.45 with potential 5 ends at 1.68, 6 and 0.55; an Operations person's win rate doesn't move; the owner never changes.
- [ ] Write failing tests: one log line per person up to three in a day, one shared line for four; the task list is walked once (build the set of holders from `s.tasks`, no per-employee filter).
- [ ] Implement, add the two log keys in three languages (words from the mockup's section 5), update the long-run hash, run the suite. Commit.

### Task 3: Raises

**Files:**
- Modify: `src/rules/growth.ts`, `src/rules/step.ts`, the three i18n files
- Test: `src/rules/growth.test.ts`, `src/rules/money.test.ts`

**Interfaces (produces):** `applyRaises(s: GameState): void`, called in `stepDay` after `recordYearReport` on a year's last day, only when the run hasn't ended and `s.day < B.runDays`.

Rule: each employee but the owner gets `salary = round(salary × (1 + 0.02 + 0.06 × (stars − raiseStars)))`, then `raiseStars = stars`. The report just recorded gets `raises` (the monthly total, and the person with the biggest rise by amount; the first by id on a tie), or `null` when nobody got one. The log gets `log.raises` with the same figures, so a run with "Pause for big moments" off still hears it.

Steps:
- [ ] Write failing tests: 2% with no star earned, 14% with two earned that year, the next year back to 2%; someone hired that year is raised too.
- [ ] Write failing tests: the month end on day 360 pays the old salaries and day 390 the new ones; the year's report keeps the old salaries in its costs and `profit` still equals the change in cash.
- [ ] Write failing tests: no raise on day 3,600, none when day 360's month end bankrupts the company, `raises: null` for the owner alone.
- [ ] Implement, add `log.raises`, update the long-run hash, run the suite. Commit.

### Task 4: Balance targets, the balance run and tuning

**Files:**
- Modify: `src/rules/balanceTargets.ts`, `src/rules/balance.test.ts`, `src/rules/balance.ts` (only if tuning is needed), `docs/superpowers/specs/ff-tycoon-design.md` (§14 as-built figures)

Steps:
- [ ] Change the targets: `earlyBankrupt` 0.08–0.17 must; `lateBankrupt` under 0.12 must; `plainFinishes` under 0.30 must; `cashMiddle` and `cashEnd` become `report`. Update the tests that read `BALANCE_TODAY`.
- [ ] Run `npm run balance -- --seeds 100 --json <file>` and `npm run simulate-events`. Keep both outputs for the pull request.
- [ ] If a must misses: change only what a star gives, the days a star takes, and the two raise sizes within 1–3% and 4–8%, one number at a time, and rerun. `opsPlain` over 50 means a star gives less. If nothing in those ranges holds the limits, stop and bring the owner the table.
- [ ] Record in the design what the game came to (the table, and that the game is safer than "about 1 in 10" if it is). Regenerate the `v7` fixtures if a number changed, clear the Vitest cache, update the hash, run the suite. Commit.

### Task 5: Stars on the hiring card

**Files:**
- Create: `src/ui/Stars.tsx`, `src/ui/Stars.test.tsx`
- Modify: `src/ui/HiringDialog.tsx`, `src/ui/styles.css`, the three i18n files
- Test: `src/ui/HiringDialog.test.tsx`

**Interfaces (produces):** `<Stars earned={n} potential={n} slots={5 | 'potential'} label={string} />`. With `slots={5}` it draws five places: `potential` solid gold, the rest grey (the hiring card). With `slots="potential"` it draws `potential` places: `earned` solid, the rest gold outline (stats card and "+N" rows). It is one labelled image for a screen reader.

Steps:
- [ ] Write failing tests for both drawings and the label.
- [ ] Write failing tests: each open candidate has a "Potential" row under capacity; its tooltip (a tap on a phone) reads `hire.starsTip` for their potential, with the one-star wording at 1 and "and win more quotes" for Sales; no digit other than the star count appears in it.
- [ ] Implement with the existing `Tooltip`. Keys: `hire.potential`, `hire.starsTip`, `hire.starsTipOne`, `hire.starsTipSales`, `hire.starsTipSalesOne`. Check 375 px. Commit.

### Task 6: Stars on staff, the mark and the sparkle

**Files:**
- Modify: `src/ui/StaffRow.tsx`, `src/ui/styles.css`, the three i18n files
- Test: `src/ui/StaffRow.test.tsx`

Steps:
- [ ] Write failing tests: the stats card shows `<Stars slots="potential">` under the name, with a tooltip of `staff.starsEarned`, `staff.starsFull` or `staff.starsNone`; the owner's card has none; the stat lists are unchanged (no line for stars); a "hired at" line (`staff.hiredAt`) sits under the salary when it differs from `hiredSalary`.
- [ ] Write failing tests: a chip and a "+N" row carry a "↑" with `staff.starMark` while `state.day − starDay < 7`, and none after.
- [ ] Write failing tests: a chip whose person earned a star today gets the sparkle class once; the "+N" chip gets it once when any folded person did; with reduced motion the class adds no animation.
- [ ] Implement. "+N" rows show the stars with the stats. Commit.

### Task 7: The raises note and the first-time note

**Files:**
- Modify: `src/ui/YearReportDialog.tsx`, `src/rules/guidance.ts`, `src/rules/staff.ts`, `src/ui/guide/places.ts`, `src/ui/HiringDialog.tsx`, `src/ui/styles.css`, the three i18n files
- Test: `src/ui/YearReportDialog.test.tsx`, `src/rules/guidance.test.ts`, `src/ui/HiringDialog.test.tsx`

Steps:
- [ ] Write failing tests: a report with `raises` shows `report.raisesNote` under the Salaries row with no figure in the amounts column, the name in a `PersonName` with its country's language; a report with `raises: null` shows nothing.
- [ ] Write failing tests: with the tutorial on, the first `startHiring` of a run queues one note for a new guide part `potential` (target: the first candidate's Potential row), and the second doesn't; with the tutorial off there is none; a migrated run with the tutorial on gets it at its next hire. The part hides nothing and carries no "new" dot.
- [ ] Implement; the note draws above the hiring dialog and "Got it" returns focus to the dialog. Key: `guide.note.potential`. Commit.

### Task 8: End-to-end check, documents and the pull request

**Files:**
- Create: an end-to-end spec under the existing e2e folder
- Modify: `docs/superpowers/specs/ff-tycoon-design.md`, `docs/i18n/zh-glossary.md`, `AGENTS.md`

Steps:
- [ ] End-to-end: start a game, post a job ad, see three Potential rows, open a star tooltip, hire, open the stats card and see the stars; load the `v6` fixture and see stars on its staff. Run `npm run e2e` and `npm run build`.
- [ ] Design doc: mark §8 "Growth and raises" as built with the day, add the M5 entry to §19 with how it was built, save format 7 to §16.
- [ ] Open the pull request with the balance table, the survival check's result and screenshots (hiring card, stats card, star earned, yearly report) in English and Traditional Chinese, laptop and phone.
- [ ] Codex adversarial review of the branch; fix what it finds; then a play-test build for the owner. Merge only when the owner asks.
