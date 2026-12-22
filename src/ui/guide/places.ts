import type { GuideTargetId } from '../../rules/guidance';

/** The phone's section tabs. */
export type PhoneTab = 'offices' | 'money' | 'log';

/**
 * Where each guide target lives on the phone: the section tab to switch to first, and with `dept: 'owner'` the
 * owner's office and department sub-tab. Null for a target that is always on screen (the top bar, the map strip).
 */
export const GUIDE_PLACES: Record<GuideTargetId, { tab: PhoneTab; dept?: 'owner' } | null> = {
  map: null,
  agentPin: null,
  departments: { tab: 'offices' },
  ownerChip: { tab: 'offices', dept: 'owner' },
  workHere: { tab: 'offices' },
  hire: { tab: 'offices', dept: 'owner' },
  shortcuts: null,
  speed: null,
  deptUpgrades: { tab: 'offices' },
  officeUpgrades: { tab: 'offices' },
  companyUpgrades: null,
  software: null,
  news: null,
  // In the hiring dialog, which is over every tab.
  candidateStats: null,
  deptTabOps: { tab: 'offices' },
  deptTabAccounting: { tab: 'offices' },
};
