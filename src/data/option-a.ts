// Starting shop Option A: an integrated metal printing shop with everything in house.
// Eric picked Option A on Dec 17 (issue #13). Options and sources: docs/design/2026-12-17-starting-shop.md.
// Owned by the Designer. Sim reads these numbers; Sim decides the rules.
//
// Every number carries a label:
//   tuning            invented to set plausible ratios, to be set in playtest. Not a measured figure.
//   sourced [Sn]      from or bounded by source Sn in the options doc. A value picked inside a
//                     published range is still a choice.
// Values computed from other values carry no label of their own; their inputs are labeled.
//
// The lesson this cast must make unavoidable (design 5.6, assumption 1): the printer runs unattended
// around the clock and every post-processing step runs on one 40 hour shift, so the people stations
// fill up long before the printer does. Labor is per station (design 5.6, assumption 2).
//
// Shifts and overtime (Eric, Dec 18; design 4; notes and source [S9] in
// docs/design/2026-12-18-shifts-and-overtime.md): each people station has room for a set number of
// people at once (peoplePerShift). A person beyond that works a second shift on the same station.
//
// Acronyms: LPBF, laser powder bed fusion (a laser melts metal powder layer by layer on a steel build
// plate). 316L and 17-4PH are two common stainless steels.

import type { CustomerRecord, FamilyId, Job, JobOffer, PartFamily, RouteStep, StartingShop, Station } from '../shared/game';
import type { BoardSettings, BuyerProfile, CustomerProfile, HireOption, HirePool, PlateNumbers, RivalProfile, ScenarioSettings, StartingCrew, StartingWages } from './types';

// ---------- Stations ----------

const printer: Station = {
  id: 'printer',
  name: 'Metal powder bed printer (single laser)',
  kind: 'machine',
  process: 'print',
  hoursPerTurn: 140, // tuning: 24/7 (168 h) at about 83% uptime; runs unattended nights and weekends
  setupHours: 6, // tuning: powder change, paid only when the alloy changes (316L to 17-4PH or back)
  setupOn: 'material',
  batchSize: 1, // tuning: modeled per part; the per-build setup is folded into hoursPerPart below
  needsOperator: false, // tuning: unattended; plate setup labor is not charged to the bench (a known understatement)
  purchasePrice: 30_000, // tuning: down payment on a financed second printer
  costPerTurn: 2_800, // tuning: $2,500 payment and service plus $300 inert gas and filters
};

const furnace: Station = {
  id: 'furnace',
  name: 'Stress relief furnace (box, non-vacuum)',
  kind: 'furnace',
  process: 'stress-relief',
  hoursPerTurn: 50, // tuning: 5 loads a week, loaded on shift and run overnight, at cycleHours each
  setupHours: 0, // tuning: the 0.5 h load and unload is absorbed in the 5 loads a week cap
  batchSize: 12, // tuning: one build plate; a plate of brackets (12) fills it. Per-family plate counts are in partsPerLoad
  cycleHours: 10, // hold about 2 h sourced [S6] (650 C for up to 2 h, 316H); ramp and cool to 10 h door to door tuning
  needsOperator: false, // tuning: runs unattended once loaded
  purchasePrice: 5_000, // tuning: down payment; furnace price $10,000 to $30,000 sourced [S5], about $25,000 picked
  costPerTurn: 150, // tuning: payment on about $25,000 financed, plus power
};

// The bandsaw (Eric, Dec 18: "billet is cut from bar on the bandsaw. We should have a bandsaw station
// that upgrades to an EDM in the future"; issues #74 and #76). It cuts printed parts off the plate,
// which used to be a bench step, and cuts bar into blanks for billet work. It has no people of its
// own: the bench's technicians run it, one at a time (crewFrom), so an hour at the saw is an hour not
// at the bench. The upgrade to wire EDM (electrical discharge machining) is not built.
const saw: Station = {
  id: 'saw',
  name: 'Bandsaw (horizontal)',
  kind: 'machine',
  process: 'saw',
  hoursPerTurn: 40, // tuning: one person's week, the same as the bench, since they are the same people's hours
  setupHours: 0.25, // tuning: vise, stop and blade speed change between part families
  batchSize: 1, // tuning: one cut at a time
  needsOperator: true, // tuning: a manual saw; someone feeds it and takes the cut piece
  peoplePerShift: 1, // tuning: one saw, one person at it
  crewFrom: 'bench', // tuning: the Lead's reading of Eric, Dec 18 (design 4): the bench's technicians run it
  purchasePrice: 3_000, // tuning: a second used bandsaw
  costPerTurn: 15, // tuning: blades and coolant, moved here from the bench's consumables
};

const bench: Station = {
  id: 'bench',
  name: 'Technician bench: depowder, support removal, hand finish',
  kind: 'bench',
  process: 'bench',
  hoursPerTurn: 40, // tuning: one technician, one shift
  setupHours: 0, // tuning: no fixture change between families at the bench
  batchSize: 1, // tuning: one part at a time
  needsOperator: true, // tuning: per-station labor, the technician is this station's capacity
  peoplePerShift: 2, // tuning: set by Eric, Dec 18 (issue #54): two people can work the bench at once
  purchasePrice: 2_000, // tuning: a second bench, hand tools and extraction; needs a second technician to run
  costPerTurn: 35, // tuning: consumables (abrasives, gloves); the blades are on the saw's line now
};

const mill: Station = {
  id: 'mill',
  name: '3-axis mill (used)',
  kind: 'machine',
  process: 'machining',
  hoursPerTurn: 40, // tuning: one machinist, one shift
  setupHours: 1.75, // tuning: fixture setup per family change; options doc range 1.5 to 2 h
  batchSize: 1, // tuning: one part at a time
  needsOperator: true, // tuning: per-station labor, the machinist is this station's capacity
  peoplePerShift: 1, // tuning: set by Eric, Dec 18 (issue #54): one spindle, one machinist; a second works the second shift
  purchasePrice: 8_000, // tuning: down payment on a second used mill
  costPerTurn: 600, // tuning: used mill payment and tooling
};

const inspection: Station = {
  id: 'inspection',
  name: 'Inspection (owner, hand gauges and surface plate)',
  kind: 'inspection',
  process: 'inspection',
  hoursPerTurn: 15, // tuning: the owner's hours left after quoting and running the business (see PR on 15 h vs 40 h)
  hiredHoursPerTurn: 40, // tuning: a hired inspector's week. Set by Eric, Dec 19 (issue #100): the hire works 40 h on days and the owner steps off
  setupHours: 0.25, // tuning: gauge and drawing change per family
  batchSize: 1, // tuning: one part at a time
  needsOperator: true, // tuning: per-station labor, the owner is this station's capacity
  peoplePerShift: 1, // tuning: set by Eric, Dec 18 (issue #54): one person inspects per shift
  purchasePrice: 3_000, // tuning: a second gauge set and surface plate; needs an inspector to run
  costPerTurn: 0, // tuning: owner's own gauges, no recurring cost
};

// ---------- Part families and routes ----------

/**
 * Route order for every Option A part. Stress relief happens with parts still on the plate so they do
 * not spring when cut free, which is why it sits between depowder and the saw. Depowder and support
 * removal run at the bench and the cut at the bandsaw. The same technician does all three, so they
 * still compete for that person's 40 hours.
 */
const ROUTE_ORDER = [
  'print',
  'depowder',
  'stress relief on plate',
  'saw off plate',
  'support removal and hand finish',
  'machining',
  'inspection',
] as const;
type StepLabel = (typeof ROUTE_ORDER)[number];
const stepIndex = (label: StepLabel): number => ROUTE_ORDER.indexOf(label);

/** The per-family numbers, kept together so each one can be labeled where it is set. */
interface FamilyNumbers {
  id: string;
  name: string;
  material: '316L' | '17-4PH';
  materialCostPerPart: number;
  partsPerPlate: number;
  buildHoursPerPlate: number;
  buildSetupHoursPerPlate: number;
  depowderHoursPerPlate: number;
  sawHoursPerPart: number;
  benchHoursPerPart: number;
  millHoursPerPart: number;
  inspectHoursPerPart: number;
  printDefect: number;
  supportDefect: number;
  machiningDefect: number;
  catchRate: number;
}

function buildFamily(f: FamilyNumbers): PartFamily {
  const route: RouteStep[] = [
    {
      label: 'print',
      process: 'print',
      hoursPerPart: (f.buildHoursPerPlate + f.buildSetupHoursPerPlate) / f.partsPerPlate,
      baseDefectRate: f.printDefect,
      onDefect: 'scrap',
      required: true,
    },
    {
      label: 'depowder',
      process: 'bench',
      hoursPerPart: f.depowderHoursPerPlate / f.partsPerPlate,
      baseDefectRate: 0, // tuning: no defects assigned to depowder
      onDefect: 'scrap',
      required: true,
    },
    {
      label: 'stress relief on plate',
      process: 'stress-relief',
      hoursPerPart: 0, // tuning: unused, the furnace is a batch station and uses cycleHours
      baseDefectRate: 0, // tuning: no defects assigned to stress relief
      onDefect: 'scrap',
      required: true,
      partsPerLoad: f.partsPerPlate,
    },
    {
      label: 'saw off plate',
      process: 'saw',
      hoursPerPart: f.sawHoursPerPart,
      baseDefectRate: 0, // tuning: no defects assigned to the saw
      onDefect: 'scrap',
      required: true,
    },
    {
      label: 'support removal and hand finish',
      process: 'bench',
      hoursPerPart: f.benchHoursPerPart,
      baseDefectRate: f.supportDefect,
      onDefect: 'rework',
      reworkToStep: stepIndex('support removal and hand finish'),
      required: true,
    },
    {
      label: 'machining',
      process: 'machining',
      hoursPerPart: f.millHoursPerPart,
      baseDefectRate: f.machiningDefect,
      onDefect: 'scrap',
      required: true,
    },
    {
      label: 'inspection',
      process: 'inspection',
      hoursPerPart: f.inspectHoursPerPart,
      baseDefectRate: 0, // tuning: inspection creates no defects
      onDefect: 'scrap',
      required: false,
      catchRate: f.catchRate,
    },
  ];
  return {
    id: f.id,
    name: f.name,
    material: f.material,
    materialCostPerPart: f.materialCostPerPart,
    partsPerPlate: f.partsPerPlate, // labeled where each family sets it below
    route,
  };
}

/**
 * The plate numbers of a family, kept beside the contract family. The contract PartFamily now holds
 * partsPerPlate (issue #36); build hours and setup per plate stay here because the contract does not
 * hold them. Both read the same FamilyNumbers, so each value has one source.
 */
const plateOf = (f: FamilyNumbers): PlateNumbers => ({
  partsPerPlate: f.partsPerPlate,
  buildHoursPerPlate: f.buildHoursPerPlate,
  buildSetupHoursPerPlate: f.buildSetupHoursPerPlate,
});

// Printer hours per part are consistent with a single-laser build rate of 8 to 30 cubic centimeters per
// hour run at about 80% of nameplate, sourced [S2], for parts of 30 to 60 cubic centimeters plus supports.
// The part sizes themselves are tuning.

const manifoldNumbers: FamilyNumbers = {
  id: 'manifold',
  name: 'Manifold block (316L, internal channels, ports machined after)',
  material: '316L',
  materialCostPerPart: 45, // tuning
  partsPerPlate: 6, // tuning
  buildHoursPerPlate: 30, // tuning: 5.0 printer h per part
  buildSetupHoursPerPlate: 3, // tuning: plate install, powder load, inert gas purge
  depowderHoursPerPlate: 0.5, // tuning
  sawHoursPerPart: 0.25, // tuning: bandsaw cuts in minutes vs hours for wire EDM, sourced [S5]
  benchHoursPerPart: 0.75, // tuning
  millHoursPerPart: 2, // tuning: ports and sealing faces
  inspectHoursPerPart: 0.5, // tuning
  printDefect: 0.03, // tuning
  supportDefect: 0.02, // tuning
  machiningDefect: 0.04, // tuning
  catchRate: 0.8, // tuning
};

const bracketNumbers: FamilyNumbers = {
  id: 'bracket',
  name: 'Topology bracket (17-4PH, organic shape, many overhangs)',
  material: '17-4PH',
  materialCostPerPart: 25, // tuning
  partsPerPlate: 12, // tuning
  buildHoursPerPlate: 30, // tuning: 2.5 printer h per part
  buildSetupHoursPerPlate: 3, // tuning: plate install, powder load, inert gas purge
  depowderHoursPerPlate: 0.5, // tuning
  sawHoursPerPart: 0.15, // tuning: bandsaw cuts in minutes vs hours for wire EDM, sourced [S5]
  benchHoursPerPart: 1.75, // tuning: many supports on organic overhangs
  millHoursPerPart: 0.5, // tuning: mounting faces only
  inspectHoursPerPart: 0.4, // tuning
  printDefect: 0.05, // tuning
  supportDefect: 0.04, // tuning
  machiningDefect: 0.02, // tuning
  catchRate: 0.8, // tuning
};

const nozzleNumbers: FamilyNumbers = {
  id: 'nozzle',
  name: 'Fluid nozzle (316L, internal passages)',
  material: '316L',
  materialCostPerPart: 30, // tuning
  partsPerPlate: 10, // tuning
  buildHoursPerPlate: 32, // tuning: 3.2 printer h per part
  buildSetupHoursPerPlate: 3, // tuning: plate install, powder load, inert gas purge
  depowderHoursPerPlate: 0.5, // tuning
  sawHoursPerPart: 0.15, // tuning: bandsaw cuts in minutes vs hours for wire EDM, sourced [S5]
  benchHoursPerPart: 1.25, // tuning: includes clearing powder from internal passages
  millHoursPerPart: 1, // tuning
  inspectHoursPerPart: 0.75, // tuning: includes a flow check
  printDefect: 0.04, // tuning
  supportDefect: 0.03, // tuning
  machiningDefect: 0.03, // tuning
  catchRate: 0.6, // tuning: trapped powder in passages is hard to see
};

const familyNumbers = [manifoldNumbers, bracketNumbers, nozzleNumbers];

// ---------- Billet work (Eric, Dec 18; issues #74 and #76) ----------

// "What about bringing in work that isn't print/HT/machine/inspect but is billet machine inspect?"
// A part cut from bar on the bandsaw, milled and inspected. It never touches the printer or the
// furnace, so it loads the saw, the mill and inspection. It has no build plate and releases by part
// count. Every number here is invented and is Eric's to correct from his own experience.
const portBlock: PartFamily = {
  id: 'portblock',
  name: 'Port block (316L bar, milled from billet)',
  material: '316L',
  materialCostPerPart: 14, // tuning: a sawn length of 316L bar; bar costs far less per kilogram than powder
  route: [
    {
      label: 'cut blank from bar',
      process: 'saw',
      hoursPerPart: 0.1, // tuning: six minutes a cut with handling
      baseDefectRate: 0.01, // tuning: a blank cut short or out of square
      onDefect: 'scrap',
      required: true,
    },
    {
      label: 'machining',
      process: 'machining',
      hoursPerPart: 1.5, // tuning: two setups on a 3-axis mill, all faces and the ports; the manifold's ports alone are 2 h
      baseDefectRate: 0.03, // tuning: between the nozzle and the manifold
      onDefect: 'scrap',
      required: true,
    },
    {
      label: 'inspection',
      process: 'inspection',
      hoursPerPart: 0.3, // tuning: flat faces and bores gauge quickly
      baseDefectRate: 0, // tuning: inspection creates no defects
      onDefect: 'scrap',
      required: false,
      catchRate: 0.9, // tuning: milled faces and bores are easier to check than printed passages
    },
  ],
};

// ---------- Customers ----------

// Generic descriptions, not company names (design section 8).
const customers: CustomerRecord[] = [
  // Company names are invented (Eric, Dec 18; issue #65). No real companies (design 8).
  { id: 'hydraulic', name: 'Vellmar Hydraulics', business: 'Hydraulic equipment builder', deliveryScore: 0.8 }, // tuning: design 7 new shop score
  { id: 'industrial', name: 'Quillon Equipment Works', business: 'Industrial equipment maker', deliveryScore: 0.8 }, // tuning: design 7 new shop score
  { id: 'process', name: 'Sedgerow Process Systems', business: 'Process equipment maker', deliveryScore: 0.8 }, // tuning: design 7 new shop score
  // The billet client (Eric, Dec 18; issue #76). It has no job in the opening book: its first request comes in week 2.
  { id: 'fluidpower', name: 'Corvane Fluid Power', business: 'Valve and fitting maker', deliveryScore: 0.8 }, // tuning: design 7 new shop score
];

// Cadences are tighter than the options doc table (12 every 4, 24 every 3, 10 every 6). At the doc's
// cadences the book filled the printer to about 30%, not the 55% the doc claims, and lost about $2,500
// a week at steady state. These cadences fill the printer to about 53%, the bench to about 84%, and
// clear about $1,100 a week before scrap. See the PR body.
const customerProfiles: CustomerProfile[] = [
  {
    customer: 'hydraulic',
    family: 'manifold',
    firstOfferTurn: 0, // tuning: on the board at the start
    everyTurns: 3, // tuning
    quantity: 18, // tuning: three plates
    quantityRange: [12, 24], // tuning: two to four plates
    needAfterDays: 35, // tuning: 5 weeks after the order
    openTurns: 2, // tuning: design 7 request open time
    maxPricePerPart: 650, // tuning
    priceSensitivity: 0.5, // tuning
    escapeCostsNextOrder: false, // tuning
  },
  {
    customer: 'industrial',
    family: 'bracket',
    firstOfferTurn: 0, // tuning: on the board at the start
    everyTurns: 2, // tuning
    quantity: 24, // tuning: two plates
    quantityRange: [12, 36], // tuning: one to three plates
    needAfterDays: 28, // tuning: 4 weeks after the order
    openTurns: 2, // tuning: design 7 request open time
    maxPricePerPart: 380, // tuning
    priceSensitivity: 1, // tuning: price sensitive, its maximum drops twice as fast as the others
    escapeCostsNextOrder: false, // tuning
  },
  {
    customer: 'process',
    family: 'nozzle',
    firstOfferTurn: 1, // tuning
    everyTurns: 4, // tuning
    quantity: 10, // tuning: one plate
    quantityRange: [10, 20], // tuning: one to two plates
    needAfterDays: 42, // tuning: 6 weeks after the order
    openTurns: 2, // tuning: design 7 request open time
    maxPricePerPart: 520, // tuning
    priceSensitivity: 0.5, // tuning
    escapeCostsNextOrder: true, // tuning: one reported escape costs the next order
  },
  {
    // Billet work. About 45 mill hours an order on a mill with 40 a week that the printed parts
    // already use, so taking it is a choice about the mill: overtime, a second shift, or a second mill.
    customer: 'fluidpower',
    family: 'portblock',
    firstOfferTurn: 1, // tuning: the week after the game starts
    everyTurns: 2, // tuning
    quantity: 30, // tuning
    quantityRange: [20, 40], // tuning: no plate, so any whole number in the range
    needAfterDays: 21, // tuning: 3 weeks; machined parts are expected sooner than printed ones
    openTurns: 2, // tuning: design 7 request open time
    maxPricePerPart: 170, // tuning: about 1.5 mill hours and a bar blank, with room over cost
    priceSensitivity: 0.5, // tuning
    escapeCostsNextOrder: false, // tuning
  },
];

// ---------- Opening book (issue #27) ----------

// Jobs already won when the game starts, so there is flow to run before quoting (issue #6) exists.
//
// Id convention: each opening job's id is 'ob-<n>' and its `offer` field is the same string. Each job
// carries the customer's needDay itself (issue #36). The matching JobOffer is still exported as
// optionAOpeningOffers (not in optionA.offers, so it never shows on the board as an open offer); it
// holds the same needDay from the same row. For the opening book the promise was made to the
// customer's need date, so promiseDay equals needDay.
//
// Days count from day 0 at the start of week 1, so week n is days 7(n-1) to 7n-1. Need dates fall in
// weeks 4 to 6. Quantities are whole plates. Prices sit a little under each customer's starting
// maximum, as if quoted to win.
//
// Load this book puts on the shop (computed from the tuning values above): about 365 printer hours
// (about 43% of six weeks of printer) against about 164 bench hours (about 68% of six weeks of one
// technician). Bench over printer is about 1.6, the same ratio as the steady order book (84% over 53%).
// The first bracket job is the tight one: 24 brackets need about 47 bench hours, more than a week of
// the one technician, against a day 21 need date. Release everything at once and the bench queue
// decides who ships late.

interface OpeningJob {
  n: number;
  customer: string;
  family: FamilyId;
  quantity: number;
  pricePerPart: number;
  needDay: number;
}

const openingBook: OpeningJob[] = [
  { n: 1, customer: 'industrial', family: 'bracket', quantity: 24, pricePerPart: 350, needDay: 21 }, // tuning: two plates, due end of week 3
  { n: 2, customer: 'hydraulic', family: 'manifold', quantity: 18, pricePerPart: 600, needDay: 28 }, // tuning: three plates, due end of week 4
  { n: 3, customer: 'industrial', family: 'bracket', quantity: 36, pricePerPart: 350, needDay: 35 }, // tuning: three plates, due end of week 5
  { n: 4, customer: 'process', family: 'nozzle', quantity: 10, pricePerPart: 480, needDay: 38 }, // tuning: one plate, mid week 6
  { n: 5, customer: 'hydraulic', family: 'manifold', quantity: 12, pricePerPart: 600, needDay: 41 }, // tuning: two plates, last day of week 6
];

const openingId = (j: OpeningJob): string => `ob-${j.n}`;

const openingJobs: Job[] = openingBook.map((j) => ({
  id: openingId(j),
  offer: openingId(j),
  customer: j.customer,
  family: j.family,
  quantity: j.quantity,
  pricePerPart: j.pricePerPart,
  needDay: j.needDay,
  promiseDay: j.needDay,
  status: 'won',
}));

const openingOffers: JobOffer[] = openingBook.map((j) => ({
  id: openingId(j),
  customer: j.customer,
  family: j.family,
  quantity: j.quantity,
  needDay: j.needDay,
  expiresTurn: 0, // tuning: already accepted before the game starts
}));

// ---------- The whole starting shop ----------

/** Option A's opening position as the contract StartingShop. The sim builds a ShopState from it and a seed. */
export const optionA: StartingShop = {
  cash: 70_000, // tuning: about 9 weeks of fixed burn; first receipt lands around week 6 or 7
  stations: [printer, furnace, saw, bench, mill, inspection],
  crew: {
    bench: 1, // tuning: one technician
    mill: 1, // tuning: one machinist
    inspection: 1, // tuning: the owner
  },
  overheadPerTurn: 1_200, // tuning: rent, utilities, insurance
  families: [...familyNumbers.map(buildFamily), portBlock],
  customers,
  offers: [], // the first offers come from customerProfiles at turn 0
  jobs: openingJobs, // the opening book above
};

// ---------- Data beside the start (not contract) ----------

/** Scenario name, payment terms and the starting inspection sampling. */
export const optionASettings: ScenarioSettings = {
  id: 'option-a',
  name: 'Integrated metal printing shop',
  paymentTermsDays: 30, // tuning: design 7, net-30
  inspectionSampling: { inspection: 1 }, // tuning: inspect every part at the start
  secondShiftPremium: 0.2, // tuning: set by Eric, Dec 18 (issue #54): second shift pays 20% over the day wage
  overtimeRate: 1.5, // sourced [S9]: the US Fair Labor Standards Act floor for hours over 40 in a workweek
  // Yield (Eric, Dec 18: "scrap isn't a factor yet and needs to be"; issues #5 and #76). No published
  // source gives these for this cast (design 5.6, assumption 3), so all three are invented.
  defectLoadRise: 1, // tuning: a station that worked every available hour last week makes defects at twice its base rate
  changeoverDefectFactor: 1.5, // tuning: the first lot after a changeover has half again the usual defects
  escapeReportDays: 10, // tuning: the customer finds a bad part at its own incoming inspection or in assembly
};

/** Weekly loaded cost of each starting person, by station. */
export const optionAWages: StartingWages = {
  bench: 1_500, // tuning: technician, loaded weekly cost
  mill: 1_700, // tuning: machinist, loaded weekly cost
  inspection: 0, // tuning: the owner takes no wage in the sim
};

/** Roles the player can hire, each the capacity of one station. */
export const optionAHireOptions: HireOption[] = [
  { role: 'Technician', station: 'bench', wagePerTurn: 1_500 }, // tuning: loaded weekly cost
  { role: 'Machinist', station: 'mill', wagePerTurn: 1_700 }, // tuning: loaded weekly cost
  { role: 'Inspector', station: 'inspection', wagePerTurn: 1_600 }, // tuning: loaded weekly cost
];

/**
 * The people the shop starts with, by station (Eric, Dec 18; issue #65). Names are invented. Years of
 * experience are flavor until yield reads them (design truth 5, issue #5).
 */
export const optionACrew: StartingCrew = {
  bench: [{ name: 'Dale Pruitt', role: 'Technician', yearsExperience: 6 }], // tuning: years, flavor for now
  mill: [{ name: 'Marta Kowalczyk', role: 'Machinist', yearsExperience: 14 }], // tuning: years, flavor for now
  inspection: [{ name: 'You', role: 'Owner', yearsExperience: 0, owner: true }], // tuning: the owner is the player; years are not shown
};

/**
 * The people who can be hired, by station, in the order they are hired: the same game always hires
 * the same people. Seven for each role covers two full shifts on the first station and on a bought
 * second one. Names are invented.
 */
export const optionAHirePool: HirePool = {
  bench: [
    { name: 'Luis Ferreira', role: 'Technician', yearsExperience: 3 }, // tuning: years, flavor for now
    { name: 'Tanya Brooks', role: 'Technician', yearsExperience: 9 }, // tuning: years, flavor for now
    { name: 'Kofi Mensah', role: 'Technician', yearsExperience: 1 }, // tuning: years, flavor for now
    { name: 'Hannah Lindqvist', role: 'Technician', yearsExperience: 5 }, // tuning: years, flavor for now
    { name: 'Darnell Price', role: 'Technician', yearsExperience: 12 }, // tuning: years, flavor for now
    { name: 'Mei Tanaka', role: 'Technician', yearsExperience: 2 }, // tuning: years, flavor for now
    { name: 'Owen Gallagher', role: 'Technician', yearsExperience: 7 }, // tuning: years, flavor for now
  ],
  mill: [
    { name: 'Rosa Delgado', role: 'Machinist', yearsExperience: 11 }, // tuning: years, flavor for now
    { name: 'Ivan Kolar', role: 'Machinist', yearsExperience: 22 }, // tuning: years, flavor for now
    { name: 'Priya Nair', role: 'Machinist', yearsExperience: 4 }, // tuning: years, flavor for now
    { name: 'Walt Brenner', role: 'Machinist', yearsExperience: 31 }, // tuning: years, flavor for now
    { name: 'Jamal Whitfield', role: 'Machinist', yearsExperience: 8 }, // tuning: years, flavor for now
    { name: 'Greta Holm', role: 'Machinist', yearsExperience: 16 }, // tuning: years, flavor for now
    { name: 'Sam Okoye', role: 'Machinist', yearsExperience: 2 }, // tuning: years, flavor for now
  ],
  inspection: [
    { name: 'Carol Jennings', role: 'Inspector', yearsExperience: 19 }, // tuning: years, flavor for now
    { name: 'Diego Maldonado', role: 'Inspector', yearsExperience: 6 }, // tuning: years, flavor for now
    { name: 'Nora Feldman', role: 'Inspector', yearsExperience: 27 }, // tuning: years, flavor for now
    { name: 'Ben Achterberg', role: 'Inspector', yearsExperience: 3 }, // tuning: years, flavor for now
    { name: 'Yuki Mori', role: 'Inspector', yearsExperience: 10 }, // tuning: years, flavor for now
    { name: 'Aisha Rahman', role: 'Inspector', yearsExperience: 14 }, // tuning: years, flavor for now
    { name: 'Pete Lindgren', role: 'Inspector', yearsExperience: 1 }, // tuning: years, flavor for now
  ],
};

/** The accepted offers behind the opening book jobs, matched by id. Each job also carries its needDay. */
export const optionAOpeningOffers: JobOffer[] = openingOffers;

/** How each scripted customer posts offers. */
export const optionACustomerProfiles: CustomerProfile[] = customerProfiles;

/**
 * Build plate numbers per family. The print and furnace route steps are derived from these.
 * partsPerPlate here always equals the contract family's partsPerPlate (same FamilyNumbers source).
 */
export const optionAPlates: Record<FamilyId, PlateNumbers> = Object.fromEntries(
  familyNumbers.map((f) => [f.id, plateOf(f)]),
);

// ---------- The board, first slice (Eric, Dec 18; design 5.7; issue #89) ----------

// "How do I increase demand, find new customers, and start to scale up operations?" Eric chose:
// "Pull the phase 2 board forward. Sales and earned are both on the table."
//
// Buyers are companies in the region that do not buy from the shop yet. They post requests on the
// board, the shop bids against the other shops below, and a buyer the shop delivers to cleanly
// becomes a client. Every number here is invented. No source gives any of it (design 5.6).

/** The buyers' records. Kept beside the start, not in optionA.customers: the shop does not know them yet. */
export const optionABuyers: CustomerRecord[] = [
  // Company names are invented. A web search on Dec 18 found no company by any of these four names,
  // which is not proof none exists. No real companies (design 8).
  { id: 'flowcontrol', name: 'Pellisade Controls', business: 'Flow control maker', deliveryScore: 0.8, buyer: true }, // tuning: design 7 new shop score
  { id: 'marine', name: 'Varnholt Marine Systems', business: 'Marine equipment builder', deliveryScore: 0.8, buyer: true }, // tuning: design 7 new shop score
  { id: 'pump', name: 'Ostrel Pump Works', business: 'Pump maker', deliveryScore: 0.8, buyer: true }, // tuning: design 7 new shop score
  { id: 'compressor', name: 'Dunmarrow Compressor', business: 'Compressor builder', deliveryScore: 0.8, buyer: true }, // tuning: design 7 new shop score
];

/**
 * What each buyer asks for. `knowsAt` is how well known the shop must be to see the request: the shop
 * starts known to the first buyer only, and selling brings in the rest one at a time.
 */
export const optionABuyerProfiles: BuyerProfile[] = [
  {
    customer: 'flowcontrol',
    family: 'manifold',
    firstRequestTurn: 2, // tuning
    everyTurns: 3, // tuning
    quantity: 12, // tuning: two plates
    quantityRange: [6, 18], // tuning: one to three plates
    needAfterDays: 42, // tuning: 6 weeks after the request
    openTurns: 2, // tuning: design 7 request open time
    dailyCostOfDelay: 150, // tuning
    knowsAt: 0.2, // tuning: the shop starts with this buyer in reach
    maxPricePerPart: 640, // tuning: a little under the hydraulic client's
    priceSensitivity: 0.5, // tuning
    escapeCostsNextOrder: false, // tuning
  },
  {
    customer: 'marine',
    family: 'bracket',
    firstRequestTurn: 3, // tuning
    everyTurns: 2, // tuning
    quantity: 24, // tuning: two plates
    quantityRange: [12, 36], // tuning: one to three plates
    needAfterDays: 35, // tuning: 5 weeks after the request
    openTurns: 2, // tuning: design 7 request open time
    dailyCostOfDelay: 100, // tuning: brackets can wait more cheaply than a manifold
    knowsAt: 0.4, // tuning
    maxPricePerPart: 370, // tuning
    priceSensitivity: 1, // tuning: price sensitive, like the industrial client
    escapeCostsNextOrder: false, // tuning
  },
  {
    customer: 'pump',
    family: 'nozzle',
    firstRequestTurn: 2, // tuning
    everyTurns: 4, // tuning
    quantity: 10, // tuning: one plate
    quantityRange: [10, 20], // tuning: one to two plates
    needAfterDays: 42, // tuning: 6 weeks after the request
    openTurns: 2, // tuning: design 7 request open time
    dailyCostOfDelay: 200, // tuning: a late nozzle holds up a pump on a test stand
    knowsAt: 0.6, // tuning
    maxPricePerPart: 510, // tuning
    priceSensitivity: 0.5, // tuning
    escapeCostsNextOrder: true, // tuning: one reported escape costs the next order
  },
  {
    customer: 'compressor',
    family: 'portblock',
    firstRequestTurn: 4, // tuning
    everyTurns: 2, // tuning
    quantity: 30, // tuning
    quantityRange: [20, 40], // tuning: no plate, so any whole number in the range
    needAfterDays: 28, // tuning: 4 weeks after the request
    openTurns: 2, // tuning: design 7 request open time
    dailyCostOfDelay: 120, // tuning
    knowsAt: 0.8, // tuning: the last buyer selling reaches
    maxPricePerPart: 165, // tuning
    priceSensitivity: 0.5, // tuning
    escapeCostsNextOrder: false, // tuning
  },
];

/**
 * The other shops (design 5.3). Their names are descriptions, not company names. Between them they
 * can make every family, so every request has another bidder. One is cheap and often late: the award
 * rule's risk markup is how a dearer bid from a shop with a better record can beat it.
 */
export const optionARivals: RivalProfile[] = [
  {
    id: 'bureau',
    name: 'Print bureau',
    processes: ['print', 'stress-relief', 'machining'],
    families: ['manifold', 'bracket', 'nozzle'],
    capacityPerTurn: 120, // tuning: printer hours a week
    hoursPerPart: { manifold: 5.5, bracket: 2.75, nozzle: 3.5 }, // tuning: about the player's own printer hours per part
    basePricePerPart: { manifold: 560, bracket: 330, nozzle: 450 }, // tuning: under what each buyer will pay as a client
    priceRise: 0.4, // tuning: 40% dearer when full
    waitDaysAtHalf: 6, // tuning
    otherWork: [0.45, 0.85], // tuning: its other customers keep it half to mostly full
    reliability: 0.75, // tuning
    lateDays: [3, 12], // tuning
    deliveryScore: 0.8, // tuning: design 7 new shop score
  },
  {
    id: 'machine',
    name: 'East side machine shop',
    processes: ['saw', 'machining', 'inspection'],
    families: ['portblock'],
    capacityPerTurn: 80, // tuning: two mills
    hoursPerPart: { portblock: 1.4 }, // tuning: a little quicker than the player's 1.5 h
    basePricePerPart: { portblock: 140 }, // tuning
    priceRise: 0.5, // tuning
    waitDaysAtHalf: 4, // tuning
    otherWork: [0.5, 0.9], // tuning
    reliability: 0.85, // tuning: the dependable one
    lateDays: [2, 8], // tuning
    deliveryScore: 0.8, // tuning: design 7 new shop score
  },
  {
    id: 'jobshop',
    name: 'Upriver job shop',
    processes: ['print', 'machining', 'inspection'],
    families: ['manifold', 'bracket', 'portblock'],
    capacityPerTurn: 100, // tuning
    hoursPerPart: { manifold: 6, bracket: 3.2, portblock: 1.8 }, // tuning: slower than the specialists
    basePricePerPart: { manifold: 520, bracket: 300, portblock: 130 }, // tuning: the cheapest bid on most requests
    priceRise: 0.6, // tuning
    waitDaysAtHalf: 8, // tuning
    otherWork: [0.6, 0.95], // tuning: usually busy
    reliability: 0.6, // tuning: cheap and often late
    lateDays: [5, 20], // tuning
    deliveryScore: 0.7, // tuning: it starts with a worse record than a new shop
  },
];

/** The award rule, selling and earned growth. */
export const optionABoard: BoardSettings = {
  riskMarkup: 0.5, // tuning: design 7, risk markup 0.5 x (1 - score)
  newShopScore: 0.8, // tuning: design 7
  scoreWindow: 10, // tuning: design 7, last 10 jobs
  startReach: 0.25, // tuning: one buyer in four knows a new shop
  reachPerSellingHour: 0.04, // tuning: five hours of selling in a week reaches a fifth of the buyers still out of reach
  reachLostPerIdleWeek: 0.03, // tuning: buyers forget slowly
  earnedSize: 2.5, // tuning: with earnedSizeRange, a record of 1.00 brings orders half again as big and 0.60 half as big
  earnedSizeRange: [0.5, 1.5], // tuning
  earnedSoonerAt: 0.9, // tuning
  earnedSlowerBelow: 0.7, // tuning
  awardsKept: 12, // tuning: about three months of awards on the screen
};
