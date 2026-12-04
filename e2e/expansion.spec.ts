import { expect, test, type Locator, type Page } from '@playwright/test';
import { SAVE_KEY } from '../src/app/persistence';
import type { GameState } from '../src/rules/types';
import { savedGame, seedSave } from './saves';

/** Clicks the middle of an element, as a player aims at a pin's head or a port's dot. */
async function clickMiddle(page: Page, target: Locator): Promise<void> {
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const portDot = (page: Page, port: string) => page.locator(`.port-btn[data-port="${port}"] circle.port`);
const pinHead = (page: Page, port: string) => page.locator(`.pin[data-port="${port}"] .pin-focus`);
const switcher = (page: Page) => page.getByRole('group', { name: 'Offices' });
const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

test('expanding from the map: sign an agent, open an office there, and both survive a reload', async ({ page }) => {
  // A Shanghai company on day 500 with eleven agents, one office and over $150,000: Durban is not covered yet.
  // Eleven since M3's spreadsheet overhead: from day 408 the office has more than 30 active shipments, the small
  // extra work shifts every later task and sale, and on day 480 the careful player has the cash to sign Mumbai.
  await seedSave(page, savedGame(500));
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.locator('.map-legend')).toContainText('Your offices · 1');
  await expect(page.locator('.map-legend')).toContainText('Agents · 11');
  // With one office the office row shows only that office, for the Office upgrades button at its end.
  await expect(switcher(page).locator('.office-tab')).toHaveCount(1);
  await expect(switcher(page).getByRole('button', { name: 'Previous office' })).toHaveCount(0);

  // An uncovered port opens its popup; Sign agent puts a named agent pin there.
  await clickMiddle(page, portDot(page, 'DUR'));
  const popup = page.getByRole('dialog', { name: 'Durban' });
  await expect(popup).toBeVisible();
  await popup.getByRole('button', { name: 'Sign agent · $5,000' }).click();
  const signed = popup.getByRole('status').filter({ hasText: /^Signed .+ ✓$/ });
  await expect(signed).toBeVisible();
  const name = (await signed.textContent())!.replace(/^Signed (.+) ✓$/, '$1');
  const agentPin = page.locator('.pin[data-testid="pin-agent"][data-port="DUR"]');
  await expect(agentPin).toHaveAttribute('aria-label', `Durban: agent ${name}`);
  await expect(agentPin.locator('.pin-sub')).toHaveText(name);
  await expect(page.locator('.map-legend')).toContainText('Agents · 12');
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();

  // That agent pin opens its own popup; Open office closes it and puts the new office on screen.
  await clickMiddle(page, pinHead(page, 'DUR'));
  await expect(popup).toBeVisible();
  await expect(popup).toContainText(`Agent: ${name}`);
  await popup.getByRole('button', { name: 'Open office · $50,000' }).click();
  await expect(popup).toBeHidden();
  await expect(page.locator('.pin[data-testid="pin-office"][data-port="DUR"]')).toHaveAttribute('aria-current', 'true');
  await expect(switcher(page)).toBeVisible();
  await expect(switcher(page).getByRole('button', { name: /Durban/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(switcher(page).getByRole('button', { name: /Shanghai/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.map-legend')).toContainText('Your offices · 2');

  // The new office's columns are empty, and Work here moves the owner into it.
  for (const dept of ['Sales', 'Operations', 'Accounting']) {
    await expect(column(page, dept).locator('.dept-empty'), dept).toBeVisible();
    await expect(column(page, dept).locator('li.task'), dept).toHaveCount(0);
  }
  const ops = column(page, 'Operations');
  await ops.getByRole('button', { name: 'Work here' }).click();
  // The owner's own chip takes Work here's place at the front of the staff row.
  await expect(ops.locator('.staff > li').first().locator('.chip.is-owner')).toBeVisible();
  await expect(ops.getByRole('button', { name: 'Work here' })).toHaveCount(0);
  await expect(ops.locator('.dept-empty')).toHaveCount(0);
  await expect(switcher(page).getByRole('button', { name: /Durban/ }).locator('.star')).toBeVisible();
  await expect(switcher(page).getByRole('button', { name: /Shanghai/ }).locator('.star')).toHaveCount(0);

  // An own-office pin switches office straight away, with no popup.
  await clickMiddle(page, pinHead(page, 'SHA'));
  await expect(switcher(page).getByRole('button', { name: /Shanghai/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.pin[data-port="SHA"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // Reloading loads what the game saved: both offices, the agent, and the owner in Durban.
  await page.reload();
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.locator('.map-legend')).toContainText('Your offices · 2');
  await expect(page.locator('.map-legend')).toContainText('Agents · 12');
  await expect(page.locator('.pin[data-testid="pin-office"][data-port="DUR"]')).toBeVisible();
  await expect(switcher(page).getByRole('button', { name: /Durban/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(switcher(page).getByRole('button', { name: /Shanghai/ })).toHaveAttribute('aria-pressed', 'false');
  // The office's pin stands in for the agent's, so the stored game shows the agent is still there: the one signed,
  // at Durban, beside the Durban office.
  const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)!) as GameState, SAVE_KEY);
  expect(stored.agents.filter((a) => a.portId === 'DUR').map((a) => a.name)).toEqual([name]);
  expect(stored.offices.filter((o) => o.portId === 'DUR')).toHaveLength(1);
  expect(stored.agents).toHaveLength(12);
});
