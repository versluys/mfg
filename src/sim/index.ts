// Public API of the simulation. The UI imports the sim only from here. Owned by the Sim agent.
// Data types and the phase lists are the contract's (src/shared/game.ts); they are re-exported here
// for convenience. SimState is the contract's ShopState plus private flow bookkeeping.
export { createRng, nextRandom, type Rng } from './rng';
export { createGame, createShop, applyMove, step, runToReview, replay, movePhase, weekOf, dayOf } from './engine';
export { buildView } from './view';
export { computeLoads, findBottleneck, forwardHours, queueHours, weeklyCapacity, crewFactor, isChangeover } from './flow';
export { hoursAvailable, inLoadWindow, runsAroundTheClock, SHIFT_START_HOUR, SHIFT_DAYS, SHIFT_HOURS } from './calendar';
export { hashState, stableStringify } from './hash';
export { MoveError, type SimState, type FlowState, type ActiveWork } from './types';
export {
  TICKS_PER_WEEK,
  MOVES_ANY_TIME,
  MOVES_IN_REVIEW,
  type Tick,
  type ClockPhase,
  type ShopView,
  type ShopMove,
  type StartingShop,
} from '../shared/game';
