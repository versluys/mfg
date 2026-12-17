// Designer-local types. Owned by the Designer.
// These extend the Phase 1 contract in src/shared/game.ts with fields the starting shop needs but the
// contract does not carry yet. Each one is listed in the Option A PR as a proposed contract change for
// the Lead. Sim should treat them as data it may read, not as rules, until the Lead moves them into
// the contract or rejects them.

import type {
  CustomerId,
  CustomerRecord,
  FamilyId,
  PartFamily,
  RouteStep,
  Station,
  StationId,
  Usd,
} from '../shared/game';

/** Whether a stainless powder change on the printer is needed between two families. */
export type Alloy = '316L' | '17-4PH';

/**
 * A route step with a human label and Designer extras.
 * - `label`: the name of the step on screen. Several steps can share one process (and so one station),
 *   which is how per-station labor makes depowder, saw and support removal compete for one technician.
 * - `catchRate`: inspection steps only. Share of hidden defects an inspection finds, 0 to 1.
 * - `partsPerLoad`: batch steps only. How many parts of this family fill one load. A furnace load is one
 *   build plate, and a plate holds a different count for each family, so a single Station.batchSize
 *   cannot say it.
 */
export interface DesignerRouteStep extends RouteStep {
  label: string;
  catchRate?: number;
  partsPerLoad?: number;
}

/** A part family with Designer extras: the alloy (for powder changes) and how many fit on a plate. */
export interface DesignerPartFamily extends PartFamily {
  route: DesignerRouteStep[];
  alloy: Alloy;
  /** Parts nested on one build plate. Releasing a lot in whole plates avoids printing a part-empty plate. */
  partsPerPlate: number;
  /** Printer hours for one full plate, excluding the build setup. */
  buildHoursPerPlate: number;
  /** Printer hours per plate for plate install, powder load and inert gas purge. */
  buildSetupHoursPerPlate: number;
}

/**
 * One person on the payroll. Labor is per station (design 5.6, assumption 2): each person is the
 * capacity of one station and does not move to where work piles up.
 */
export interface CrewMember {
  role: string;
  station: StationId;
  /** Loaded weekly cost (wage, taxes, benefits). Zero for the owner, who takes no wage in the sim. */
  wagePerTurn: Usd;
}

/** A role the player can hire into, and the station that person becomes the capacity of. */
export interface HireOption {
  role: string;
  station: StationId;
  wagePerTurn: Usd;
}

/**
 * How a scripted customer posts jobs: the template for its JobOffer values. Sim fills in id, needDay,
 * expiresTurn and the drawn quantity with the seeded RNG.
 */
export interface CustomerProfile {
  customer: CustomerId;
  family: FamilyId;
  /** Turn of the first offer. */
  firstOfferTurn: number;
  /** Turns between offers. */
  everyTurns: number;
  /** Typical parts per order. Sim may vary it within quantityRange. */
  quantity: number;
  quantityRange: [number, number];
  /** Days from the offer's turn to its need date. */
  needAfterDays: number;
  /** Turns an offer stays open (design 7, request open time). */
  openTurns: number;
  /** Starting hidden maximum price per part. */
  maxPricePerPart: Usd;
  /** Share the maximum price drops for each point of delivery score lost, 0 to 1. A proposal for Sim. */
  priceSensitivity: number;
  /** True if one reported escape costs the customer's next order. A proposal for Sim. */
  escapeCostsNextOrder: boolean;
}

/** The whole starting shop, as one object Sim and QA can load. */
export interface StartingShop {
  id: string;
  name: string;
  startingCash: Usd;
  /** Rent, utilities and insurance per turn, not tied to a station. */
  overheadPerTurn: Usd;
  /** Customer payment terms in days after delivery. */
  paymentTermsDays: number;
  stations: Station[];
  families: DesignerPartFamily[];
  crew: CrewMember[];
  hireOptions: HireOption[];
  customers: CustomerRecord[];
  customerProfiles: CustomerProfile[];
  /** Starting share of parts inspected at each inspection station, 0 to 1. */
  inspectionSampling: Record<StationId, number>;
}
