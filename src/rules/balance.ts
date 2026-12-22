/** Every tuning number in the game. Ranges are [min, max] tuples. */
export const B = {
  daysPerMonth: 30,
  daysPerYear: 360,
  runDays: 3600,
  dayMs: 1000,

  startCash: 50000,
  homeRent: 2000,
  starterAgents: { easy: 3, normal: 2, hardcore: 1 },

  owner: { speed: 1.2, capacity: 6, winRate: 0.45 },

  tasks: {
    quote: { workload: [0.5, 1], minDuration: 1, deadlineDays: 5 },
    booking: { workload: [0.75, 1.25], minDuration: 4, deadlineDays: 10 },
    arrival: { workload: [0.5, 1], minDuration: 3, deadlineDays: 8 },
    invoice: { workload: [0.25, 0.5], minDuration: 1, deadlineDays: 5 },
    charges: { workload: [0.25, 0.5], minDuration: 1, deadlineDays: 5 },
    /** An Operations task a market event adds at the office that sold the ship's shipment (§12). */
    incident: { workload: [1, 1.5], minDuration: 3, deadlineDays: 8 },
  },

  /** A task is "due soon" in the last share of its own deadline window (at least its last day). */
  dueSoonShare: 0.4,

  /** Signing costs the same as an agent contract's company value, so it doesn't change the score. */
  agents: { signCost: 5000, profitShare: 0.25, handlingDays: 5 },
  /** An agent's daily chance of sending a handling task, its local charges and the share that are exports. */
  handling: { requestPerAgentPerDay: 0.16, fee: [160, 260], exportShare: 0.5 },
  /** A new office's rent is baseRent × its country's rentMult; the home office pays homeRent. */
  offices: { openCost: 50000, baseRent: 2000 },

  roughRateFactor: 0.6,
  winClamp: [0.05, 0.95],

  /** An office's new prospects a day are newProspectPerDay × √(its lanes ÷ referenceLanes). */
  demand: { newProspectPerDay: 0.7, referenceLanes: 2, repeatPerCustomerPerDay: 0.04, exportShare: 0.6 },

  /** Billed by the player's own office at a shipment's far end, on top of the customer's invoice. */
  localCharges: [125, 225],

  margin: { base: 360, perTransitDay: 54, jitter: [0.85, 1.15] },

  penalties: { opsMissFee: 300, invoiceLateFee: 75 },

  hiring: {
    jobAdCost: 800,
    rerollCost: 400,
    candidatesPerRoll: 3,
    speed: [0.7, 1.6],
    capacity: { sales: [2, 6], ops: [4, 10], accounting: [4, 10] },
    winRate: [0.3, 0.6],
    baseSalary: { sales: 3200, ops: 3000, accounting: 2800 },
  },

  /**
   * Growth and raises (Growth and raises in the design). `potentialChance` is the chance of 1 to 5 stars to earn, and
   * each star of potential adds `potentialSalary` to the asking salary. Stars 1 to 5 come at `starDays` worked days;
   * each gives `starSpeed` of the speed hired with, `starWinRate` to Sales, and 1 capacity at the stars in
   * `capacityAtStars`. At a year end everyone gets `raiseAll`, and `raisePerStar` more for each star earned since the
   * last one; a candidate asks `askingPerYear` more for each year of the game. A star's "↑" mark shows for
   * `markDays`; when more than `sharedLogOver` people in the company earn a star on one day, they share one log line.
   */
  growth: {
    potentialChance: [0.25, 0.3, 0.25, 0.14, 0.06],
    potentialSalary: 0.02,
    starDays: [120, 300, 540, 840, 1200],
    starSpeed: 0.08,
    starWinRate: 0.02,
    capacityAtStars: [1, 3],
    raiseAll: 0.02,
    raisePerStar: 0.06,
    askingPerYear: 0.02,
    markDays: 7,
    sharedLogOver: 3,
  },

  score: { officeValue: 50000, agentContractValue: 5000 },

  ship: { kmPerDay: 750, minTransitDays: 3 },

  clock: { tickMs: 50, maxCatchUpDays: 3, maxElapsedMs: 1000 },

  /**
   * Software (§11, §14 Balance). Prices are per shipment, billed at each month end on the shipments delivered that
   * month: every one for an FMS or AI, its agents' shipments too, only the ones the company sold for an RMS.
   */
  software: {
    products: {
      legacyFms: { price: 20, capacityAdd: 2, speedMul: 0.95 },
      /** The price rises by `yearlyPriceMul` each year: round(price × mul ^ floor((day − 1) / 360)). */
      monolithFms: { price: 45, capacityAdd: 2, yearlyPriceMul: 1.1 },
      rateBinderRms: { price: 20, speedMul: 1.1 },
      /** `opsWorkloadMul` multiplies the workload of every Operations task while it acts. */
      gofreightFms: { price: 61, capacityAdd: 6, opsWorkloadMul: 0.35 },
      gofreightRms: { price: 58, speedMul: 1.15, winBonus: 0.1 },
      gofreightAi: { price: 76, speedMul: 1.15, minDurationMul: 0.5 },
    },
    /** The first days of years 3, 4 and 6, each moved by randInt(−jitterDays, jitterDays), never before day 1. */
    launch: { gofreightFms: 721, gofreightRms: 1081, gofreightAi: 1801, jitterDays: 60 },
    /** While GoFreight FMS and RMS both act. */
    combo: { marginMul: 1.05, invoiceWorkloadMul: 0.85 },
    contractDays: 360,
    /** Of ceil(daysToAnniversary / 30) × the price per shipment × the last 30 days' shipments. */
    earlyExitShare: 0.5,
    migrationFeePerOffice: 3000,
    /** On the new product's departments, for `switchDays` after a switch or `firstDays` after a first purchase. */
    cutover: { speedMul: 0.8, switchDays: 21, firstDays: 14 },
    /** Kludgeport 2003's (legacyFms) daily outage chance is chancePerYear × (year − 3) from `fromDay`; that day Ops speed × speedMul. */
    outage: { fromDay: 1081, chancePerYear: 0.01, speedMul: 0 },
  },

  /**
   * Spreadsheet overhead without an FMS, per office, from its n active shipments: a workload add of
   * min(maxAdd, fullAdd × max(0, n − free) / (full − free)). Active shipments are won and not yet done.
   */
  overhead: {
    free: 60,
    full: 240,
    fullAdd: 0.3,
    maxAdd: 0.5,
    /** From here (90 active shipments) the tag shows, the first-time log line fires and paperwork can get lost. */
    noticeable: 0.05,
    /** Daily chance per office: min(max, base + perShipment × (n − the count where overhead is noticeable)). */
    lost: { base: 0.02, perShipment: 0.0005, max: 0.15 },
    /** For saves carried over from M2, overhead and the lost chance × min(1, (day − rampFrom) / rampDays). */
    rampDays: 90,
  },

  /** Upgrades (§11): `price` and `monthly` per level; a track's amounts per level too. */
  upgrades: {
    officeEquipment: { price: [2000, 4000, 7000], monthly: [0, 0, 0], speedMul: [1.03, 1.06, 1.1] },
    espresso: { price: [1500], monthly: [100], speedMul: 1.03 },
    printer: { price: [1200], monthly: [0], speedMul: 1.08 },
    standingDesk: { price: [800], monthly: [0], speedMul: 1.1 },
    openPlan: { price: [5000], monthly: [0], speedMul: 1.08, capacityAdd: -2 },
    overtime: { price: [0], monthly: [0], salaryMul: 1.1, speedMul: 1.1 },
    website: { price: [3000, 6000], monthly: [150, 300], requestMul: [1.1, 1.2] },
    tradeShow: { price: [4000], monthly: [0], days: 90, requestMul: 1.3 },
    marketing: { price: [3000], monthly: [0], days: 60, newRequestMul: 1.5 },
    giftBaskets: { price: [2500], monthly: [0], days: 360, repeatRequestMul: 1.2 },
    discountPricing: { price: [0], monthly: [0], marginMul: 0.9, winBonus: 0.05 },
    rushRequests: { price: [0], monthly: [0], requestMul: 1.2, quoteDeadlineAdd: -1, bookingDeadlineAdd: -2 },
    cheaperBuilding: { price: [4000], monthly: [0], rentMul: 0.75, newRequestMul: 0.9 },
    wallCalendar: { price: [600], monthly: [0], lateFeeAdd: -100 },
    reminderLetters: { price: [400], monthly: [0], lateFeeAdd: -25 },
    recruiter: { price: [0], monthly: [300], candidatesAdd: 1 },
    jobBoard: { price: [1500], monthly: [0], rerollCostAdd: -200 },
    agentGala: { price: [5000], monthly: [0], days: 360, handlingMul: 1.25 },
    /** "+10% speed" on tasks whose shipment has both ends at the player's offices: their workload ÷ workloadDiv. */
    videoCalls: { price: [0], monthly: [400], unlockOffices: 2, workloadDiv: 1.1 },
    // Sales header items (play-test, 2026-12-10).
    quoteTemplates: { price: [2500], monthly: [0], quoteWorkloadMul: 0.8 },
    headsets: { price: [1200], monthly: [0], speedMul: 1.08 },
    sharedInbox: { price: [1000], monthly: [150], quoteDeadlineAdd: 1 },
    salesTraining: { price: [3000], monthly: [200], winBonus: 0.03 },
  },

  /**
   * First-time guidance (§16): the day each hidden part appears in a game with the tutorial on. Software also
   * appears the first day the spreadsheet overhead tag shows (`overhead.noticeable`).
   */
  guidance: { revealDay: { deptUpgrades: 60, officeUpgrades: 90, companyUpgrades: 120, software: 360, news: 150 } },

  /**
   * Market events (§12). Placeholders for #14; ranges are inclusive days. `firstHalfYear` and `perYear` are how many
   * events a schedule holds in days `firstDay`–360 and in each later year; `minGap` the fewest days between two
   * announcements, `sameEventGap` before one returns, `quietEnd` the run's last days with none announced and
   * `oldSaveDelay` how long an older save waits for its first. `pandemicYears` are the years one may come in.
   * A typhoon closes a neighbouring port too with `pairShare`.
   */
  events: {
    firstDay: 180, firstHalfYear: [1, 3], perYear: [3, 5], minGap: 20, sameEventGap: 360, funShare: 0.1,
    quietEnd: 30, oldSaveDelay: 30, pandemicYears: [3, 8], news: { over: 5, launch: 10 },
    offshoreKm: 250, queueDays: [3, 6],
    stuck: { lasts: [6, 10] }, drought: { warning: [14, 14], lasts: [60, 120] },
    conflict: { warning: [7, 7], lasts: [120, 240] }, strike: { warning: [10, 10], lasts: [5, 12] },
    congestion: { warning: [7, 7], lasts: [30, 60] }, typhoon: { warning: [3, 5], lasts: [2, 4], pairShare: 0.5 },
    gulls: { lasts: [2, 3] }, monster: { warning: [3, 3], lasts: [10, 20] },
    accident: { late: [5, 10] }, duck: { late: [3, 5] }, ghost: { late: [7, 7] },
    pirates: { late: [7, 14], waitDays: 10, caribbeanShare: 0.25 },
    bankrupt: { warning: [7, 7], late: [10, 20], share: 0.25, max: 12 },
    cyber: { lasts: [4, 8] },
    peak: { warning: [14, 14], lasts: [60, 60], requests: 1.3, margin: 1.15 },
    ecom: { warning: [14, 14], lasts: [120, 120], requests: 1.2 },
    tariff: { rush: [30, 45], slump: [90, 150], rushRequests: 1.4, slumpRequests: 0.75,
      pausedShare: 1 / 3, pausedAt: [0.3, 0.7], extendedShare: 0.2, extendedBy: [30, 60] },
    fuel: { warning: [7, 7], lasts: [60, 60], margin: 0.85 },
    rateWar: { warning: [14, 14], lasts: [150, 210], margin: 0.9 },
    pandemic: { warning: [14, 14], crash: 75, boom: 180, crashRequests: 0.5, boomRequests: 1.5, boomMargin: 2.5 },
    toy: { warning: [7, 7], lasts: [21, 21], requests: 1.5 }, cover: { lasts: [30, 30], newRequests: 1.25 },
  },

  /** The lowest each lever goes, whatever the effects on it. */
  effects: { minCapacity: 2, minDurationFloor: 1, minDeadlineDays: 2, minLateFee: 0 },
} as const;
