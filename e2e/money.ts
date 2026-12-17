/** Reading the Money panel, for the specs that check what a purchase or a payment cost. */
import type { Page } from '@playwright/test';

/** A figure as shown ("−$1,234", "+$5 / mo") back to a number. */
export const amount = (text: string) => Number(text.replace(/[^\d−-]/g, '').replace('−', '-'));
/** A row of the Money panel by its label. */
export const moneyRow = (page: Page, label: string | RegExp) =>
  page.locator('.side .money-row').filter({ has: page.locator('dt', { hasText: label }) }).locator('dd');
export const cash = async (page: Page) => amount((await moneyRow(page, 'Cash on hand').textContent())!);
