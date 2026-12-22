import { expect, test, type Locator, type Page } from '@playwright/test';
import type { GameState } from '../src/rules/types';
import { savedGame, seedSave } from './saves';

/**
 * GoFreight's logo on the start screen and in the end screen's demo box (design §3, GoFreight's logo): the file that
 * suits the theme, drawn, and no sideways scroll at 375 px.
 */

const LAPTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 812 };

/** The logo's files the page shows, and whether each has loaded. */
function shownFiles(logo: Locator) {
  return logo.locator('img').evaluateAll((imgs) =>
    imgs
      .filter((img) => getComputedStyle(img).display !== 'none')
      .map((img) => ({ file: img.className, drawn: (img as HTMLImageElement).naturalWidth > 0 })),
  );
}

async function noSidewaysScroll(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

/** A run that has ended, so the page opens on the end screen. */
function endedGame(reason: 'completed' | 'bankrupt'): GameState {
  const s = savedGame(reason === 'completed' ? 3599 : 400);
  s.ended = { reason, day: s.day };
  return s;
}

for (const colorScheme of ['light', 'dark'] as const) {
  const file = colorScheme === 'light' ? 'gf-logo-for-light' : 'gf-logo-for-dark';
  for (const [size, viewport] of [['laptop', LAPTOP], ['phone', PHONE]] as const) {
    test.describe(`${colorScheme}, ${size}`, () => {
      test.use({ colorScheme, viewport });

      test('the start screen ends with "A game by GoFreight"', async ({ page }) => {
        await page.goto('./');
        const card = page.locator('.screen-card');
        const line = card.locator('> .made-by');
        await expect(line).toBeVisible();
        expect(await card.evaluate((el) => el.lastElementChild?.className)).toBe('made-by');
        await expect(line.getByText('A game by GoFreight')).toBeAttached();
        await expect(line.getByRole('img')).toHaveCount(0);
        expect(await shownFiles(line.locator('.gf-logo'))).toEqual([{ file, drawn: true }]);
        await noSidewaysScroll(page);
      });

      test("the end screen's demo box shows the logo above its line", async ({ page }) => {
        await seedSave(page, endedGame('completed'));
        await page.goto('./');
        const demo = page.locator('.demo');
        const logo = demo.getByRole('img', { name: 'GoFreight' });
        await expect(logo).toBeVisible();
        expect(await shownFiles(logo)).toEqual([{ file, drawn: true }]);
        const line = demo.getByText('Real forwarders run on GoFreight. See it for real.');
        await expect(line).toBeVisible();
        // Both edges are read in one frame: the end screen can still be moving when it first shows.
        const [logoBottom, lineTop] = await demo.evaluate((box) => {
          const shown = [...box.querySelectorAll('.gf-logo img')].find((el) => el.getClientRects().length > 0)!;
          const img = shown.getBoundingClientRect();
          const text = box.querySelector('p')!.getBoundingClientRect();
          return [img.bottom, text.top];
        });
        expect(logoBottom).toBeLessThanOrEqual(lineTop);
        await noSidewaysScroll(page);
      });
    });
  }
}

test('after a bankruptcy the demo box shows the logo too', async ({ page }) => {
  await seedSave(page, endedGame('bankrupt'));
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Your company went bankrupt' })).toBeVisible();
  await expect(page.locator('.demo').getByRole('img', { name: 'GoFreight' })).toBeVisible();
});

test.describe('Traditional Chinese', () => {
  test.use({ locale: 'zh-TW', viewport: PHONE });

  test('the start screen line reads as one sentence', async ({ page }) => {
    await page.goto('./');
    const line = page.locator('.made-by');
    await expect(line.getByText('由 GoFreight 製作的遊戲')).toBeAttached();
    await expect(line.locator('.made-by-line')).toHaveText('由製作的遊戲');
    await noSidewaysScroll(page);
  });
});
