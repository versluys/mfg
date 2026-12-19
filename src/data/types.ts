// Designer-only data types. Owned by the Designer.
// The opening position itself is the contract StartingShop in src/shared/game.ts. The types here hold
// game data the contract leaves to src/data/: how scripted customers post offers, what each person
// costs, who the player can hire, and the build plate numbers behind each family's route.
// Sim may read them as data. They are not rules.

import type { CustomerId, FamilyId, ProcessId, StationId, Usd } from '../shared/game';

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

// ---------- The board, first slice (Eric, Dec 18; design 5.7; issue #89) ----------

/**
 * A buyer: a company in the region that does not buy from the shop yet and posts its requests on the
 * board. Its CustomerRecord is in the scenario's buyers list, not in the StartingShop's customers.
 */
export interface BuyerProfile {
  customer: CustomerId;
  family: FamilyId;
  /** Turn of its first request, and turns between requests. */
  firstRequestTurn: number;
  everyTurns: number;
  /** Typical parts per request. Sim may vary it within quantityRange. */
  quantity: number;
  quantityRange: [number, number];
  /** Days from the request's turn to its need date. */
  needAfterDays: number;
  /** Week reviews a request stays open for bids before it closes (design 7, request open time). */
  openTurns: number;
  /** What a day past the need date costs this buyer. Printed in the request (design 5.2). */
  dailyCostOfDelay: Usd;
  /** The reach at which the shop sees this buyer's requests, 0 to 1. A proposal for Sim. */
  knowsAt: number;
  /** Once it is a client: the most it pays per part, and how it reacts to a poor record, as in CustomerProfile. */
  maxPricePerPart: Usd;
  priceSensitivity: number;
  escapeCostsNextOrder: boolean;
}

/**
 * Another shop in the region (design 5.3). It bids on buyers' requests by fixed rules. The player
 * sees only its name, its processes and its delivery record.
 */
export interface RivalProfile {
  id: string;
  /** A description, not a company name (design 8). */
  name: string;
  processes: ProcessId[];
  /** Part families it can make. It does not bid on any other. */
  families: FamilyId[];
  /** Hours a week of the process that limits it. */
  capacityPerTurn: number;
  /** Hours of that process one part takes it, by family. */
  hoursPerPart: Record<FamilyId, number>;
  /** Its price per part with an empty shop, by family. */
  basePricePerPart: Record<FamilyId, Usd>;
  /** How much its price rises as it fills: price = base x (1 + priceRise x utilization). */
  priceRise: number;
  /** Days of queue wait it quotes at 50% load. Wait grows with utilization u as u / (1 - u) (design 5.3). */
  waitDaysAtHalf: number;
  /** The share of its capacity its other customers take in a week: lowest and highest, drawn each week. */
  otherWork: [number, number];
  /** Chance a job ships by its promised day, 0 to 1. */
  reliability: number;
  /** Days late when it does not: fewest and most. */
  lateDays: [number, number];
  /** Its delivery record at the start. */
  deliveryScore: number;
}

/** Numbers for the award rule, selling and earned growth. */
export interface BoardSettings {
  /** Risk markup = riskMarkup x (1 - delivery score) (design 5.2 and 7). */
  riskMarkup: number;
  /** A shop with no record starts here (design 7). */
  newShopScore: number;
  /** Jobs the shop's own record looks back over (design 7). */
  scoreWindow: number;
  /** Share of the region's buyers who know the shop at the start, 0 to 1. */
  startReach: number;
  /** What one hour of selling in a week adds, as a share of the buyers who do not know the shop yet. */
  reachPerSellingHour: number;
  /** Reach lost in a week with no selling. */
  reachLostPerIdleWeek: number;
  /** Earned: how a client's order size moves with its record. Size = 1 + earnedSize x (record - newShopScore), kept inside earnedSizeRange. */
  earnedSize: number;
  earnedSizeRange: [number, number];
  /** Earned: a client with a record at or above this orders a week sooner; below earnedSlowerBelow, a week later. */
  earnedSoonerAt: number;
  earnedSlowerBelow: number;
  /** Awards the shop keeps on its board screen. */
  awardsKept: number;
}
