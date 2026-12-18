import { B } from './balance';
import type { Effect } from './effects';
import type { DeptKey } from './types';

/**
 * The software products and upgrades the player can buy (§11): their ids, shape, place and what each effect
 * changes. Every amount comes from `B`; the effects fold (effects.ts) turns what the player owns into effects.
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
  'quoteTemplates',
  'headsets',
  'sharedInbox',
  'salesTraining',
] as const;
export type UpgradeId = (typeof UPGRADE_IDS)[number];

/**
 * A software product. Its effects act company-wide while a subscription to it acts. `covers` is the departments it
 * serves, which its cut-over slows; GoFreight AI covers none itself and acts on what its GoFreight parents cover.
 * `name` is a proper name, the same in every language.
 */
export interface Product { id: ProductId; category: Category; maker: 'rival' | 'gofreight'; name: string;
  covers: readonly DeptKey[]; effects: readonly Effect[] }

const SW = B.software.products;

export const PRODUCTS: Record<ProductId, Product> = {
  legacyFms: {
    id: 'legacyFms',
    category: 'fms',
    maker: 'rival',
    name: 'Kludgeport 2003',
    covers: ['ops'],
    effects: [
      { lever: 'capacity', op: 'add', amount: SW.legacyFms.capacityAdd, depts: ['ops'] },
      { lever: 'speed', op: 'mul', amount: SW.legacyFms.speedMul, depts: ['ops'] },
    ],
  },
  monolithFms: {
    id: 'monolithFms',
    category: 'fms',
    maker: 'rival',
    name: 'Gravalith Suite',
    covers: ['ops', 'accounting'],
    effects: [{ lever: 'capacity', op: 'add', amount: SW.monolithFms.capacityAdd, depts: ['ops', 'accounting'] }],
  },
  rateBinderRms: {
    id: 'rateBinderRms',
    category: 'rms',
    maker: 'rival',
    name: 'Mothbinder',
    covers: ['sales'],
    effects: [{ lever: 'speed', op: 'mul', amount: SW.rateBinderRms.speedMul, depts: ['sales'] }],
  },
  gofreightFms: {
    id: 'gofreightFms',
    category: 'fms',
    maker: 'gofreight',
    name: 'GoFreight FMS',
    covers: ['ops', 'accounting'],
    effects: [
      { lever: 'capacity', op: 'add', amount: SW.gofreightFms.capacityAdd, depts: ['ops', 'accounting'] },
      { lever: 'workload', op: 'mul', amount: SW.gofreightFms.opsWorkloadMul, depts: ['ops'] },
    ],
  },
  gofreightRms: {
    id: 'gofreightRms',
    category: 'rms',
    maker: 'gofreight',
    name: 'GoFreight RMS',
    covers: ['sales'],
    effects: [
      { lever: 'speed', op: 'mul', amount: SW.gofreightRms.speedMul, depts: ['sales'] },
      { lever: 'winChance', op: 'add', amount: SW.gofreightRms.winBonus, depts: ['sales'] },
    ],
  },
  gofreightAi: {
    id: 'gofreightAi',
    category: 'ai',
    maker: 'gofreight',
    name: 'GoFreight AI',
    covers: [],
    effects: [
      { lever: 'speed', op: 'mul', amount: SW.gofreightAi.speedMul, depts: 'covered' },
      { lever: 'minDuration', op: 'mul', amount: SW.gofreightAi.minDurationMul, depts: 'covered' },
    ],
  },
};

/** GoFreight AI's parents: the departments they cover are the ones AI acts on. */
export const AI_PARENTS: readonly ProductId[] = ['gofreightFms', 'gofreightRms'];

/** What GoFreight FMS and RMS do together, while both act (§11 A+B). */
export const COMBO_EFFECTS: readonly Effect[] = [
  { lever: 'margin', op: 'mul', amount: B.software.combo.marginMul },
  { lever: 'workload', op: 'mul', amount: B.software.combo.invoiceWorkloadMul, kinds: ['invoice'] },
];

/** What a new product's cut-over does on the departments it covers. */
export const CUTOVER_EFFECT: Effect = { lever: 'speed', op: 'mul', amount: B.software.cutover.speedMul };

/**
 * An upgrade. `where` is where it's bought: an office, one department of an office (`dept`, a header item), the
 * company or the hiring dialog. `effects` holds each level's effects (a track has several levels). A timed item acts
 * `days` played days; `unlockOffices` is how many offices it needs. A header item acts only in its `dept`.
 */
export interface Upgrade { id: UpgradeId; shape: 'single' | 'track' | 'timed' | 'policy';
  where: 'office' | 'dept' | 'company' | 'hiring'; dept?: DeptKey; levels: number; days?: number;
  unlockOffices?: number; effects: readonly (readonly Effect[])[] }

const UP = B.upgrades;
const requests = (amount: number): Effect[] => [
  { lever: 'newRequests', op: 'mul', amount },
  { lever: 'repeatRequests', op: 'mul', amount },
];

export const UPGRADES: Record<UpgradeId, Upgrade> = {
  officeEquipment: {
    id: 'officeEquipment', shape: 'track', where: 'office', levels: 3,
    effects: UP.officeEquipment.speedMul.map((amount) => [{ lever: 'speed', op: 'mul', amount }]),
  },
  espresso: {
    id: 'espresso', shape: 'single', where: 'office', levels: 1,
    effects: [[{ lever: 'speed', op: 'mul', amount: UP.espresso.speedMul }]],
  },
  printer: {
    id: 'printer', shape: 'single', where: 'dept', dept: 'accounting', levels: 1,
    effects: [[{ lever: 'speed', op: 'mul', amount: UP.printer.speedMul }]],
  },
  standingDesk: {
    id: 'standingDesk', shape: 'single', where: 'company', levels: 1,
    effects: [[{ lever: 'speed', op: 'mul', amount: UP.standingDesk.speedMul, ownerOnly: true }]],
  },
  openPlan: {
    id: 'openPlan', shape: 'single', where: 'office', levels: 1,
    effects: [[
      { lever: 'speed', op: 'mul', amount: UP.openPlan.speedMul },
      { lever: 'capacity', op: 'add', amount: UP.openPlan.capacityAdd },
    ]],
  },
  overtime: {
    id: 'overtime', shape: 'policy', where: 'company', levels: 1,
    effects: [[
      { lever: 'salary', op: 'mul', amount: UP.overtime.salaryMul },
      { lever: 'speed', op: 'mul', amount: UP.overtime.speedMul },
    ]],
  },
  website: {
    id: 'website', shape: 'track', where: 'office', levels: 2,
    effects: UP.website.requestMul.map(requests),
  },
  tradeShow: {
    id: 'tradeShow', shape: 'timed', where: 'office', levels: 1, days: UP.tradeShow.days,
    effects: [requests(UP.tradeShow.requestMul)],
  },
  marketing: {
    id: 'marketing', shape: 'timed', where: 'office', levels: 1, days: UP.marketing.days,
    effects: [[{ lever: 'newRequests', op: 'mul', amount: UP.marketing.newRequestMul }]],
  },
  giftBaskets: {
    id: 'giftBaskets', shape: 'timed', where: 'company', levels: 1, days: UP.giftBaskets.days,
    effects: [[{ lever: 'repeatRequests', op: 'mul', amount: UP.giftBaskets.repeatRequestMul }]],
  },
  discountPricing: {
    id: 'discountPricing', shape: 'policy', where: 'company', levels: 1,
    effects: [[
      { lever: 'margin', op: 'mul', amount: UP.discountPricing.marginMul },
      { lever: 'winChance', op: 'add', amount: UP.discountPricing.winBonus },
    ]],
  },
  rushRequests: {
    id: 'rushRequests', shape: 'policy', where: 'company', levels: 1,
    effects: [[
      ...requests(UP.rushRequests.requestMul),
      { lever: 'deadline', op: 'add', amount: UP.rushRequests.quoteDeadlineAdd, kinds: ['quote'] },
      { lever: 'deadline', op: 'add', amount: UP.rushRequests.bookingDeadlineAdd, kinds: ['booking'] },
    ]],
  },
  cheaperBuilding: {
    id: 'cheaperBuilding', shape: 'single', where: 'office', levels: 1,
    effects: [[
      { lever: 'rent', op: 'mul', amount: UP.cheaperBuilding.rentMul },
      { lever: 'newRequests', op: 'mul', amount: UP.cheaperBuilding.newRequestMul },
    ]],
  },
  wallCalendar: {
    id: 'wallCalendar', shape: 'single', where: 'dept', dept: 'ops', levels: 1,
    effects: [[{ lever: 'lateFee', op: 'add', amount: UP.wallCalendar.lateFeeAdd }]],
  },
  reminderLetters: {
    id: 'reminderLetters', shape: 'single', where: 'dept', dept: 'accounting', levels: 1,
    effects: [[{ lever: 'lateFee', op: 'add', amount: UP.reminderLetters.lateFeeAdd }]],
  },
  recruiter: {
    id: 'recruiter', shape: 'single', where: 'hiring', levels: 1,
    effects: [[{ lever: 'candidatesPerRoll', op: 'add', amount: UP.recruiter.candidatesAdd }]],
  },
  jobBoard: {
    id: 'jobBoard', shape: 'single', where: 'hiring', levels: 1,
    effects: [[{ lever: 'rerollCost', op: 'add', amount: UP.jobBoard.rerollCostAdd }]],
  },
  agentGala: {
    id: 'agentGala', shape: 'timed', where: 'company', levels: 1, days: UP.agentGala.days,
    effects: [[{ lever: 'handlingRate', op: 'mul', amount: UP.agentGala.handlingMul }]],
  },
  videoCalls: {
    id: 'videoCalls', shape: 'single', where: 'company', levels: 1, unlockOffices: UP.videoCalls.unlockOffices,
    effects: [[{ lever: 'workload', op: 'mul', amount: 1 / UP.videoCalls.workloadDiv, bothEndsOwn: true }]],
  },
  quoteTemplates: {
    id: 'quoteTemplates', shape: 'single', where: 'dept', dept: 'sales', levels: 1,
    effects: [[{ lever: 'workload', op: 'mul', amount: UP.quoteTemplates.quoteWorkloadMul, kinds: ['quote'] }]],
  },
  headsets: {
    id: 'headsets', shape: 'single', where: 'dept', dept: 'sales', levels: 1,
    effects: [[{ lever: 'speed', op: 'mul', amount: UP.headsets.speedMul, depts: ['sales'] }]],
  },
  sharedInbox: {
    id: 'sharedInbox', shape: 'single', where: 'dept', dept: 'sales', levels: 1,
    effects: [[{ lever: 'deadline', op: 'add', amount: UP.sharedInbox.quoteDeadlineAdd, kinds: ['quote'] }]],
  },
  salesTraining: {
    id: 'salesTraining', shape: 'single', where: 'dept', dept: 'sales', levels: 1,
    effects: [[{ lever: 'winChance', op: 'add', amount: UP.salesTraining.winBonus }]],
  },
};
