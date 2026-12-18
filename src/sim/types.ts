// Sim-private types. Owned by the Sim agent.
//
// Everything the UI can see comes from the contract in src/shared/game.ts. This file holds only the
// bookkeeping the contract has no field for (work in progress at a station, when an outside lot comes
// back, hours worked this week, who is on the payroll, each customer's last deliveries). It is listed
// in docs/sim-spec.md as a possible contract request.
import type { CustomerProfile, HireOption, HirePool, StartingCrew } from '../data/types';
import type { CustomerId, FamilyId, LotId, OvertimeDays, PersonId, ShopState, StationId, Tick, Turn, Usd } from '../shared/game';

/** A unit of work a station has started and not finished: one lot, or one furnace load. */
export interface ActiveWork {
  lots: LotId[];
  family: FamilyId;
  /** Hours of station time still needed, including any setup not yet done. */
  hoursLeft: number;
  /** Parts in the work. */
  parts: number;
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
  /** Each customer's most recent deliveries, oldest first, true when shipped on or before the promise day. */
  deliveries: Record<CustomerId, boolean[]>;
  /** Each customer's delivery record at the start of the game. */
  startScore: Record<CustomerId, number>;
  /** Counter for new offer ids. */
  nextOffer: number;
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
