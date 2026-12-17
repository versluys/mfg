// Sim-local types. Owned by the Sim agent.
//
// The clock names (Tick, TICKS_PER_WEEK, ClockPhase, MOVES_ANY_TIME, MOVES_IN_REVIEW, tick, phase,
// moveLog with ticks) mirror the Lead's contract PR #15 exactly. Once #15 merges they are imported
// from src/shared/game.ts and the duplicates here are deleted.
//
// FlowState is bookkeeping the contract has no field for yet (work in progress at a station, when an
// outside lot comes back, hours worked this week). It is listed in docs/sim-spec.md as a contract
// request for the Lead.
import type {
  CustomerRecord,
  FamilyId,
  Job,
  JobOffer,
  LotId,
  PartFamily,
  RouteStep,
  ShopMove,
  ShopState,
  ShopView,
  Station,
  StationId,
  Usd,
} from '../shared/game';

// ----- Mirrors of contract PR #15 (second commit, Option A fields) -----

/** Station with setupOn. Mirrors PR #15. */
export type SimStation = Station & {
  /** What counts as a changeover: a new part family, or only a new material. Defaults to 'family'. */
  setupOn?: 'family' | 'material';
};
/** Route step with label, catchRate and partsPerLoad. Mirrors PR #15. */
export type SimRouteStep = RouteStep & {
  label?: string;
  catchRate?: number;
  /** Batch steps only: parts of this family in one load. Falls back to the station's batchSize. */
  partsPerLoad?: number;
};
/** Part family with material. Mirrors PR #15. */
export type SimFamily = Omit<PartFamily, 'route'> & { material?: string; route: SimRouteStep[] };
/** Moves with hire-operator naming a station. Mirrors PR #15. */
export type SimMove = Exclude<ShopMove, { type: 'hire-operator' }> | { type: 'hire-operator'; station: StationId };

/** Game hours since the start. One tick is one game hour. Mirrors contract PR #15. */
export type Tick = number;
/** Ticks in one game week. Mirrors contract PR #15. */
export const TICKS_PER_WEEK = 168;
/** Mirrors contract PR #15. */
export type ClockPhase = 'running' | 'week-review';
/** Moves accepted while the clock runs or is paused. Mirrors contract PR #15. */
export const MOVES_ANY_TIME = ['release', 'set-sampling', 'reorder-queue'] as const;
/** Moves accepted only in the week review. 'end-turn' resumes the clock. Mirrors contract PR #15. */
export const MOVES_IN_REVIEW = ['quote', 'buy-station', 'hire-operator', 'end-turn'] as const;

/** What a game starts from. The Designer's starting shop (issue #13) will be shaped like this. */
export interface StartingShop {
  cash: Usd;
  stations: SimStation[];
  /** People assigned to each station that needs an operator. */
  crew: Record<StationId, number>;
  /** Fixed cost per week not tied to a station. */
  overheadPerTurn?: Usd;
  families: SimFamily[];
  customers?: CustomerRecord[];
  offers?: JobOffer[];
  /** Jobs already won at the start. Until quoting lands (issue #6) this is how work enters a game. */
  jobs?: Job[];
}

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

/** The sim's full state: the contract's ShopState plus the clock (PR #15) and flow bookkeeping. */
export type SimState = Omit<ShopState, 'moveLog' | 'operators' | 'stations' | 'families'> & {
  tick: Tick;
  phase: ClockPhase;
  stations: SimStation[];
  families: SimFamily[];
  crew: Record<StationId, number>;
  overheadPerTurn: Usd;
  moveLog: { tick: Tick; move: SimMove }[];
  flow: FlowState;
};

/** What the player sees: the contract's ShopView plus the PR #15 fields. */
export type SimView = Omit<ShopView, 'operators' | 'stations' | 'families'> & {
  tick: Tick;
  phase: ClockPhase;
  stations: SimStation[];
  families: SimFamily[];
  crew: Record<StationId, number>;
  overheadPerTurn: Usd;
};

/** Thrown when a move is not legal right now. The message says why in plain words. */
export class MoveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoveError';
  }
}
