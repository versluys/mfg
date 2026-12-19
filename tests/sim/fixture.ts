// Small test shops for the sim's unit tests. Owned by the Sim agent.
// Every number here is a test value chosen to make a rule visible, not game data. The real starting
// shop comes from src/data/ (Designer, issue #13).
import type { BoardSettings, BuyerProfile, CustomerProfile, RivalProfile } from '../../src/data/types';
import type { Job, PartFamily, RouteStep, StartingShop, Station } from '../../src/shared/game';
import type { ScenarioRules } from '../../src/sim/index';

export const station = (p: Partial<Station> & Pick<Station, 'id' | 'process'>): Station => ({
  name: p.id,
  kind: 'machine',
  hoursPerTurn: 40,
  setupHours: 0,
  batchSize: 1,
  needsOperator: true,
  costPerTurn: 0,
  ...p,
});

export const stepAt = (process: string, hoursPerPart: number, extra: Partial<RouteStep> = {}): RouteStep => ({
  process,
  hoursPerPart,
  baseDefectRate: 0,
  onDefect: 'scrap',
  required: true,
  ...extra,
});

export const wonJob = (id: string, family: string, quantity: number): Job => ({
  id,
  offer: id,
  customer: 'C1',
  family,
  quantity,
  pricePerPart: 100,
  promiseDay: 999,
  status: 'won',
});

/**
 * A printer that runs unattended around the clock (140 h a week) feeding one-shift post-processing:
 * bench 1.25 h per part (32 parts a week), mill 0.5 h (80 a week), inspection 0.4 h on 15 h (37.5 a
 * week). The printer can make 56 parts a week. Releasing 50 a week overloads the bench first.
 */
export function miniShop(jobs = 20, perJob = 50): StartingShop {
  const bracket: PartFamily = {
    id: 'bracket',
    name: 'Bracket',
    material: '17-4PH',
    materialCostPerPart: 10,
    route: [stepAt('print', 2.5), stepAt('bench', 1.25), stepAt('mill', 0.5), stepAt('inspect', 0.4)],
  };
  return {
    cash: 100_000,
    stations: [
      station({ id: 'printer', process: 'print', hoursPerTurn: 140, needsOperator: false, setupHours: 3, setupOn: 'material', costPerTurn: 2800 }),
      station({ id: 'bench', process: 'bench', kind: 'bench' }),
      station({ id: 'mill', process: 'mill', setupHours: 2, costPerTurn: 600 }),
      station({ id: 'inspect', process: 'inspect', kind: 'inspection', hoursPerTurn: 15 }),
    ],
    crew: { bench: 1, mill: 1, inspect: 1 },
    overheadPerTurn: 1000,
    families: [bracket],
    customers: [],
    offers: [],
    jobs: Array.from({ length: jobs }, (_, i) => wonJob(`J${i + 1}`, 'bracket', perJob)),
  };
}

/** Bench (1 h a part, 8 parts a day) feeding a furnace that runs 10 h cycles around the clock. */
export function furnaceShop(opts: { partsPerLoad?: number; batchSize?: number; quantities: number[] }): StartingShop {
  const fam: PartFamily = {
    id: 'nozzle',
    name: 'Nozzle',
    materialCostPerPart: 0,
    route: [stepAt('bench', 1), stepAt('stress', 0, opts.partsPerLoad ? { partsPerLoad: opts.partsPerLoad } : {}), stepAt('inspect', 0.1)],
  };
  return {
    cash: 0,
    stations: [
      station({ id: 'bench', process: 'bench', kind: 'bench' }),
      station({ id: 'furnace', process: 'stress', kind: 'furnace', hoursPerTurn: 168, needsOperator: false, batchSize: opts.batchSize ?? 6, cycleHours: 10 }),
      station({ id: 'inspect', process: 'inspect', kind: 'inspection' }),
    ],
    crew: { bench: 1, inspect: 1 },
    overheadPerTurn: 0,
    families: [fam],
    customers: [],
    offers: [],
    jobs: opts.quantities.map((q, i) => wonJob(`F${i + 1}`, 'nozzle', q)),
  };
}

/**
 * A one-bench shop for the cash rules (issue #6). The bench makes 40 widgets a week (1 h each, one
 * person, 40 h). Each job is 40 widgets at $100: $4,000 invoiced against $800 of material and one
 * week of costs ($200 station, $300 overhead, $1,000 wage), so every job clears $1,700. The shop
 * starts with $5,000 and is paid 30 days after it ships.
 */
export function cashShop(jobs = 8, extra: Partial<Job>[] = []): StartingShop {
  const widget: PartFamily = { id: 'widget', name: 'Widget', materialCostPerPart: 20, route: [stepAt('bench', 1)] };
  return {
    cash: 5_000,
    stations: [station({ id: 'bench', name: 'Bench', process: 'bench', kind: 'bench', costPerTurn: 200, purchasePrice: 2_000 })],
    crew: { bench: 1 },
    overheadPerTurn: 300,
    families: [widget],
    customers: [{ id: 'C1', name: 'Customer one', deliveryScore: 0.8 }],
    offers: [],
    jobs: Array.from({ length: jobs }, (_, i) => ({ ...wonJob(`J${i + 1}`, 'widget', 40), ...(extra[i] ?? {}) })),
  };
}

/** Customer one asks for widgets at the start and every second week after, and pays at most $100 a part. */
export const widgetProfile = (p: Partial<CustomerProfile> = {}): CustomerProfile => ({
  customer: 'C1',
  family: 'widget',
  firstOfferTurn: 0,
  everyTurns: 2,
  quantity: 40,
  quantityRange: [20, 60],
  needAfterDays: 14,
  openTurns: 2,
  maxPricePerPart: 100,
  priceSensitivity: 0.5,
  escapeCostsNextOrder: false,
  ...p,
});

/** The scenario data that goes with cashShop: one wage, one hire option, net-30. */
export const cashRules = (profiles: CustomerProfile[] = []): ScenarioRules => ({
  wages: { bench: 1_000 },
  hireOptions: [{ role: 'Technician', station: 'bench', wagePerTurn: 1_000 }],
  customerProfiles: profiles,
  paymentTermsDays: 30,
  secondShiftPremium: 0.2,
  overtimeRate: 1.5,
});

/**
 * A two-station shop for the shift rules (issue #54): a bench with room for two people at once and a
 * mill with room for one, each 40 h a week per person. Blocks are 1 h a part at the mill; brackets
 * are 1 h a part at the bench. No material cost, so the ledger shows only people and overtime.
 */
export function shiftShop(jobs: { family: 'block' | 'bracket'; quantity: number }[] = []): StartingShop {
  return {
    cash: 50_000,
    stations: [
      station({ id: 'bench', name: 'Bench', process: 'bench', kind: 'bench', peoplePerShift: 2 }),
      station({ id: 'mill', name: 'Mill', process: 'mill', peoplePerShift: 1 }),
    ],
    crew: { bench: 1, mill: 1 },
    overheadPerTurn: 0,
    families: [
      { id: 'block', name: 'Block', materialCostPerPart: 0, route: [stepAt('mill', 1)] },
      { id: 'bracket', name: 'Bracket', materialCostPerPart: 0, route: [stepAt('bench', 1)] },
    ],
    customers: [],
    offers: [],
    jobs: jobs.map((j, i) => wonJob(`S${i + 1}`, j.family, j.quantity)),
  };
}

/** Wages for shiftShop: a technician at $1,500 and a machinist at $1,700, second shift 20% more, overtime at 1.5. */
export const shiftRules = (): ScenarioRules => ({
  wages: { bench: 1_500, mill: 1_700 },
  hireOptions: [
    { role: 'Technician', station: 'bench', wagePerTurn: 1_500 },
    { role: 'Machinist', station: 'mill', wagePerTurn: 1_700 },
  ],
  customerProfiles: [],
  paymentTermsDays: 30,
  secondShiftPremium: 0.2,
  overtimeRate: 1.5,
});

/**
 * A three-station shop for the yield rules (issue #5): a mill, a bench and an inspection station, one
 * person and 40 h a week each. A part takes 1 h at the mill, 1 h at the bench and 0.5 h to inspect.
 * Mill defects are scrap; bench defects are reworked at the bench. The rates and the catch rate are
 * the test's to set: 0 and 1 make a rule certain, which no real number would be.
 */
export function yieldShop(o: { millDefect?: number; benchDefect?: number; catchRate?: number; jobs?: { quantity: number; promiseDay?: number }[]; material?: number } = {}): StartingShop {
  const part: PartFamily = {
    id: 'part',
    name: 'Part',
    materialCostPerPart: o.material ?? 10,
    route: [
      stepAt('mill', 1, { label: 'machining', baseDefectRate: o.millDefect ?? 0 }),
      stepAt('bench', 1, { label: 'hand finish', baseDefectRate: o.benchDefect ?? 0, onDefect: 'rework', reworkToStep: 1 }),
      stepAt('inspect', 0.5, { label: 'inspection', catchRate: o.catchRate ?? 1, required: false }),
    ],
  };
  return {
    cash: 10_000,
    stations: [
      station({ id: 'mill', name: 'Mill', process: 'mill' }),
      station({ id: 'bench', name: 'Bench', process: 'bench', kind: 'bench' }),
      station({ id: 'inspect', name: 'Inspection', process: 'inspect', kind: 'inspection' }),
    ],
    crew: { mill: 1, bench: 1, inspect: 1 },
    overheadPerTurn: 0,
    families: [part],
    customers: [{ id: 'C1', name: 'Client', deliveryScore: 0.8 }],
    offers: [],
    jobs: (o.jobs ?? [{ quantity: 8 }]).map((j, i) => ({ ...wonJob(`Y${i + 1}`, 'part', j.quantity), promiseDay: j.promiseDay ?? 999 })),
  };
}

/** Rules for yieldShop: no wages, net-30 unless said, and the three yield numbers. */
export const yieldRules = (o: Partial<ScenarioRules> = {}): ScenarioRules => ({
  wages: {},
  hireOptions: [],
  customerProfiles: [],
  paymentTermsDays: 30,
  secondShiftPremium: 0.2,
  overtimeRate: 1.5,
  defectLoadRise: 0,
  changeoverDefectFactor: 1,
  escapeReportDays: 10,
  ...o,
});

/**
 * A bench and a saw for shared labor (issue #77). The saw has no people of its own: the bench's
 * technicians run it, one at a time. A cut part takes 1 h at the saw and then 1 h at the bench; a
 * filed part only 1 h at the bench. The mill stands apart with its own machinist.
 */
export function sawShop(jobs: { family: 'cut' | 'filed' | 'block'; quantity: number }[] = [], technicians = 1): StartingShop {
  return {
    cash: 50_000,
    stations: [
      station({ id: 'saw', name: 'Saw', process: 'saw', peoplePerShift: 1, crewFrom: 'bench' }),
      station({ id: 'bench', name: 'Bench', process: 'bench', kind: 'bench', peoplePerShift: 2 }),
      station({ id: 'mill', name: 'Mill', process: 'mill', peoplePerShift: 1 }),
    ],
    crew: { bench: technicians, mill: 1 },
    overheadPerTurn: 0,
    families: [
      { id: 'cut', name: 'Cut part', materialCostPerPart: 0, route: [stepAt('saw', 1), stepAt('bench', 1)] },
      { id: 'filed', name: 'Filed part', materialCostPerPart: 0, route: [stepAt('bench', 1)] },
      { id: 'block', name: 'Block', materialCostPerPart: 0, route: [stepAt('mill', 1)] },
    ],
    customers: [],
    offers: [],
    jobs: jobs.map((j, i) => wonJob(`W${i + 1}`, j.family, j.quantity)),
  };
}

/**
 * A one-bench shop for the board (issue #90). The owner works the bench, 40 h a week, a widget an hour.
 * No defects, so every delivery is clean unless it is late.
 */
export function boardShop(): StartingShop {
  const widget: PartFamily = { id: 'widget', name: 'Widget', materialCostPerPart: 20, route: [stepAt('bench', 1)] };
  return {
    cash: 20_000,
    stations: [station({ id: 'bench', name: 'Bench', process: 'bench', kind: 'bench', peoplePerShift: 1 })],
    crew: { bench: 1 },
    overheadPerTurn: 0,
    families: [widget],
    customers: [],
    offers: [],
    jobs: [],
  };
}

export const boardSettings = (o: Partial<BoardSettings> = {}): BoardSettings => ({
  riskMarkup: 0.5,
  newShopScore: 0.8,
  scoreWindow: 10,
  startReach: 0.5,
  reachPerSellingHour: 0.01,
  reachLostPerIdleWeek: 0.05,
  earnedSize: 2.5,
  earnedSizeRange: [0.5, 1.5],
  earnedSoonerAt: 0.9,
  earnedSlowerBelow: 0.7,
  awardsKept: 3,
  ...o,
});

/** A buyer of 20 widgets every 2 weeks from the start, needed in 28 days, bids open for 2 reviews, $50 a late day. */
export const buyerOf = (o: Partial<BuyerProfile> = {}): BuyerProfile => ({
  customer: 'B1',
  family: 'widget',
  firstRequestTurn: 0,
  everyTurns: 2,
  quantity: 20,
  quantityRange: [20, 20],
  needAfterDays: 28,
  openTurns: 2,
  dailyCostOfDelay: 50,
  knowsAt: 0.5,
  maxPricePerPart: 110,
  priceSensitivity: 0,
  escapeCostsNextOrder: false,
  ...o,
});

/**
 * Another shop with nothing left to chance: its other work is a fixed share of its hours and it always
 * ships on time. $100 a widget when empty, 50% dearer when full, 1 h a widget on 100 h a week.
 */
export const rivalOf = (o: Partial<RivalProfile> = {}): RivalProfile => ({
  id: 'R1',
  name: 'Other shop',
  processes: ['bench'],
  families: ['widget'],
  capacityPerTurn: 100,
  hoursPerPart: { widget: 1 },
  basePricePerPart: { widget: 100 },
  priceRise: 0.5,
  waitDaysAtHalf: 4,
  otherWork: [0.5, 0.5],
  reliability: 0.999999,
  lateDays: [5, 5],
  deliveryScore: 0.8,
  ...o,
});

/** Rules for boardShop: the owner at the bench, unpaid, and a board with one buyer and one other shop unless said. */
export const boardRules = (o: { settings?: Partial<BoardSettings>; buyers?: BuyerProfile[]; rivals?: RivalProfile[]; profiles?: CustomerProfile[] } = {}): ScenarioRules => {
  const buyers = o.buyers ?? [buyerOf()];
  return {
    wages: {},
    hireOptions: [],
    customerProfiles: o.profiles ?? [],
    paymentTermsDays: 30,
    secondShiftPremium: 0.2,
    overtimeRate: 1.5,
    escapeReportDays: 10,
    crew: { bench: [{ name: 'You', role: 'Owner', yearsExperience: 0, owner: true }] },
    board: {
      settings: boardSettings(o.settings),
      buyers: [...new Set(buyers.map(b => b.customer))].map(id => ({ id, name: `Buyer ${id}`, business: 'Buys widgets', deliveryScore: 0.8, buyer: true })),
      buyerProfiles: buyers,
      rivals: o.rivals ?? [rivalOf()],
    },
  };
};
