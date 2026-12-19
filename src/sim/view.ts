// The player's view of the shop. Owned by the Sim agent.
// Built field by field so nothing hidden (undetected defects, escapes, RNG state, customers' maximum
// prices, the scenario's customer profiles, sim bookkeeping) can reach the UI by accident. What the
// player's own people cost is theirs to know: labor gives it by station (issue #54) and people by
// name (issue #65). The view never says who the next hire would be.
import { people, stationLabor } from './cash';
import { computeLoads, findBottleneck } from './flow';
import type { ShopView } from '../shared/game';
import { boardView, knownCustomers } from './board';
import type { SimState } from './types';
import { yieldView } from './yield';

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
    customers: knownCustomers(s),
    ledger: s.ledger,
    receivables: s.receivables,
    overtime: s.overtime,
    labor: stationLabor(s),
    people: people(s),
    yield: yieldView(s),
    deliveries: s.office.marks,
    ...(boardView(s) ?? {}),
    lastTurnEvents: s.flow.events,
  };
  return structuredClone(view);
}
