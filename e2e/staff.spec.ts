import { expect, test, type Locator, type Page } from '@playwright/test';
import v6Save from '../src/app/__fixtures__/saves/v6/day-0500-agents-signed.json' with { type: 'json' };
import { createGame } from '../src/rules/newGame';
import type { GameState } from '../src/rules/types';
import { seedSave, storedGame } from './saves';

/** Opens the saved company and pauses it. */
async function continuePaused(page: Page, game: GameState): Promise<void> {
  await seedSave(page, game);
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
}

/** A candidate's Potential row: its label and its five star places. */
function potentialOf(candidate: Locator): { row: Locator; stars: Locator } {
  const row = candidate.locator('.stat-potential');
  return { row, stars: row.getByRole('img') };
}

/** How many of a star drawing's places are solid gold. */
const solid = (stars: Locator) => stars.locator('svg.is-on').count();

test('a job ad shows each candidate\'s potential as stars, and the hire keeps them on their card', async ({ page }) => {
  await continuePaused(page, createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' }));
  const sales = page.getByRole('region', { name: 'Sales', exact: true });
  await sales.getByRole('button', { name: /^Hire · / }).click();
  const hiring = page.getByRole('dialog', { name: 'Hiring · Sales' });
  const candidates = hiring.locator('.cands > li');
  await expect(candidates).toHaveCount(3);

  // Every candidate has a Potential row: five star places, one to five of them gold, and no number beside them.
  for (const candidate of await candidates.all()) {
    const { row, stars } = potentialOf(candidate);
    await expect(row.locator('dt')).toHaveText('Potential');
    await expect(stars.locator('svg')).toHaveCount(5);
    const n = await solid(stars);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(5);
    await expect(row.locator('dd')).not.toContainText(/\d/);
    await expect(stars).toHaveAccessibleName(n === 1 ? 'Can earn 1 star' : `Can earn ${n} stars`);
  }

  // Resting the pointer on the first one's stars says what a star gives, in words with no figure.
  const first = candidates.first();
  const { stars } = potentialOf(first);
  const potential = await solid(stars);
  await stars.hover();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  const words = (await tip.textContent())!;
  const [howMany, ...gives] = words.split('. ');
  expect(howMany).toBe(potential === 1 ? 'Can earn 1 star' : `Can earn ${potential} stars`);
  expect(gives.join('. ')).toMatch(/they work faster, can hold more tasks and win more quotes\.$/);
  expect(gives.join('. '), 'what a star gives').not.toMatch(/[\d%$×]/);

  // Hired, the new person's card shows as many star places as their potential, none earned yet.
  await first.getByRole('button', { name: 'Hire', exact: true }).click();
  await expect(hiring.getByRole('status')).toContainText('Hired');
  await page.keyboard.press('Escape');
  await expect(hiring).toBeHidden();
  await sales.locator('.chip:not(.is-owner):not(.chip-more)').click();
  const card = page.locator('.staff-pop');
  await expect(card).toBeVisible();
  const own = card.locator('.staff-stars').getByRole('img');
  await expect(own).toHaveAccessibleName(`No star yet, can earn ${potential}`);
  await expect(own.locator('svg')).toHaveCount(potential);
  await expect(own.locator('svg.is-todo')).toHaveCount(potential);
});

test('a format-6 save gives its staff a potential on loading, and their cards show stars', async ({ page }) => {
  const v6 = v6Save as unknown as GameState;
  expect(v6.version).toBe(6);
  const hired = v6.employees.filter((e) => !e.isOwner);
  expect(hired.length).toBeGreaterThanOrEqual(5);
  await continuePaused(page, v6);

  // Every hire now has a potential of 1 to 5 stars and none earned; the owner has none (pausing saved the game).
  const stored = await storedGame(page);
  expect(stored.version).toBe(7);
  for (const e of stored.employees.filter((x) => !x.isOwner)) {
    expect(e.potential).toBeGreaterThanOrEqual(1);
    expect(e.potential).toBeLessThanOrEqual(5);
    expect(e.stars).toBe(0);
  }

  // A Sales hire's card shows their stars.
  const sales = page.getByRole('region', { name: 'Sales', exact: true });
  const chip = sales.locator('.chip:not(.is-owner):not(.chip-more)').first();
  const id = (await chip.getAttribute('data-chip'))!;
  const potential = stored.employees.find((e) => e.id === id)!.potential;
  await chip.click();
  const own = page.locator('.staff-pop .staff-stars').getByRole('img');
  await expect(own).toHaveAccessibleName(`No star yet, can earn ${potential}`);
  await expect(own.locator('svg')).toHaveCount(potential);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('a tap on a candidate\'s stars shows their words inside the window, and the next tap hides them', async ({ page }) => {
    await continuePaused(page, createGame({ seed: 1, homePortId: 'TPE', mode: 'normal' }));
    await page.locator('[data-hire-dept]').first().click();
    const candidates = page.locator('.cands > li');
    await expect(candidates).toHaveCount(3);
    const { stars } = potentialOf(candidates.nth(2));
    await stars.tap();
    const tip = page.getByRole('tooltip');
    await expect(tip).toBeVisible();
    await expect(tip).toContainText('they work faster');
    const box = (await tip.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await stars.tap();
    await expect(tip).toBeHidden();
  });
});
