// Designer-only data types. Owned by the Designer.
// The opening position itself is the contract StartingShop in src/shared/game.ts. The types here hold
// game data the contract leaves to src/data/: how scripted customers post offers, what each person
// costs, who the player can hire, and the build plate numbers behind each family's route.
// Sim may read them as data. They are not rules.

import type { CustomerId, FamilyId, StationId, Usd } from '../shared/game';

/**
 * Weekly loaded cost (wage, taxes, benefits) of each person in the starting crew, by station. Labor is
 * per station (design 5.6, assumption 2), so a station's crew count times this is its weekly labor cost.
 * Zero for a station run by the owner, who takes no wage in the sim.
 */
export type StartingWages = Record<StationId, Usd>;

/** A role the player can hire into, and the station that person becomes the capacity of. */
export interface HireOption {
  role: string;
  station: StationId;
  /** Loaded weekly cost of the new hire. */
  wagePerTurn: Usd;
}

/** A person by name (Eric, Dec 18). Names are invented; nobody here is a real person. */
export interface CrewMember {
  name: string;
  /** What they do, for example "Machinist". */
  role: string;
  /** Years in the trade. Shown on the crew page. No rule reads it yet (design truth 5, issue #5). */
  yearsExperience: number;
  /** True for the owner, who is the player. */
  owner?: boolean;
}

/** The people a shop starts with, by station, longest-serving first. One for each person in the crew. */
export type StartingCrew = Record<StationId, CrewMember[]>;

/** The people who can be hired, by the hire option's station, in the order they are hired. */
export type HirePool = Record<StationId, CrewMember[]>;

/** How a family's parts sit on a build plate. The route's print and furnace steps are derived from these. */
export interface PlateNumbers {
  /** Parts nested on one build plate. Releasing a lot in whole plates avoids printing a part-empty plate. */
  partsPerPlate: number;
  /** Printer hours for one full plate, excluding the build setup. */
  buildHoursPerPlate: number;
  /** Printer hours per plate for plate install, powder load and inert gas purge. */
  buildSetupHoursPerPlate: number;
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

/** Scenario settings that are not part of the contract StartingShop. */
export interface ScenarioSettings {
  id: string;
  name: string;
  /** Customer payment terms in days after delivery. */
  paymentTermsDays: number;
  /** Starting share of parts inspected at each inspection station, 0 to 1. */
  inspectionSampling: Record<StationId, number>;
  /** Extra pay for a person on the second shift, as a share of the day wage: 0.2 is 20% more. */
  secondShiftPremium: number;
  /** What an overtime hour pays, as a multiple of the person's own hourly rate. */
  overtimeRate: number;
  /** How much a step's defect rate rises with how full its station is (design truth 5). A proposal for
   *  Sim: the rate is the step's base rate times (1 + defectLoadRise x utilization), where utilization
   *  is the share of the station's available hours it worked last week, 0 to 1. At 1 a station that
   *  worked every available hour makes defects at twice its base rate. */
  defectLoadRise: number;
  /** How many times the usual defect rate the first lot after a changeover has (design truth 5). */
  changeoverDefectFactor: number;
  /** Days after delivery when a customer reports the defective parts it received. */
  escapeReportDays: number;
}
