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
// Acronyms: LPBF, laser powder bed fusion (a laser melts metal powder layer by layer on a steel build
// plate). 316L and 17-4PH are two common stainless steels.

import type { CustomerRecord, Station } from '../shared/game';
import type {
  Alloy,
  CustomerProfile,
  DesignerPartFamily,
  DesignerRouteStep,
  StartingShop,
} from './types';

// ---------- Stations ----------

const printer: Station = {
  id: 'printer',
  name: 'Metal powder bed printer (single laser)',
  kind: 'machine',
  process: 'print',
  hoursPerTurn: 140, // tuning: 24/7 (168 h) at about 83% uptime; runs unattended nights and weekends
  setupHours: 6, // tuning: powder change between families; overstated for a 316L to 316L change (see PR, proposed contract change)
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

const bench: Station = {
  id: 'bench',
  name: 'Technician bench: depowder, bandsaw, support removal, hand finish',
  kind: 'bench',
  process: 'bench',
  hoursPerTurn: 40, // tuning: one technician, one shift
  setupHours: 0, // tuning: no fixture change between families at the bench
  batchSize: 1, // tuning: one part at a time
  needsOperator: true, // tuning: per-station labor, the technician is this station's capacity
  purchasePrice: 2_000, // tuning: a second bench, hand tools and extraction; needs a second technician to run
  costPerTurn: 50, // tuning: consumables (blades, abrasives, gloves)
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
  purchasePrice: 8_000, // tuning: down payment on a second used mill
  costPerTurn: 600, // tuning: used mill payment and tooling
};

const inspection: Station = {
  id: 'inspection',
  name: 'Inspection (owner, hand gauges and surface plate)',
  kind: 'inspection',
  process: 'inspection',
  hoursPerTurn: 15, // tuning: the owner's hours left after quoting and running the business (see PR on 15 h vs 40 h)
  setupHours: 0.25, // tuning: gauge and drawing change per family
  batchSize: 1, // tuning: one part at a time
  needsOperator: true, // tuning: per-station labor, the owner is this station's capacity
  purchasePrice: 3_000, // tuning: a second gauge set and surface plate; needs an inspector to run
  costPerTurn: 0, // tuning: owner's own gauges, no recurring cost
};

// ---------- Part families and routes ----------

/**
 * Route order for every Option A part. Stress relief happens with parts still on the plate so they do
 * not spring when cut free, which is why it sits between depowder and the saw. Depowder, saw and support
 * removal all run at the bench, so they compete for the one technician's 40 hours.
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
  alloy: Alloy;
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

function buildFamily(f: FamilyNumbers): DesignerPartFamily {
  const route: DesignerRouteStep[] = [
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
      process: 'bench',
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
    materialCostPerPart: f.materialCostPerPart,
    alloy: f.alloy,
    partsPerPlate: f.partsPerPlate,
    buildHoursPerPlate: f.buildHoursPerPlate,
    buildSetupHoursPerPlate: f.buildSetupHoursPerPlate,
    route,
  };
}

// Printer hours per part are consistent with a single-laser build rate of 8 to 30 cubic centimeters per
// hour run at about 80% of nameplate, sourced [S2], for parts of 30 to 60 cubic centimeters plus supports.
// The part sizes themselves are tuning.

const manifold = buildFamily({
  id: 'manifold',
  name: 'Manifold block (316L, internal channels, ports machined after)',
  alloy: '316L',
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
});

const bracket = buildFamily({
  id: 'bracket',
  name: 'Topology bracket (17-4PH, organic shape, many overhangs)',
  alloy: '17-4PH',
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
});

const nozzle = buildFamily({
  id: 'nozzle',
  name: 'Fluid nozzle (316L, internal passages)',
  alloy: '316L',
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
});

// ---------- Customers ----------

// Generic descriptions, not company names (design section 8).
const customers: CustomerRecord[] = [
  { id: 'hydraulic', name: 'Hydraulic equipment builder', deliveryScore: 0.8 }, // tuning: design 7 new shop score
  { id: 'industrial', name: 'Industrial equipment maker', deliveryScore: 0.8 }, // tuning: design 7 new shop score
  { id: 'process', name: 'Process equipment maker', deliveryScore: 0.8 }, // tuning: design 7 new shop score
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
];

// ---------- The whole starting shop ----------

export const optionA: StartingShop = {
  id: 'option-a',
  name: 'Integrated metal printing shop',
  startingCash: 70_000, // tuning: about 9 weeks of fixed burn; first receipt lands around week 6 or 7
  overheadPerTurn: 1_200, // tuning: rent, utilities, insurance
  paymentTermsDays: 30, // tuning: design 7, net-30
  stations: [printer, furnace, bench, mill, inspection],
  families: [manifold, bracket, nozzle],
  crew: [
    { role: 'Technician', station: 'bench', wagePerTurn: 1_500 }, // tuning: loaded weekly cost
    { role: 'Machinist', station: 'mill', wagePerTurn: 1_700 }, // tuning: loaded weekly cost
    { role: 'Owner', station: 'inspection', wagePerTurn: 0 }, // tuning: the owner takes no wage in the sim
  ],
  hireOptions: [
    { role: 'Technician', station: 'bench', wagePerTurn: 1_500 }, // tuning: loaded weekly cost
    { role: 'Machinist', station: 'mill', wagePerTurn: 1_700 }, // tuning: loaded weekly cost
    { role: 'Inspector', station: 'inspection', wagePerTurn: 1_600 }, // tuning: loaded weekly cost
  ],
  customers,
  customerProfiles,
  inspectionSampling: { inspection: 1 }, // tuning: inspect every part at the start
};
