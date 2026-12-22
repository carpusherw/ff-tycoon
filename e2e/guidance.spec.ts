import { expect, test, type Locator, type Page } from '@playwright/test';
import { SETTINGS_KEY } from '../src/app/persistence';
import { guidedGame, seedSave } from './saves';

// A browser that has never played: no settings and no save, so the tutorial is on.
test.use({ storageState: { cookies: [], origins: [] } });

const dayShown = async (page: Page) => Number(await page.locator('.num-day').textContent());
const tourStep = (page: Page, n: number, total = 6) => page.getByRole('dialog', { name: `Step ${n} of ${total}` });
const topBar = (page: Page) => page.locator('header.topbar');
const storedSettings = (page: Page) =>
  page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) ?? 'null'), SETTINGS_KEY);
/** The tour's button that moves on, in the open bubble. */
const next = (page: Page) => page.locator('.guide-bubble').getByRole('button', { name: 'Next' });

async function startInTaipei(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: /^Taipei/ }).click();
  await expect(tourStep(page, 1)).toBeVisible();
}

test('a first-time player takes the tour and starts the clock from step 6', async ({ page }) => {
  await startInTaipei(page);
  await expect(tourStep(page, 1)).toContainText('The blue pins are your 2 starter agents');
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  await next(page).click();
  await next(page).click();
  await expect(tourStep(page, 3)).toBeVisible();
  await page.locator('.guide-bubble').getByRole('button', { name: 'Back' }).click();
  await expect(tourStep(page, 2)).toBeVisible();
  for (const n of [3, 4, 5, 6]) {
    await next(page).click();
    await expect(tourStep(page, n)).toBeVisible();
  }
  await expect(tourStep(page, 6).getByRole('button', { name: 'Start' })).toBeVisible();
  expect(await dayShown(page)).toBe(0);

  await page.keyboard.press('1');
  await expect(page.locator('.guide-bubble')).toBeHidden();
  await expect(page.getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => dayShown(page), { timeout: 6000 }).toBeGreaterThan(2);
  // The parts that come later are still hidden, and their keys do nothing.
  await expect(topBar(page).getByRole('button', { name: /Software/ })).toHaveCount(0);
  await expect(topBar(page).getByRole('button', { name: /Upgrades/ })).toHaveCount(0);
  await page.keyboard.press('w');
  await page.keyboard.press('u');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('on the last step only the speed buttons take a real click', async ({ page }) => {
  await startInTaipei(page);
  for (const n of [2, 3, 4, 5, 6]) {
    await next(page).click();
    await expect(tourStep(page, n)).toBeVisible();
  }
  // Clicks with the mouse at each control's middle, so they go through the page's own hit-testing.
  const clickAt = async (target: Locator) => {
    const box = (await target.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const owner = (dept: string) =>
    page.getByRole('region', { name: dept, exact: true }).locator('[data-guide="ownerChip"]');
  await expect(owner('Sales')).toHaveCount(1);

  await clickAt(page.getByRole('button', { name: 'Settings' }));
  await expect(page.getByRole('dialog', { name: 'Settings' })).toHaveCount(0);
  await expect(tourStep(page, 6)).toBeVisible();

  const ops = page.getByRole('region', { name: 'Operations', exact: true });
  await clickAt(ops.getByRole('button', { name: 'Work here' }));
  await clickAt(ops.getByRole('button', { name: /^Hire · / }));
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(tourStep(page, 6)).toBeVisible();
  await expect(owner('Sales')).toHaveCount(1);
  await expect(owner('Operations')).toHaveCount(0);
  expect(await dayShown(page)).toBe(0);

  await clickAt(page.getByRole('button', { name: '1×' }));
  await expect(page.locator('.guide-bubble')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => dayShown(page), { timeout: 6000 }).toBeGreaterThan(1);
});

test('Skip tutorial leaves day 0 paused, and a reload mid-tour starts again at step 1', async ({ page }) => {
  await startInTaipei(page);
  await next(page).click();
  await next(page).click();
  await expect(tourStep(page, 3)).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await expect(tourStep(page, 1)).toBeVisible();

  await next(page).click();
  await page.locator('.guide-bubble').getByRole('button', { name: 'Skip tutorial' }).click();
  await expect(page.locator('.guide-bubble')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1500);
  expect(await dayShown(page)).toBe(0);
  await expect(topBar(page).getByRole('button', { name: /Software/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sales upgrades' })).toHaveCount(0);

  // A skipped tour stays skipped.
  await page.reload();
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await expect(page.getByRole('region', { name: 'Sales', exact: true })).toBeVisible();
  await expect(page.locator('.guide-bubble')).toHaveCount(0);
});

test('day 60 brings department upgrades with a note, then a dot until opened', async ({ page }) => {
  await seedSave(page, guidedGame(58));
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await expect(page.getByRole('button', { name: 'Sales upgrades' })).toHaveCount(0);
  await page.keyboard.press('5');

  const note = page.getByRole('dialog', { name: 'New' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('New: department upgrades.');
  expect(await dayShown(page)).toBe(60);
  await page.waitForTimeout(1000);
  expect(await dayShown(page)).toBe(60);
  // It points at the Sales header's button only.
  await expect(page.locator('[data-guide="deptUpgrades"]')).toHaveCount(1);
  await expect(page.locator('.guide-ring')).toHaveCount(1);

  await note.getByRole('button', { name: 'Got it' }).click();
  await expect(note).toBeHidden();
  const button = (dept: string) => page.getByRole('button', { name: `${dept} upgrades` });
  const DEPTS = ['Sales', 'Operations', 'Accounting'];
  for (const dept of DEPTS) await expect(button(dept).locator('.new-dot')).toHaveCount(1);

  await page.getByRole('button', { name: 'Pause' }).click();
  await button('Sales').click();
  await expect(page.getByText('Quote templates')).toBeVisible();
  await page.keyboard.press('Escape');
  for (const dept of DEPTS) await expect(button(dept).locator('.new-dot')).toHaveCount(0);

  // A job ad's dialog now has the offers.
  const ops = page.getByRole('region', { name: 'Operations', exact: true });
  await ops.getByRole('button', { name: /^Hire · / }).click();
  const hiring = page.getByRole('dialog', { name: 'Hiring · Operations' });
  await expect(hiring).toBeVisible();
  await expect(hiring.getByRole('heading', { name: 'Upgrades' })).toBeVisible();
  await expect(hiring).toContainText('Recruiter partnership');
});

test('a note waits behind an open popover, and no popover opens over a note', async ({ page }) => {
  await seedSave(page, guidedGame(88));
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await page.getByRole('button', { name: '1×' }).click();
  await page.getByRole('button', { name: 'Sales upgrades' }).click();
  const pop = page.getByRole('dialog', { name: 'Sales upgrades' });
  await expect(pop).toBeVisible();

  // Day 90 brings office upgrades and stops the clock, but its note waits while the popover is open.
  await expect.poll(() => dayShown(page), { timeout: 6000 }).toBe(90);
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(500);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(pop).toBeVisible();
  // The banner says why the game is paused.
  await expect(page.locator('.pause-banner')).toContainText('News for your company. Have a look, then play on.');

  await pop.press('Escape');
  const note = page.getByRole('dialog', { name: 'New' });
  await expect(note).toContainText('New: office upgrades.');
  await expect(page.getByRole('dialog')).toHaveCount(1);

  // With the note up, a real click on the Sales upgrades button opens nothing.
  const box = (await page.getByRole('button', { name: 'Sales upgrades' }).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(pop).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(1);
});

/** A guided run on day 10 that hasn't posted a job ad yet, so its first one brings the reading-a-candidate note. */
function beforeFirstJobAd() {
  const s = guidedGame(10);
  s.guidance!.revealed = s.guidance!.revealed.filter((p) => p !== 'potential');
  return s;
}

const READING = 'Reading a candidate.';
const SALES_LINES = [
  'Speed: how much work they finish in a day.',
  'Capacity: how many tasks they can hold at once.',
  'Win rate: how often customers accept their quotes.',
  'Potential: how far they can grow. People earn stars as they work, and get a raise each year end.',
];

type Box = { x: number; y: number; width: number; height: number };
const covers = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Opens the Sales hiring dialog (in `lang`, English by default) and checks the reading-a-candidate note is over it,
 * outlining the first candidate's stats and covering none of them.
 */
async function candidateNoteOverHiring(page: Page, lang?: string) {
  if (lang) {
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [SETTINGS_KEY, JSON.stringify({ lang, theme: 'system', autoPause: true, tutorial: true })],
    );
  }
  await seedSave(page, beforeFirstJobAd());
  await page.goto('./');
  await page.locator('.screen-card > .btn-wide').click();
  await page.locator('[data-hire-dept="sales"]').first().click();
  const hiring = page.locator('.hire');
  const note = page.locator('.guide-bubble');
  // The dialog is drawn, but inert under the note until Got it; the note itself isn't.
  await expect(hiring).toBeVisible();
  expect(await hiring.evaluate((el) => el.closest('[inert]') !== null)).toBe(true);
  expect(await note.evaluate((el) => el.closest('[inert]') === null)).toBe(true);
  await expect(note.getByRole('listitem')).toHaveCount(4);
  const gotIt = note.locator('.guide-actions button');
  await expect(gotIt).toBeFocused();
  // It draws above the dialog: what's under its middle is the note itself.
  const box = (await note.boundingBox())!;
  const top = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('.guide-bubble') !== null,
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(top).toBe(true);
  // It outlines the first candidate's whole stat block, and leaves every row of it in sight.
  const first = hiring.locator('.cands > li').first();
  const target = first.locator('[data-guide="candidateStats"]');
  await expect(target).toBeVisible();
  await expect(target.locator('.stat')).toHaveCount(4);
  await expect(page.locator('.guide-ring')).toHaveCount(1);
  const stats = (await target.boundingBox())!;
  const ring = (await page.locator('.guide-ring').boundingBox())!;
  expect(ring.x <= stats.x && ring.y <= stats.y).toBe(true);
  expect(ring.x + ring.width >= stats.x + stats.width && ring.y + ring.height >= stats.y + stats.height).toBe(true);
  expect(covers(box, stats), 'the note covers the stats').toBe(false);
  // Got it is on screen as it opens: the player needn't scroll to reach it.
  const viewport = page.viewportSize()!;
  const button = (await gotIt.boundingBox())!;
  expect(button.y >= 0 && button.y + button.height <= viewport.height, 'Got it is off screen').toBe(true);
  return { hiring, note, box, first };
}

test("a guided run's first job ad brings the reading-a-candidate note over the hiring dialog, once", async ({ page }) => {
  const { hiring: dialog, note, box, first } = await candidateNoteOverHiring(page);
  const hiring = page.getByRole('dialog', { name: 'Hiring · Sales' });
  await expect(note.locator('.guide-text > p > b')).toHaveText(READING);
  expect(await note.getByRole('listitem').allTextContents()).toEqual(SALES_LINES);
  await expect(note.getByRole('listitem').locator('b')).toHaveText(await first.locator('dt').allTextContents());
  // On a laptop it sits under the cards: the first candidate's Hire stays in sight, and no candidate is covered.
  expect(covers(box, (await first.locator('.btn').boundingBox())!), 'the note covers the first Hire').toBe(false);
  for (const card of await dialog.locator('.cands > li').all()) {
    expect(covers(box, (await card.boundingBox())!), 'the note covers a candidate').toBe(false);
  }
  const hireButtons = hiring.getByRole('button', { name: 'Hire', exact: true });
  // The dialog's keys wait for the note: 1 hires no one.
  await page.keyboard.press('1');
  await expect(page.locator('.hire .cand:not(.is-hired) .btn')).toHaveCount(3);
  // The dialog under the note is inert: its buttons can't take focus.
  const focusable = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.hire button')].some((b) => {
      b.focus();
      return document.activeElement === b;
    }),
  );
  expect(focusable).toBe(false);
  await expect(note.getByRole('button', { name: 'Got it' })).toBeFocused();
  // Enter is Got it: it neither hires nor closes the dialog, and focus goes back into it.
  await page.keyboard.press('Enter');
  await expect(note).toBeHidden();
  await expect(hiring).toBeVisible();
  expect(await page.locator('.hire').evaluate((el) => el.closest('[inert]') === null)).toBe(true);
  await expect(hireButtons).toHaveCount(3);
  expect(await page.evaluate(() => document.activeElement?.closest('.hire') != null)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(hiring).toBeHidden();

  await page.getByRole('region', { name: 'Sales', exact: true }).getByRole('button', { name: /^Hire · / }).click();
  await expect(hiring).toBeVisible();
  await expect(note).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  for (const lang of ['en', 'zh-Hant', 'zh-Hans']) {
    test(`the reading-a-candidate note fits over the hiring dialog (${lang})`, async ({ page }) => {
      const { hiring, note, box } = await candidateNoteOverHiring(page, lang);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
      await note.locator('.guide-actions button').tap();
      await expect(note).toBeHidden();
      await expect(hiring).toBeVisible();
    });
  }

  test('the day-90 note switches to the Offices tab', async ({ page }) => {
    await seedSave(page, guidedGame(88));
    await page.goto('./');
    await page.getByRole('button', { name: 'Continue your company' }).click();
    await page.getByRole('tab', { name: 'Log' }).click();
    await expect(page.getByRole('tab', { name: 'Log' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: '5×' }).click();

    const note = page.getByRole('dialog', { name: 'New' });
    await expect(note).toBeVisible();
    await expect(note).toContainText('New: office upgrades.');
    expect(await dayShown(page)).toBe(90);
    await expect(page.getByRole('tab', { name: 'Offices' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: /^Office upgrades/ })).toBeInViewport();
    await note.getByRole('button', { name: 'Got it' }).click();
    await expect(note).toBeHidden();
    await expect(page.getByRole('button', { name: /^Office upgrades/ }).locator('.new-dot')).toHaveCount(1);
  });
});

test('a browser holding a save starts with the tutorial off; the setup checkbox turns it on', async ({ page }) => {
  await seedSave(page, guidedGame(5));
  await page.goto('./');
  const box = page.getByRole('checkbox', { name: 'Show me around (tutorial)' });
  await expect(box).not.toBeChecked();
  expect((await storedSettings(page))?.tutorial).toBe(false);

  await box.check();
  expect((await storedSettings(page))?.tutorial).toBe(true);
  // The new game it starts takes the tour.
  await page.getByRole('button', { name: /^Taipei/ }).click();
  const replace = page.getByRole('dialog', { name: /^Start a new game\?/ });
  await replace.getByRole('button', { name: 'Start new game' }).click();
  await expect(tourStep(page, 1)).toBeVisible();
});

test('switching the tutorial off in settings shows every part at once', async ({ page }) => {
  await startInTaipei(page);
  await page.locator('.guide-bubble').getByRole('button', { name: 'Skip tutorial' }).click();
  await expect(topBar(page).getByRole('button', { name: /Software/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sales upgrades' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Settings' }).click();
  const tutorial = page.getByRole('checkbox', { name: 'Tutorial' });
  await expect(tutorial).toBeChecked();
  await tutorial.uncheck();
  await page.keyboard.press('Escape');
  expect((await storedSettings(page))?.tutorial).toBe(false);

  // Every part is there, without notes or dots.
  await expect(topBar(page).getByRole('button', { name: 'Software' })).toBeVisible();
  await expect(topBar(page).getByRole('button', { name: 'Upgrades' })).toBeVisible();
  for (const dept of ['Sales', 'Operations', 'Accounting']) {
    await expect(page.getByRole('button', { name: `${dept} upgrades` })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /^Office upgrades/ })).toBeVisible();
  await expect(page.locator('.new-dot')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
