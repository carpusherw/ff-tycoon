/**
 * The software products and upgrades the player can buy (§11). For now only their ids and each product's category;
 * what each one does comes with the effects fold.
 */

export type Category = 'fms' | 'rms' | 'ai';

export const PRODUCT_IDS = [
  'legacyFms',
  'monolithFms',
  'rateBinderRms',
  'gofreightFms',
  'gofreightRms',
  'gofreightAi',
] as const;
export type ProductId = (typeof PRODUCT_IDS)[number];
export type GoFreightId = 'gofreightFms' | 'gofreightRms' | 'gofreightAi';

/** A company has at most one open subscription in each category. */
export const CATEGORY_OF: Record<ProductId, Category> = {
  legacyFms: 'fms',
  monolithFms: 'fms',
  rateBinderRms: 'rms',
  gofreightFms: 'fms',
  gofreightRms: 'rms',
  gofreightAi: 'ai',
};

export const UPGRADE_IDS = [
  'officeEquipment',
  'espresso',
  'printer',
  'standingDesk',
  'openPlan',
  'overtime',
  'website',
  'tradeShow',
  'marketing',
  'giftBaskets',
  'discountPricing',
  'rushRequests',
  'cheaperBuilding',
  'wallCalendar',
  'reminderLetters',
  'recruiter',
  'jobBoard',
  'agentGala',
  'videoCalls',
] as const;
export type UpgradeId = (typeof UPGRADE_IDS)[number];
