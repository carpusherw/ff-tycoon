import { expect, test, type Page } from '@playwright/test';
import { BACKUP_KEY, SAVE_KEY } from '../src/app/persistence';
import { savedGame, seedSave } from './saves';

const dayShown = async (page: Page) => Number(await page.locator('.num-day').textContent());
const staffShown = (page: Page) =>
  page.locator('.pill').filter({ has: page.getByText('staff', { exact: true }) }).locator('b');

test('new game runs', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Taipei' }).click();
  await page.keyboard.press('5');
  await expect(page.getByRole('button', { name: '5×' })).toHaveAttribute('aria-pressed', 'true');

  await expect.poll(() => dayShown(page), { timeout: 10_000 }).toBeGreaterThanOrEqual(10);
  await expect(page.locator('li.task').first()).toBeVisible();
  await expect(staffShown(page)).toHaveText('1');

  await page.getByRole('region', { name: 'Sales', exact: true }).getByRole('button', { name: /^Hire · / }).click();
  const dialog = page.getByRole('dialog', { name: 'Hiring · Sales' });
  await dialog.getByRole('button', { name: 'Hire', exact: true }).first().click();
  await expect(dialog.getByRole('status')).toContainText('Hired');
  await expect(staffShown(page)).toHaveText('2');
});

test('ships appear at sea', async ({ page }) => {
  await seedSave(page, savedGame(200));
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await expect(page.getByTestId('ship').first()).toBeVisible();
});

test('a new game over a saved run asks first and keeps a backup', async ({ page }) => {
  await seedSave(page, savedGame(200));
  await page.goto('./');
  const stored = (key: string) => page.evaluate((k) => window.localStorage.getItem(k), key);
  const raw = await stored(SAVE_KEY);

  // Singapore isn't the first city, so focus landing on it can't be the fallback to the first city button.
  const city = page.getByRole('button', { name: 'Singapore' });
  const dialog = page.getByRole('dialog', { name: 'Start a new game? Your current run (Year 1, Day 200) will be replaced.' });
  await city.click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(city).toBeFocused();

  await city.click();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(city).toBeFocused();
  expect(await stored(SAVE_KEY)).toBe(raw);
  expect(await stored(BACKUP_KEY)).toBeNull();

  await page.getByRole('button', { name: 'Taipei' }).click();
  await dialog.getByRole('button', { name: 'Start new game' }).click();
  await expect(page.getByRole('group', { name: 'Game speed' })).toBeVisible();
  expect(await stored(BACKUP_KEY)).toBe(raw);
  expect(await stored(SAVE_KEY)).not.toBe(raw);
});

test('end screen offers the demo', async ({ page }) => {
  await seedSave(page, savedGame(3599));
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await expect(page.getByRole('button', { name: '1×' })).toHaveAttribute('aria-pressed', 'true');
  // 8 s: the last day takes 1 s at 1×, then the fireworks (2.5 s) and the fade (0.6 s), plus slack for slow runners.
  await expect(page.getByRole('heading', { name: 'Ten years in business!' })).toBeVisible({ timeout: 8_000 });
  const demo = page.getByRole('link', { name: 'Book a demo with GoFreight' });
  await expect(demo).toHaveAttribute('href', 'https://gofreight.com/get-demo?utm_campaign=62635067-ff-tycoon-launch&utm_source=ff-tycoon&utm_medium=game&utm_content=end-screen');
  await expect(demo).toHaveAttribute('target', '_blank');
  await expect(demo).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('.demo').getByRole('img', { name: 'GoFreight' })).toBeVisible();
});

test('survives broken storage', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new Error('storage is blocked');
    };
  });
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Start your forwarding company' })).toBeVisible();
  await page.getByRole('button', { name: 'Taipei' }).click();
  await expect(page.getByRole('group', { name: 'Game speed' })).toBeVisible();
  await expect.poll(() => dayShown(page), { timeout: 5_000 }).toBeGreaterThanOrEqual(1);
});

test('a dialog opened by a key gives focus back without opening a tooltip; Tab and hover still do', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Taipei' }).click();
  const tip = page.locator('.tooltip:not([hidden])');
  const opsHire = page.locator('[data-hire-dept="ops"]');

  // Shift+O opens hiring for Operations; Escape gives focus back to its Hire button, with no tooltip over it.
  await page.keyboard.press('Shift+O');
  await expect(page.getByRole('dialog', { name: 'Hiring · Operations' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opsHire).toBeFocused();
  await expect(tip).toHaveCount(0);

  // W and U from there: the software screen and the company upgrades give focus back the same way.
  for (const [key, name] of [
    ['w', 'Software'],
    ['u', 'Company upgrades and policies'],
  ]) {
    await page.keyboard.press(key);
    await expect(page.getByRole('dialog', { name, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(opsHire).toBeFocused();
    await expect(tip).toHaveCount(0);
  }

  // Tab onto the button still shows its tooltip.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(opsHire).toBeFocused();
  await expect(tip).toContainText('Post a job ad for Operations');

  // And so does hover.
  await page.keyboard.press('Escape');
  await expect(tip).toHaveCount(0);
  await page.locator('[data-hire-dept="sales"]').hover();
  await expect(tip).toContainText('Post a job ad for Sales');
});
