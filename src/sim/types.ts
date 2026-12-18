// Sim-private types. Owned by the Sim agent.
//
// Everything the UI can see comes from the contract in src/shared/game.ts. This file holds only the
// bookkeeping the contract has no field for (work in progress at a station, when an outside lot comes
// back, hours worked this week). It is listed in docs/sim-spec.md as a possible contract request.
import type { FamilyId, LotId, ShopState, StationId, Tick } from '../shared/game';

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

/** The sim's full state: the contract's ShopState plus the private flow bookkeeping. */
export interface SimState extends ShopState {
  flow: FlowState;
}

/** Thrown when a move is not legal right now. The message says why in plain words. */
export class MoveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoveError';
  }
}
