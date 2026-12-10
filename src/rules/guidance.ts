/**
 * First-time guidance (§16): the parts of the screen that start hidden for a new player and appear on fixed days,
 * each with a note and a "new" dot. `deptUpgrades` covers every department header's items and the hiring dialog's
 * offers.
 */
export const GUIDE_PARTS = ['deptUpgrades', 'officeUpgrades', 'companyUpgrades', 'software'] as const;
export type GuidePart = (typeof GUIDE_PARTS)[number];
