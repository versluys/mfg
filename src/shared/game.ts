// The contract between Sim and UI: the data model and the moves a seat can make. Owned by the Lead.
// A change here is its own PR, merged before work that depends on it.
// Shared units come first, then Phase 1 (shop flow, docs/design.md section 4), then the Phase 2
// network types (design section 5), which are not used until Phase 2 starts.

/** A whole number of turns since the game started. One turn is one week (design 5.1). */
export type Turn = number;
/** A whole number of days since the game started. Delay costs and promise dates are in days (design 5.2). */
export type Day = number;
/** Game hours since the start. The sim advances one tick per game hour; a week is 168 ticks. */
export type Tick = number;
/** Ticks in one game week. The clock pauses for a week review at each multiple of this. */
export const TICKS_PER_WEEK = 168;
/** US dollars. */
export type Usd = number;

export type ShopId = string;
export type PartId = string;
export type RequestId = string;
export type QuoteId = string;
export type OrderId = string;

/** A process step a shop can run, for example printing, heat treatment, machining, inspection. */
export type ProcessId = string;

// ===== Phase 1: shop flow (design section 4) =====

export type StationId = string;
export type FamilyId = string;
export type JobId = string;
export type LotId = string;
export type CustomerId = string;

/** What a station does. Outside processes are bought from another shop at a fixed price and lead time until Phase 2. */
export type StationKind = 'machine' | 'bench' | 'furnace' | 'inspection' | 'outside';

export interface Station {
  id: StationId;
  name: string;
  kind: StationKind;
  /** The process this station runs; route steps name a process, not a station. */
  process: ProcessId;
  /** Hours the station can work per turn (one week). Zero for outside processes. For a station the
   *  owner works part time this is the owner's hours there, until someone is hired (see below). */
  hoursPerTurn: number;
  /**
   * Hours a week a hired person works this station, when that differs from the owner's (Eric,
   * Dec 19: a hired inspector works 40 hours and takes the day shift so the owner can go and sell).
   * Set only on a station the owner works part time. When the first person is hired there, that
   * person takes the day shift, the owner steps off the station, and hoursPerTurn becomes this
   * number. When the last hired person is let go, the owner steps back on and hoursPerTurn is the
   * owner's hours again.
   */
  hiredHoursPerTurn?: number;
  /** Hours lost on a changeover. */
  setupHours: number;
  /** What counts as a changeover: a new part family, or only a new material (a powder change on a printer).
   *  Defaults to 'family'. */
  setupOn?: 'family' | 'material';
  /** Parts processed together in one cycle. 1 means one at a time; a furnace loads many. */
  batchSize: number;
  /** Hours per cycle for batch stations, where cycle time does not depend on how full the batch is. */
  cycleHours?: number;
  /** True if the station runs only while an operator is assigned. */
  needsOperator: boolean;
  /** People who can work this station at the same time (Eric, Dec 18: one at a mill or an inspection
   *  station, two at a bench). A person beyond that number works the second shift on the same station,
   *  adding hours after the day shift, not more hours inside it. A person beyond two full shifts
   *  cannot be hired. Ignored by stations that need no operator. Optional until the data fills it;
   *  without it every person works the day shift, as before. */
  peoplePerShift?: number;
  /** This station has no people of its own: the people of the named station work it, and an hour they
   *  spend here is an hour they do not spend there (Eric, Dec 18: the bandsaw is its own station, run
   *  by the bench's technicians). Hiring, letting go, overtime and wages all belong to the named
   *  station; `crew` and `labor` hold no entry for this one. peoplePerShift still limits how many can
   *  work here at once. Only for stations that need an operator. */
  crewFrom?: StationId;
  /** Price to buy one more of this station during the game. */
  purchasePrice?: Usd;
  /** Fixed cost per turn whether or not it runs (lease, power, maintenance). */
  costPerTurn: Usd;
  /** Outside processes only: price per part and weeks until the lot comes back (the sim counts it in ticks). */
  outside?: { pricePerPart: Usd; leadTurns: number };
}

/** What happens to a part found defective after a step. */
export type DefectOutcome = 'scrap' | 'rework';

export interface RouteStep {
  process: ProcessId;
  /** Name shown on screen, for example "Support removal". Several steps may share one process (and one station). */
  label?: string;
  /** Hours of station time per part, excluding setup. Ignored for batch stations, which use cycleHours. */
  hoursPerPart: number;
  /** Chance a part comes out of this step defective at light load with no recent setup, 0 to 1.
   *  The sim raises it with load and changeovers (design section 2, truth 5). */
  baseDefectRate: number;
  onDefect: DefectOutcome;
  /** For rework: index of the step the part returns to. */
  reworkToStep?: number;
  /** A part cannot ship until every required step is done (truth 1). Inspection steps may be optional. */
  required: boolean;
  /** Inspection steps only: share of defective parts an inspection finds, 0 to 1, always below 1 (truth 3). */
  catchRate?: number;
  /** Batch steps only: parts of this family in one load (a furnace load is one build plate). */
  partsPerLoad?: number;
}

export interface PartFamily {
  id: FamilyId;
  name: string;
  /** Material, for example an alloy. A station with setupOn 'material' pays setup only when this changes. */
  material?: string;
  /** Material bought when a job is released, per part. */
  materialCostPerPart: Usd;
  /** Parts of this family on one build plate. Work is released in whole plates (Eric, Dec 17).
   *  Optional for families with no plate, which release by part count. */
  partsPerPlate?: number;
  route: RouteStep[];
}

export interface JobOffer {
  id: JobId;
  customer: CustomerId;
  family: FamilyId;
  quantity: number;
  needDay: Day;
  /** The highest price per part this customer will currently accept. Hidden from the player. */
  maxPricePerPart?: Usd;
  /** Turn after which the offer disappears. */
  expiresTurn: Turn;
}

/**
 * 'short' (Eric, Dec 18): every lot of the job is through its route and scrap has left fewer good
 * parts than the customer ordered. The job waits at the dock until the player ships it short or
 * remakes the missing parts. Nothing ships short by itself.
 */
export type JobStatus = 'quoted' | 'won' | 'lost' | 'released' | 'short' | 'shipped' | 'paid';

export interface Job {
  id: JobId;
  offer: JobId;
  customer: CustomerId;
  family: FamilyId;
  quantity: number;
  pricePerPart: Usd;
  /** The day the customer needs the parts. Optional until the sim and data fill it everywhere. */
  needDay?: Day;
  promiseDay: Day;
  status: JobStatus;
  shippedDay?: Day;
  /** Parts of this job scrapped so far (found defective and not reworkable). Scrap rate on screen is
   *  scrappedParts divided by parts released. Optional until defects (#5) are built. */
  scrappedParts?: number;
  /** Parts delivered that later turned out defective (escapes). Known only after the customer reports them. */
  escapesReported?: number;
  /** Parts sent back through earlier steps so far because an inspection found a defect that can be fixed. */
  reworkedParts?: number;
  /** Parts released again as make-up lots to replace scrap (the 'remake' move). They count as parts released. */
  remadeParts?: number;
  /** Parts that actually shipped. Less than quantity when the job shipped short. Set when it ships. */
  shippedQuantity?: number;
}

/** Why a delivery counts against the record: shipped past the promise, shipped short, or a defect the customer reported later. */
export type DeliveryFault = 'late' | 'short' | 'escape';

/**
 * One delivery as the shop's record counts it (Eric, Dec 18: "I can't see it"; issue #80 section 5).
 * The record is a share of the last ten; these are the ten, so a screen can show which way it is
 * moving and what each bad one was.
 */
export interface DeliveryMark {
  job: JobId;
  customer: CustomerId;
  /** The day it shipped. */
  day: Day;
  /** Shipped by the promise, in full, and no defect reported since. A mark turns bad if a defect is reported later. */
  good: boolean;
  /** Why it is not good. Empty when good. More than one can apply. */
  faults: DeliveryFault[];
  /** Days shipped past the promise. Zero when on time. */
  daysLate: number;
  /** The station where one of the job's lots waited longest in a queue, and that wait in hours on
   *  the clock (nights and weekends count: the lot was waiting). Absent if no lot ever waited. */
  waitedAt?: StationId;
  waitedHours?: number;
}

/**
 * Where a released job stands against its promise, as the sim projects it (issue #80 section 5).
 * The projection runs the shop forward as it is set up now: the same crew, shifts, overtime and
 * selling hours, the lots already released, no new releases, and no part scrapped or sent back from
 * here on. It never uses defects nobody has found or draws the game has not made, so it is what a
 * shop's own schedule would say, not a look at the future. A job loses time against it whenever
 * something is scrapped or reworked.
 *
 * It costs a forward run, so it is not in the view. The sim gives it on request (projectJobs).
 */
export interface JobProjection {
  job: JobId;
  /** The day the job is projected to ship. Null if it does not ship inside the projection's horizon. */
  shipDay: Day | null;
  /** Days past the promise. Zero when projected on time. For a job past the horizon, counted to the horizon's last day. */
  daysLate: number;
  /** The station where the job's lots are projected to wait longest from now, and that wait in hours on the clock. */
  waitsAt?: StationId;
  waitsHours?: number;
}

/** A group of parts from one job moving through the route together. */
export interface Lot {
  id: LotId;
  job: JobId;
  /** Index of the route step the lot is waiting for or in. */
  step: number;
  quantity: number;
  /** Station whose queue holds the lot, or null while at an outside process. */
  station: StationId | null;
  /** Defects found by inspection and waiting for rework. Known to the player. */
  knownDefects: number;
  /** True while the station is working on this lot. Only waiting lots can be reordered.
   *  Optional until the sim fills it. */
  inWork?: boolean;
  /** True for parts going back through earlier steps to fix a defect an inspection found. */
  rework?: boolean;
  /** True for a make-up lot, released to replace parts of its job that were scrapped. */
  makeup?: boolean;
}

/**
 * What the shop knows about its own yield for one part family: what its inspections found and what
 * customers reported. It never counts a defect nobody has found, so it flatters a shop that inspects
 * little until the customers report back.
 */
export interface FamilyYield {
  family: FamilyId;
  /** Parts released to the floor, make-up parts included. */
  started: number;
  /** Parts found defective and scrapped. */
  scrapped: number;
  /** Parts sent back for rework. A part reworked twice counts twice. */
  reworked: number;
  /** Parts shipped to customers. */
  shipped: number;
  /** Shipped parts a customer has reported defective. */
  escapesReported: number;
}

export interface CustomerRecord {
  id: CustomerId;
  /** The company's name (Eric, Dec 18: clients have company names). Invented; no real companies (design 8). */
  name: string;
  /** What the company makes, for example "Hydraulic equipment builder". Optional until the data fills it. */
  business?: string;
  /** Share of recent deliveries on time and without reported escapes, 0 to 1. */
  deliveryScore: number;
  /** True for a buyer: a company in the region that does not buy from the shop directly yet and posts
   *  its requests on the board (design 5.7). It becomes a client, and this clears, once the shop has
   *  delivered one of its board jobs on time, in full and with no reported escape. Absent for a client. */
  buyer?: boolean;
}

// ----- The board, first slice (Eric, Dec 18: "Pull the phase 2 board forward. Sales and earned are
// both on the table"; design 5.7). Buyers post requests, the player bids against AI shops, and the
// award follows the evaluated price rule of design 5.2. The fuller network types are further down
// and are still unused. -----

/** A buyer's request for quote on the board. Every shop that can see it sees the same thing. */
export interface BoardRfq {
  id: RequestId;
  /** The company asking. It is in the view's customers, marked as a buyer or already a client. */
  customer: CustomerId;
  family: FamilyId;
  quantity: number;
  needDay: Day;
  /** The week review at which bids close and the award is made. Bids are sealed until then. */
  closingTurn: Turn;
  /** What a day past the need date costs the buyer. It is in the request, and it prices lateness in
   *  the award rule (design 5.2). */
  dailyCostOfDelay: Usd;
}

/** The player's sealed bid on a board request. One bid a request; a new one replaces it until bids close. */
export interface BoardBid {
  request: RequestId;
  pricePerPart: Usd;
  promiseDay: Day;
  /** The week it was placed or last changed. */
  turn: Turn;
}

/**
 * How the buyer priced one bid (design 5.2):
 * evaluated = bid + days promised past the need date x daily cost of delay + bid x risk markup,
 * and risk markup = 0.5 x (1 - the bidder's delivery score).
 */
export interface EvaluatedBid {
  /** The whole bid: price per part times quantity. */
  bid: Usd;
  /** Days promised past the need date; 0 when promised on or before it. */
  daysLate: number;
  delayCost: Usd;
  /** The bidder's delivery score when the award was made. */
  deliveryScore: number;
  riskMarkup: Usd;
  evaluated: Usd;
}

/**
 * The outcome of a board request, told to every bidder when bids close. It shows the winning bid
 * broken into the three parts of the rule beside the player's own, so the player can say why a bid
 * was lost. A real buyer rarely shows a losing bidder this much; the game does (design 5.7).
 */
export interface BoardAward {
  request: RequestId;
  customer: CustomerId;
  family: FamilyId;
  quantity: number;
  needDay: Day;
  /** The week review at which it was awarded. */
  turn: Turn;
  /** The shop that won: 'player', or an AI shop's id. Null when nobody bid. */
  winner: ShopId | 'player' | null;
  winning?: EvaluatedBid;
  /** The player's bid as the buyer priced it. Absent when the player did not bid. */
  mine?: EvaluatedBid;
  /** The job the win became, when the player won. */
  job?: JobId;
}

/**
 * What the player can know of another shop in the region: who it is, what it does, and its delivery
 * record. Never its queue, its prices or its bids before an award (design 5.3).
 */
export interface RivalShop {
  id: ShopId;
  /** An invented name. */
  name: string;
  processes: ProcessId[];
  /** Share of its last jobs delivered by the promised date, 0 to 1. */
  deliveryScore: number;
}

/**
 * Selling (design 5.7, "sold"). The owner spends hours each week selling in place of working a
 * station. Selling raises reach: the share of the region's buyers who know the shop exists and whose
 * requests it sees. Reach falls in weeks with no selling.
 */
export interface Selling {
  /** Hours a week the owner spends selling, set by the player. */
  hoursPerWeek: number;
  /** The station those hours come out of: the one the owner works. Null if the shop has no owner,
   *  or while a hired person runs the owner's station: selling then takes no station hours. */
  station: StationId | null;
  /** The most hours that can go to selling: the owner's own hours a week (Eric, Dec 19: capped at
   *  those hours whether or not someone is hired to run the owner's station). */
  maxHours: number;
  /** Share of the region's buyers who know the shop, 0 to 1. */
  reach: number;
}

/** 'credit' is money given back to a customer for delivered parts it reported defective. */
export type LedgerKind = 'material' | 'station' | 'labor' | 'outside' | 'receipt' | 'purchase' | 'hire' | 'credit';

export interface LedgerEntry {
  turn: Turn;
  kind: LedgerKind;
  /** Negative for money out, positive for money in. */
  amount: Usd;
  job?: JobId;
  note?: string;
}

export interface Receivable {
  job: JobId;
  amount: Usd;
  /** Delivery day plus 30 (net-30). */
  dueDay: Day;
}

export interface StationLoad {
  station: StationId;
  /** Hours of work waiting in the queue. */
  queueHours: number;
  /** Hours waiting now plus work released lots will bring back to this station later (for example a plate
   *  that returns to the bench for sawing and support removal after the furnace). The bottleneck is ranked
   *  on this divided by weekly capacity. Optional until the sim fills it. */
  forwardHours?: number;
  /** Hours worked last turn divided by hours available, 0 to 1. */
  utilization: number;
}

/**
 * Weekend days a station's crew comes in as overtime (Eric, Dec 18): 0 none, 1 Saturday, 2 Saturday and
 * Sunday. Overtime is the weekday crew working their own shift hours on those days.
 */
export type OvertimeDays = 0 | 1 | 2;

/**
 * Who works a station, on which shift, and what they cost. One entry per station that needs an operator.
 * The day shift is weekdays 08:00 to 16:00 and the second shift weekdays 16:00 to 24:00. The sim decides
 * who is on which shift from peoplePerShift; screens read it here and never work it out themselves.
 */
export interface StationLabor {
  station: StationId;
  /** People on the day shift. */
  dayShift: number;
  /** People on the second shift, paid a premium over the day wage (Eric, Dec 18: 20%). */
  secondShift: number;
  /** Wages for this station's people each week, shift premium included, before overtime. */
  wagesPerTurn: Usd;
  /** What one weekend day of overtime costs for this station's whole crew, at the overtime rate. */
  overtimePerDay: Usd;
  /** The next person hired here: the shift they would work and their weekly wage. Absent when both
   *  shifts are full and nobody more can be hired. */
  nextHire?: { shift: 'day' | 'second'; wagePerTurn: Usd };
}

export type PersonId = string;

/**
 * One person on the shop's payroll (Eric, Dec 18: a crew page with who works where, by name, and a way
 * to let people go). Names are invented. The sim decides the shift: the longest-serving people at a
 * station hold its day shift.
 */
export interface Person {
  id: PersonId;
  /** An invented name. */
  name: string;
  /** What they do, for example "Machinist". */
  role: string;
  station: StationId;
  shift: 'day' | 'second';
  /** Years in the trade. Shown to the player. No rule reads it yet: design truth 5 says quality moves
   *  with the operator, and that belongs with yield (issue #5). */
  yearsExperience: number;
  /** What they are paid each week, any second shift premium included. */
  wagePerTurn: Usd;
  /** The week they joined; 0 for the people the shop started with. */
  sinceTurn: Turn;
  /** True for the owner, who is paid nothing and cannot be let go. */
  owner?: boolean;
  /** True for the owner while a hired person runs the owner's station: on no shift, working no
   *  station hours. `station` still names the station the owner would go back to. */
  off?: boolean;
}

/**
 * The clock runs continuously (Eric, Dec 17: Mini Metro style). At the end of each week the sim stops
 * itself in 'week-review' so the player can quote and buy upgrades; 'running' resumes it.
 */
export type ClockPhase = 'running' | 'week-review';

/** Which moves are accepted in which phase. Moves outside their phase are rejected by the sim. */
export const MOVES_ANY_TIME = ['release', 'set-sampling', 'reorder-queue', 'set-overtime', 'remake', 'ship-short'] as const;
export const MOVES_IN_REVIEW = ['quote', 'bid', 'set-selling', 'buy-station', 'hire-operator', 'let-go', 'end-turn'] as const;

/**
 * What the player can see. Built by the sim from ShopState. It never contains hidden defects or a
 * customer's maximum price, so the UI cannot show what the shop does not know.
 */
export interface ShopView {
  /** Current game hour. */
  tick: Tick;
  phase: ClockPhase;
  /** Week number, starting at 1. */
  turn: Turn;
  day: Day;
  seed: number;
  cash: Usd;
  stations: Station[];
  /** People assigned to each station. Each person adds the station's base hours (labor is per station, design 5.6). */
  crew: Record<StationId, number>;
  /** Fixed cost per week not tied to a station (rent, insurance, software). */
  overheadPerTurn: Usd;
  families: PartFamily[];
  offers: Omit<JobOffer, 'maxPricePerPart'>[];
  jobs: Job[];
  lots: Lot[];
  loads: StationLoad[];
  /** Station with the largest queue relative to its capacity, if any work is waiting. */
  bottleneck: StationId | null;
  /** Share of parts inspected at each inspection station, 0 to 1, as set by the player. */
  inspectionSampling: Record<StationId, number>;
  customers: CustomerRecord[];
  ledger: LedgerEntry[];
  receivables: Receivable[];
  /** Weekend overtime switched on for each station; a station not listed has none.
   *  Optional until the sim fills it. */
  overtime?: Record<StationId, OvertimeDays>;
  /** Who works each station on which shift and what they cost. Optional until the sim fills it. */
  labor?: StationLabor[];
  /** Everyone on the payroll, by name, in the order they joined. Optional until the sim fills it. */
  people?: Person[];
  /** The shop's own record of its yield, one entry per part family it has released. Optional until
   *  the sim fills it. */
  yield?: FamilyYield[];
  /** Board requests the shop can see and that are still open (design 5.7). How many it sees depends
   *  on its reach. Optional until the sim fills it. */
  board?: BoardRfq[];
  /** The player's bids on open requests. */
  bids?: BoardBid[];
  /** Awards on requests the shop could see, newest first. The sim keeps a recent window, not all of them. */
  awards?: BoardAward[];
  /** The other shops in the region, as far as the player can know them. */
  rivals?: RivalShop[];
  /** The owner's selling hours and the shop's reach. */
  selling?: Selling;
  /** The shop's own delivery record as buyers on the board see it (design 5.2): the share of its last
   *  10 jobs, for any customer, shipped by the promised date, complete, and with no reported escape.
   *  A shop with no record starts at 0.80. It sets the risk markup on every board bid, so a screen can
   *  show a bid as the buyer will price it. Optional until the sim fills it. */
  deliveryScore?: number;
  /** The shop's last ten deliveries for any customer, oldest first, as its record counts them. A
   *  shop with no board has them too. Optional until the sim fills it. */
  deliveries?: DeliveryMark[];
  /** Plain-language account of what happened last turn, with numbers. No advice. */
  lastTurnEvents: string[];
}

/**
 * The sim's full state. Only src/sim/ reads the hidden fields. Same seed plus the same move log
 * reproduces it exactly.
 */
export interface ShopState extends Omit<ShopView, 'offers' | 'loads' | 'bottleneck' | 'labor' | 'people' | 'yield' | 'board' | 'bids' | 'awards' | 'rivals' | 'selling' | 'deliveryScore' | 'deliveries' | 'lastTurnEvents'> {
  offers: JobOffer[];
  /** Defective parts in each lot that no inspection has found yet. */
  hiddenDefects: Record<LotId, number>;
  /** Shipped parts that are defective and not yet reported by the customer. */
  hiddenEscapes: Record<JobId, number>;
  /** Family each station last ran, for setup. */
  lastFamily: Record<StationId, FamilyId | null>;
  /** Internal state of the seeded RNG. */
  rngState: number;
  /** Every applied move with the tick it was applied at, so replay does not depend on how fast the UI ran the clock. */
  moveLog: { tick: Tick; move: ShopMove }[];
}

/**
 * A scenario's opening position. src/data/ exports these and the sim builds a ShopState from one plus a
 * seed. How scripted customers post later offers is game data, not contract, and stays in src/data/.
 */
export interface StartingShop {
  cash: Usd;
  stations: Station[];
  /** People at each station that needs an operator. A station with no crew does no work. */
  crew: Record<StationId, number>;
  overheadPerTurn: Usd;
  families: PartFamily[];
  customers: CustomerRecord[];
  /** Offers on the table at the start. */
  offers: JobOffer[];
  /** Jobs already won at the start. */
  jobs: Job[];
}

/** Moves the player can make in Phase 1. 'end-turn' ends a week review and resumes the clock. */
export type ShopMove =
  | { type: 'quote'; offer: JobId; pricePerPart: Usd; promiseDay: Day }
  /** Release a job's material and work to the floor in lots (Eric, Dec 17: release in build plates).
   *  When platesPerLot is set and the family has partsPerPlate, the sim uses platesPerLot x partsPerPlate
   *  parts per lot and ignores lotSize. lotSize alone is for families with no plate. */
  | { type: 'release'; job: JobId; lotSize: number; platesPerLot?: number }
  | { type: 'set-sampling'; station: StationId; share: number }
  | { type: 'reorder-queue'; station: StationId; lots: LotId[] }
  | { type: 'buy-station'; station: Station }
  | { type: 'hire-operator'; station: StationId }
  /** Let a person go (Eric, Dec 18). Week review only. They leave at once and are not paid for the
   *  week ahead. The owner cannot be let go. */
  | { type: 'let-go'; person: PersonId }
  /** Switch a station's weekend overtime (Eric, Dec 18: on and off with the workload, in place of a
   *  hire). Accepted while the clock runs. Overtime hours are paid at the overtime rate. */
  | { type: 'set-overtime'; station: StationId; days: OvertimeDays }
  /** Release a make-up lot for the parts of a job that have been scrapped and not yet replaced (Eric,
   *  Dec 18: the player chooses between remaking and shipping short). Material is bought again. Allowed
   *  as soon as the scrap is known, while the clock runs or in review. */
  | { type: 'remake'; job: JobId }
  /** Ship a job that is 'short' with the good parts it has. The customer is invoiced for the parts
   *  that ship. Refused unless the job's status is 'short'. */
  | { type: 'ship-short'; job: JobId }
  /** Bid on a board request (design 5.7): a price per part and a promise date, sealed until bids close.
   *  Week review only. A second bid on the same request replaces the first. */
  | { type: 'bid'; request: RequestId; pricePerPart: Usd; promiseDay: Day }
  /** Set the hours a week the owner spends selling in place of working their station. Week review only.
   *  Refused above the owner's hours. */
  | { type: 'set-selling'; hours: number }
  | { type: 'end-turn' };

// ===== Phase 2: the network (design section 5) =====

/** How far an outside shop's capability is proven (design 5.5). */
export type EvidenceTier = 'claimed' | 'assessed' | 'validated';

/** The size and kind of part a capability can take. Kept abstract until the Designer defines part families. */
export interface Envelope {
  /** Largest part dimension in millimeters. */
  maxSizeMm: number;
  /** Part families this capability accepts. Empty means any. */
  families: string[];
}

export interface Shop {
  id: ShopId;
  name: string;
  owner: 'player' | 'ai';
  /** Map position in kilometers from the region center. */
  location: { x: number; y: number };
  /** Inside the 60-minute drive region (design 5.4). */
  inRegion: boolean;
  cash: Usd;
  /** Share of recent jobs shipped by the promised date and passed first inspection, 0 to 1 (design 5.2). */
  deliveryScore: number;
}

export interface Capability {
  shop: ShopId;
  process: ProcessId;
  envelope: Envelope;
  /** Hours of this process the shop can run per turn. */
  capacityPerTurn: number;
  /** Price per hour when the shop is empty; the AI raises it as the shop fills (design 5.3). */
  baseRate: Usd;
  evidenceTier: EvidenceTier;
  /** Probability-like reliability, 0 to 1, that drives how far actual delivery slips (design 5.3). */
  reliability: number;
}

export interface Part {
  id: PartId;
  family: string;
  /** Process steps the part needs, in order. */
  steps: ProcessId[];
  quantity: number;
}

export interface Route {
  part: PartId;
  /** One entry per step, with the shop assigned to run it. */
  steps: { process: ProcessId; shop: ShopId }[];
  /** True once a first article has passed. Changing a shop on a qualified route triggers requalification (design 5.5). */
  qualified: boolean;
}

export interface BuyerRequest {
  kind: 'buyer';
  id: RequestId;
  part: PartId;
  quantity: number;
  needDay: Day;
  closingTurn: Turn;
  requiredTier: EvidenceTier;
  /** Daily cost of delay used in the award rule, set per request (design 5.2, 7). */
  dailyCostOfDelay: Usd;
}

export interface ProcessRequest {
  kind: 'process';
  id: RequestId;
  requestingShop: ShopId;
  process: ProcessId;
  envelope: Envelope;
  quantity: number;
  neededByDay: Day;
  closingTurn: Turn;
}

export type BoardRequest = BuyerRequest | ProcessRequest;

export interface Quote {
  id: QuoteId;
  request: RequestId;
  biddingShop: ShopId;
  price: Usd;
  promiseDay: Day;
}

export type OrderStatus = 'awarded' | 'in-work' | 'shipped' | 'inspected';

export interface Order {
  id: OrderId;
  awardedQuote: QuoteId;
  status: OrderStatus;
  actualShipDay?: Day;
  passedFirstInspection?: boolean;
}

export interface DeliveryRecord {
  shop: ShopId;
  order: OrderId;
  promisedDay: Day;
  actualDay: Day;
  passedFirstInspection: boolean;
}

/** Everything needed to show the game and to replay it. */
export interface TurnState {
  turn: Turn;
  seed: number;
  shops: Shop[];
  capabilities: Capability[];
  parts: Part[];
  routes: Route[];
  openRequests: BoardRequest[];
  quotes: Quote[];
  orders: Order[];
  deliveryRecords: DeliveryRecord[];
}

/**
 * Moves a seat can make in a turn (design 5.1). The player and every AI shop use exactly these.
 * The player sees AI shops' tiers and delivery records but never their queues; a queue shows only
 * through the price and promise date in a Quote answering a ProcessRequest (design 5.3).
 */
export type NetworkMove =
  | { type: 'post-process-request'; shop: ShopId; request: Omit<ProcessRequest, 'id' | 'kind' | 'requestingShop'> }
  | { type: 'quote'; shop: ShopId; request: RequestId; price: Usd; promiseDay: Day }
  | { type: 'decline'; shop: ShopId; request: RequestId }
  | { type: 'end-turn'; shop: ShopId };
