import { expect, test, type Locator, type Page } from '@playwright/test';
import { SAVE_KEY } from '../src/app/persistence';
import { B } from '../src/rules/balance';
import { deliveredSince } from '../src/rules/chain';
import type { GameState } from '../src/rules/types';
import { amount, cash, moneyRow } from './money';
import { overheadGame, seedSave, softwareGame } from './saves';

const usd = (n: number) => `$${n.toLocaleString('en-US')}`;
const dayShown = async (page: Page) => Number(await page.locator('.num-day').textContent());
const column = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

/** A confirm step's cost lines, each as [label, figure]. */
async function confirmRows(dialog: Locator): Promise<[string, string][]> {
  return dialog.locator('.money-row').evaluateAll((rows) =>
    rows.map((row) => [row.querySelector('dt')!.textContent!, row.querySelector('dd')!.textContent!] as [string, string]),
  );
}

test('a launch card, a switch to GoFreight FMS, an office upgrade and Overtime, all kept over a reload', async ({ page }) => {
  const game = softwareGame();
  const offices = game.offices.length;
  expect(offices).toBe(2);
  // The Numbers: each FMS has a price per shipment, and every monthly figure is that price × the shipments delivered in
  // the last 30 days. A switch costs the migration fee per office, plus half of Kludgeport's bills (whole months, at
  // the last 30 days' shipments) until its anniversary, 360 days after it began.
  const { legacyFms, gofreightFms } = B.software.products;
  const shipments = deliveredSince(game, game.day - B.daysPerMonth);
  expect(shipments).toBeGreaterThan(1);
  const kludgeport = game.subscriptions.find((sub) => sub.productId === 'legacyFms')!;
  const anniversary = kludgeport.startDay + 360;
  const migration = B.software.migrationFeePerOffice * offices;
  const exit = Math.round(
    B.software.earlyExitShare * Math.ceil((anniversary - game.day) / 30) * legacyFms.price * shipments,
  );
  const upfront = migration + exit;
  // Someone in Operations at the office on screen (the owner's), who holds more tasks with Kludgeport 2003 and more
  // again with GoFreight FMS.
  const here = game.employees.find((e) => e.isOwner)!.officeId;
  const clerk = game.employees.find((e) => e.officeId === here && e.dept === 'ops' && !e.isOwner)!;
  const chipLoad = (capacity: number) => new RegExp(`^\\d+/${capacity}$`);
  const salaries = game.employees.reduce((sum, e) => sum + e.salary, 0);
  // The next month end's payroll with Overtime switched on on `day`: base salary on the days already played, and the
  // 10% surcharge on the days left until that month end (whole numbers of the 30-day month).
  // The days are added in order, as payroll adds them, so a half-dollar rounds the same way.
  const overtimeSalaries = (day: number) => {
    const left = (Math.floor(day / 30) + 1) * 30 - day;
    const month = (salary: number) =>
      Array.from({ length: 30 }, (_, i) => (i < 30 - left ? salary : salary * 1.1)).reduce((a, b) => a + b, 0);
    return game.employees.reduce((sum, e) => sum + Math.round(month(e.salary) / 30), 0);
  };

  await seedSave(page, game);
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  const ops = column(page, 'Operations');
  const chip = ops.locator(`[data-chip="${clerk.id}"] .chip-load`);
  await expect(chip).toHaveText(chipLoad(clerk.capacity + legacyFms.capacityAdd));

  // The launch card holds the clock and leads to the software screen.
  const card = page.getByRole('dialog', { name: 'New software: GoFreight FMS' });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('The clock is paused');
  await card.getByRole('button', { name: 'See software' }).click();
  await expect(card).toBeHidden();
  const software = page.getByRole('dialog', { name: 'Software', exact: true });
  await expect(software).toBeVisible();
  await expect(software.locator('[data-product="legacyFms"] .sw-badge')).toHaveText('Subscribed');
  const fms = software.locator('[data-product="gofreightFms"]');
  await expect(fms.locator('.sw-badge')).toHaveText('Available');
  await expect(fms.locator('.sw-price')).toHaveText(
    `${usd(gofreightFms.price)} / shipment · about ${usd(gofreightFms.price * shipments)} / mo now`,
  );
  await expect(software.locator('.sw-total')).toHaveText(
    `Software: about ${usd(legacyFms.price * shipments)} / mo at the last 30 days' shipments`,
  );
  const day = await dayShown(page);
  const before = await cash(page);

  // The confirm lines are the Numbers', and the switch charges exactly what they add up to.
  await fms.getByRole('button', { name: 'Switch' }).click();
  const confirm = page.getByRole('dialog', { name: 'Switch to GoFreight FMS?' });
  await expect(confirm).toBeVisible();
  const rows = await confirmRows(confirm);
  expect(rows.slice(0, 4)).toEqual([
    [`Migration fee (${offices} offices × ${usd(B.software.migrationFeePerOffice)})`, `−${usd(migration)}`],
    [
      `Early-exit fee for Kludgeport 2003 (half of its bills until day ${anniversary}, at the last 30 days' shipments)`,
      `−${usd(exit)}`,
    ],
    ['You pay now', `−${usd(upfront)}`],
    [`Every month (about ${shipments} shipments × ${usd(gofreightFms.price)})`, `−${usd(gofreightFms.price * shipments)} / mo`],
  ]);
  // Net cash flow, now → after: GoFreight FMS's bill replaces Kludgeport's.
  const [label, flow] = rows[4];
  expect(label).toBe('Net cash flow');
  const [now, after] = flow.split('→').map(amount);
  expect(after - now).toBe(-(gofreightFms.price - legacyFms.price) * shipments);
  const notes = confirm.locator('.confirm-list li');
  await expect(notes).toContainText([
    `This month end also bills Kludgeport 2003: about ${usd(legacyFms.price * shipments)}.`,
    'Cut-over: Operations and Accounting in every office work 20% slower for 21 days.',
  ]);
  await confirm.getByRole('button', { name: `Switch · ${usd(upfront)}` }).click();
  await expect(confirm).toBeHidden();
  await expect(fms.locator('.sw-badge')).toHaveText('Cut-over · 21 d left');
  await expect(software.locator('[data-product="legacyFms"] .sw-badge')).toHaveText('Available');
  expect(await cash(page)).toBe(before - upfront);
  expect(await dayShown(page)).toBe(day);

  // Operations shows the cut-over, and the clerk's chip the higher capacity.
  await software.getByRole('button', { name: 'Close' }).click();
  await expect(software).toBeHidden();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(ops.locator('.fx-tag.is-cutover')).toHaveText(/^Cut-over −20% · \d+ d left$/);
  await expect(chip).toHaveText(chipLoad(clerk.capacity + gofreightFms.capacityAdd));

  // Office equipment I for the office on screen; it offers II next.
  await page.getByRole('button', { name: 'Office upgrades' }).click();
  const officeUps = page.getByRole('dialog', { name: 'Shanghai office upgrades' });
  const equipment = officeUps.locator('.up-item').filter({ hasText: 'Office equipment' });
  const levels = equipment.getByRole('img');
  await expect(levels).toHaveAttribute('aria-label', '0 of 3 levels owned');
  await expect(equipment.locator('.up-level.is-next')).toHaveAttribute('data-level', '1');
  await expect(equipment.locator('.up-cost')).toHaveText('$2,000');
  const beforeEquipment = await cash(page);
  await equipment.getByRole('button', { name: 'Buy' }).click();
  await expect(levels).toHaveAttribute('aria-label', '1 of 3 levels owned');
  await expect(equipment.locator('.up-pip.is-owned')).toHaveText(['I']);
  await expect(equipment.locator('.up-level.is-next')).toHaveAttribute('data-level', '2');
  await expect(equipment.locator('.up-cost')).toHaveText('$4,000');
  await expect(equipment.getByRole('button', { name: 'Buy' })).toBeEnabled();
  expect(await cash(page)).toBe(beforeEquipment - 2000);
  await officeUps.getByRole('button', { name: 'Close' }).click();

  // Overtime on: the Money panel shows the coming month end's payroll, 10% more for each day left until it.
  await expect(moneyRow(page, 'Salaries')).toHaveText(`−${usd(salaries)}`);
  const overtimeDay = await dayShown(page);
  const withOvertime = overtimeSalaries(overtimeDay);
  expect(withOvertime).toBeGreaterThan(salaries);
  await page.getByRole('button', { name: 'Upgrades', exact: true }).click();
  const companyUps = page.getByRole('dialog', { name: 'Company upgrades and policies' });
  const overtime = companyUps.getByRole('switch', { name: 'Overtime' });
  await expect(overtime).toHaveAttribute('aria-checked', 'false');
  await overtime.click();
  await expect(overtime).toHaveAttribute('aria-checked', 'true');
  await companyUps.getByRole('button', { name: 'Close' }).click();
  await expect(moneyRow(page, 'Salaries (+10% overtime)')).toHaveText(`−${usd(withOvertime)}`);

  // Reloading loads what the game saved: the subscription and its cut-over, the upgrade and the policy.
  await page.reload();
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(ops.locator('.fx-tag.is-cutover')).toHaveText(/^Cut-over −20% · \d+ d left$/);
  await expect(chip).toHaveText(chipLoad(clerk.capacity + gofreightFms.capacityAdd));
  await expect(moneyRow(page, 'Salaries (+10% overtime)')).toHaveText(`−${usd(withOvertime)}`);
  await page.getByRole('button', { name: 'Software', exact: true }).click();
  await expect(fms.locator('.sw-badge')).toHaveText(/^Cut-over · \d+ d left$/);
  await expect(software.locator('[data-product="legacyFms"] .sw-badge')).toHaveText('Available');
  await software.getByRole('button', { name: 'Close' }).click();
  // Shift+U opens the office upgrades of the office on screen, as its button does.
  await page.keyboard.press('Shift+U');
  await expect(officeUps).toBeVisible();
  await expect(levels).toHaveAttribute('aria-label', '1 of 3 levels owned');
  await officeUps.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Upgrades', exact: true }).click();
  await expect(overtime).toHaveAttribute('aria-checked', 'true');
  await companyUps.getByRole('button', { name: 'Close' }).click();
  const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)!) as GameState, SAVE_KEY);
  expect(stored.subscriptions.map(({ productId, endDay }) => [productId, endDay])).toEqual([
    ['legacyFms', day],
    ['gofreightFms', null],
  ]);
  expect(stored.upgrades.map(({ upgradeId, officeId, level, endDay }) => [upgradeId, officeId, level, endDay])).toEqual([
    ['officeEquipment', here, 1, null],
    ['overtime', null, 1, null],
  ]);
});

test('subscribing to an FMS ends spreadsheet overhead from the next day', async ({ page }) => {
  await seedSave(page, overheadGame());
  await page.goto('./');
  await page.getByRole('button', { name: 'Continue your company' }).click();
  await page.getByRole('button', { name: 'Pause' }).click();
  const ops = column(page, 'Operations');
  const tag = ops.getByRole('button', { name: /^Spreadsheet overhead \+\d+%$/ });
  await expect(tag).toHaveText(/^Spreadsheet overhead \+\d+%$/);

  // The tag is a button that opens Software, which says an FMS ends the overhead.
  await tag.click();
  const software = page.getByRole('dialog', { name: 'Software', exact: true });
  await expect(software.locator('.sw-hint')).toHaveText(/^Any FMS ends spreadsheet overhead \(now \+\d+% in [A-Z][a-z]+\)\.$/);
  await expect(software.locator('.sw-total')).toHaveText('No software yet: every office runs on spreadsheets.');
  await software.locator('[data-product="legacyFms"]').getByRole('button', { name: 'Subscribe' }).click();
  const confirm = page.getByRole('dialog', { name: 'Subscribe to Kludgeport 2003?' });
  await expect(confirm.locator('.confirm-list li')).toContainText(['Spreadsheet overhead ends in every office.']);
  await confirm.getByRole('button', { name: 'Subscribe', exact: true }).click();
  await expect(software.locator('[data-product="legacyFms"] .sw-badge')).toHaveText('Cut-over · 14 d left');
  await expect(software.locator('.sw-hint')).toHaveCount(0);
  await software.getByRole('button', { name: 'Close' }).click();

  // One day on: no overhead in any department, and Kludgeport 2003's cut-over on Operations.
  const day = await dayShown(page);
  await page.getByRole('button', { name: '1×' }).click();
  await expect.poll(() => dayShown(page)).toBeGreaterThan(day);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.locator('.fx-tag.is-overhead')).toHaveCount(0);
  await expect(ops.locator('.fx-tag.is-cutover')).toHaveText(/^Cut-over −20% · \d+ d left$/);
});
