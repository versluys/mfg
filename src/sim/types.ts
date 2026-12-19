// Sim-private types. Owned by the Sim agent.
//
// Everything the UI can see comes from the contract in src/shared/game.ts. This file holds only the
// bookkeeping the contract has no field for (work in progress at a station, when an outside lot comes
// back, hours worked this week, who is on the payroll, each customer's last deliveries). It is listed
// in docs/sim-spec.md as a possible contract request.
import type { BoardSettings, BuyerProfile, CustomerProfile, HireOption, HirePool, RivalProfile, StartingCrew } from '../data/types';
import type { BoardAward, BoardBid, BoardRfq, CustomerId, CustomerRecord, Day, DeliveryMark, FamilyId, FamilyYield, JobId, Lot, LotId, OvertimeDays, PersonId, RequestId, ShopId, ShopState, StationId, Tick, Turn, Usd } from '../shared/game';

/** A unit of work a station has started and not finished: one lot, or one furnace load. */
export interface ActiveWork {
  lots: LotId[];
  family: FamilyId;
  /** Hours of station time still needed, including any setup not yet done. */
  hoursLeft: number;
  /** Parts in the work. */
  parts: number;
  /** True when this work began with a changeover. The first lot after one makes more defects (issue #5). */
  changeover?: boolean;
  /** Inspection only: parts of the lot the inspector looks at, from the sampling share when work began. */
  inspected?: number;
}

/** A lot that has just finished a step, with what the yield rules need to know about how it was run. */
export interface DoneLot {
  lot: Lot;
  /** The station that ran the step; null for an outside process. */
  station: StationId | null;
  changeover: boolean;
  /** Parts an inspection looked at; undefined at any other step. */
  inspected?: number;
}

export interface FlowState {
  /** Work each station has started and not finished. Carries across ticks and weeks. */
  active: Record<StationId, ActiveWork | null>;
  /** Tick at which a lot at an outside process comes back. */
  outsideDue: Record<LotId, Tick>;
  /** Tick at which each lot joined the queue it is in, for the furnace's one-week hold rule. */
  queuedAt: Record<LotId, Tick>;
  /** Station hours worked and available so far this week. */
  weekWorked: Record<StationId, number>;
  weekAvailable: Record<StationId, number>;
  /** Station hours worked and available in the last full week. Utilization comes from these. */
  lastWorked: Record<StationId, number>;
  lastAvailable: Record<StationId, number>;
  /** Plain account of what happened since the clock last resumed. */
  events: string[];
  /** Counter for new lot ids. */
  nextLot: number;
  /** Defective parts in each lot that nobody has found, counted by the route step that made them.
   *  The contract's hiddenDefects holds each lot's total. A part carries at most one defect. */
  hidden: Record<LotId, Record<number, number>>;
  /** For a rework lot: the inspection step it goes straight back to once the reworked step is redone. */
  reworkReturn: Record<LotId, number>;
  /** The day each shipped job's customer reports the defective parts it received. */
  escapeDue: Record<JobId, Day>;
  /** For each job still in the shop: the longest any of its lots has waited in each station's queue,
   *  in clock hours, from joining the queue to work starting on it (issue #96). */
  waited: Record<JobId, Record<StationId, number>>;
  /** Set only in a projection's copy of the shop: waits are counted from this tick, not from before it. */
  waitFrom?: Tick;
}

/**
 * Game data a scenario keeps beside its StartingShop in src/data/: what each person costs, who can be
 * hired, how scripted customers post offers and when customers pay. The Designer owns the numbers; the
 * sim only reads them. A shop started without it has no wages and no scripted offers.
 */
export interface ScenarioRules {
  /** Weekly loaded cost of each person in the starting crew, by station. */
  wages: Record<StationId, Usd>;
  hireOptions: HireOption[];
  customerProfiles: CustomerProfile[];
  /** Days after delivery that a customer pays (net-30 is 30). */
  paymentTermsDays: number;
  /** Extra pay on the second shift, as a share of the day wage (0.2 is 20% more). */
  secondShiftPremium: number;
  /** What an overtime hour pays, as a multiple of the person's own hourly rate. */
  overtimeRate: number;
  /** How much a step's defect rate rises with how full its station was last week (issue #5): the
   *  rate is the base rate times (1 + defectLoadRise x utilization). Left out, load does not move it. */
  defectLoadRise?: number;
  /** How many times the usual defect rate the first lot after a changeover has. Left out, 1. */
  changeoverDefectFactor?: number;
  /** Days after delivery when a customer reports defective parts. Left out, 10. */
  escapeReportDays?: number;
  /** The board (design 5.7; issue #90): buyers, the other shops, and the numbers for the award rule,
   *  selling and earned growth. Left out, the shop has no board and plays as it did before one existed. */
  board?: { settings: BoardSettings; buyers: CustomerRecord[]; buyerProfiles: BuyerProfile[]; rivals: RivalProfile[] };
  /** The starting crew by name, by station (issue #65). Left out, people get plain names. */
  crew?: StartingCrew;
  /** The people who can be hired, by the hire option's station, in hiring order. Left out, or used
   *  up, a hire gets a plain name. */
  hirePool?: HirePool;
}

/** One person on the payroll of a station (issue #65: people are individuals). */
export interface PayrollEntry {
  id: PersonId;
  name: string;
  role: string;
  yearsExperience: number;
  /** Loaded weekly cost on the day shift. What they are paid is this, plus the premium while they
   *  hold a second-shift place (see wageAt in cash.ts). */
  baseWage: Usd;
  /** The week they joined; 0 for the starting crew. */
  sinceTurn: Turn;
  /** True for the owner, who cannot be let go. */
  owner?: boolean;
  /** Last week already paid for. A person hired in the review of week w is paid for week w at once. */
  paidThrough: Turn;
}

/** The front office: payroll, customers' delivery history and the offer counter. */
export interface OfficeState {
  rules: ScenarioRules;
  /** The people at each station, longest-serving first. Its length always equals crew[station]. The
   *  first peoplePerShift of them work the day shift and the rest the second (issues #54, #65). */
  payroll: Record<StationId, PayrollEntry[]>;
  /** Counter for new person ids. */
  nextPerson: number;
  /** People who have ever joined each station, for plain names when the scenario has none left. */
  joined: Record<StationId, number>;
  /** Names already taken from each list of the hire pool. A person let go does not come back. */
  poolUsed: Record<StationId, number>;
  /** Overtime pay earned at each station so far this week, paid at the week boundary. */
  overtimeDue: Record<StationId, Usd>;
  /** Each customer's most recent deliveries, oldest first: true when the job shipped on or before the
   *  promise day, complete, and no part of it has been reported defective since. */
  deliveries: Record<CustomerId, boolean[]>;
  /** The job behind each entry of `deliveries`, in step with it, so a reported escape finds its delivery. */
  deliveryJobs: Record<CustomerId, JobId[]>;
  /** Offers each customer will not post, after reported escapes (the profile's escapeCostsNextOrder). */
  skipOffers: Record<CustomerId, number>;
  /** The shop's own yield record by part family: only what inspection found and customers reported. */
  yieldBy: Record<FamilyId, FamilyYield>;
  /** The board, when the scenario has one. */
  board?: BoardState;
  /** Each customer's delivery record at the start of the game. */
  startScore: Record<CustomerId, number>;
  /** The shop's last deliveries for any customer, oldest first, as the record counts them (issue #96). */
  marks: DeliveryMark[];
  /** Set while a hired person runs the owner's station (Eric, Dec 19; issue #100): the station, the
   *  owner's own hours a week there, and the owner's payroll entry, kept for when the owner steps back on. */
  ownerOff?: { station: StationId; hours: number; entry: PayrollEntry };
  /** Counter for new offer ids. */
  nextOffer: number;
}

/** Another shop's private state (design 5.3). None of it reaches the view but the record. */
export interface RivalState {
  /** Hours of board work it has won and not yet worked off. */
  committed: number;
  /** The share of its hours its other customers take this week, 0 to 1. */
  otherWork: number;
  /** Its recent deliveries, oldest first, true when on time. */
  deliveries: boolean[];
  /** Its delivery record, the one number the player can see. */
  score: number;
  /** Board jobs it has won and not yet shipped: the day each ships and whether that is on time. */
  pending: { day: Day; good: boolean }[];
}

/** The board's private state (issue #90). */
export interface BoardState {
  /** The board's own seeded stream, apart from the game's, so the board changes no other draw. */
  rngState: number;
  /** Requests still open. `seen` is true once the shop's reach has covered the buyer. */
  requests: (BoardRfq & { seen: boolean })[];
  /** The player's sealed bids on open requests. */
  bids: Record<RequestId, BoardBid>;
  /** Awards on requests the shop saw, newest first. */
  awards: BoardAward[];
  rivals: Record<ShopId, RivalState>;
  /** Share of the region's buyers who know the shop, 0 to 1. */
  reach: number;
  /** Hours a week the owner sells. */
  sellingHours: number;
  /** Buyers whose requests the shop has seen. */
  known: CustomerId[];
  nextRequest: number;
  /** The week each buyer posts its next request. */
  nextRequestWeek: Record<CustomerId, number>;
  /** The shop's deliveries for any customer, oldest first, and the job behind each. */
  shopDeliveries: boolean[];
  shopDeliveryJobs: JobId[];
  /** Good board deliveries to buyers, and the day each makes its buyer a client if still good. */
  found: Record<JobId, Day>;
  /** Order patterns of buyers who have become clients. */
  clientProfiles: CustomerProfile[];
  /** Earned: the week each client's next order is due, by customer and family. */
  nextOfferWeek: Record<string, number>;
}

/** The sim's full state: the contract's ShopState plus the private flow and office bookkeeping. */
export interface SimState extends ShopState {
  /** Weekend overtime switched on for each station. Always present in the sim; optional in the contract. */
  overtime: Record<StationId, OvertimeDays>;
  flow: FlowState;
  office: OfficeState;
}

/** Thrown when a move is not legal right now. The message says why in plain words. */
export class MoveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoveError';
  }
}
