// Public API of the simulation. The UI imports the sim only from here. Owned by the Sim agent.
// Data types and the phase lists are the contract's (src/shared/game.ts); they are re-exported here
// for convenience. SimState is the contract's ShopState plus private flow bookkeeping.
export { createRng, nextRandom, type Rng } from './rng';
export { createGame, createShop, applyMove, step, runToReview, replay, movePhase, weekOf, dayOf } from './engine';
export { buildView } from './view';
export { computeLoads, findBottleneck, forwardHours, queueHours, weeklyCapacity, crewFactor, crewHost, crewBorrowers, isChangeover } from './flow';
export { hoursAvailable, inLoadWindow, runsAroundTheClock, SHIFT_START_HOUR, SHIFT_DAYS, SHIFT_HOURS } from './calendar';
export { canLoadAt, crewHoursAt, isCrewed, maxCrew, personHours, shiftCrew, staffedAt, stationHoursFor, MAX_SHIFTS, SECOND_SHIFT_START_HOUR, type Roster } from './calendar';
export { hashState, stableStringify } from './hash';
export { deliveryScore, SCORE_WINDOW } from './cash';
export { evaluateBid, priceBid, shopScore } from './board';
export { projectJobs, PROJECTION_WEEKS } from './project';
export { defectRate, hiddenIn, missingParts } from './yield';
export { partsWorked } from './flow';
export { rulesFor, noRules, NET_DAYS } from './scenario';
export { MoveError, type SimState, type FlowState, type ActiveWork, type BoardState, type DoneLot, type OfficeState, type RivalState, type PayrollEntry, type ScenarioRules } from './types';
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
