// The player's view of the shop. Owned by the Sim agent.
// Built field by field so nothing hidden (undetected defects, escapes, RNG state, customers' maximum
// prices, the scenario's customer profiles, sim bookkeeping) can reach the UI by accident.
import { computeLoads, findBottleneck } from './flow';
import type { ShopView } from '../shared/game';
import type { SimState } from './types';

export function buildView(s: SimState): ShopView {
  const view: ShopView = {
    tick: s.tick,
    phase: s.phase,
    turn: s.turn,
    day: s.day,
    seed: s.seed,
    cash: s.cash,
    stations: s.stations,
    crew: s.crew,
    overheadPerTurn: s.overheadPerTurn,
    families: s.families,
    offers: s.offers.map(({ maxPricePerPart: _hidden, ...visible }) => visible),
    jobs: s.jobs,
    lots: s.lots,
    loads: computeLoads(s),
    bottleneck: findBottleneck(s),
    inspectionSampling: s.inspectionSampling,
    customers: s.customers,
    ledger: s.ledger,
    receivables: s.receivables,
    lastTurnEvents: s.flow.events,
  };
  return structuredClone(view);
}
