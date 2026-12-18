// Small test shops for the sim's unit tests. Owned by the Sim agent.
// Every number here is a test value chosen to make a rule visible, not game data. The real starting
// shop comes from src/data/ (Designer, issue #13).
import type { Job, PartFamily, RouteStep, StartingShop, Station } from '../../src/shared/game';

export const station = (p: Partial<Station> & Pick<Station, 'id' | 'process'>): Station => ({
  name: p.id,
  kind: 'machine',
  hoursPerTurn: 40,
  setupHours: 0,
  batchSize: 1,
  needsOperator: true,
  costPerTurn: 0,
  ...p,
});

export const stepAt = (process: string, hoursPerPart: number, extra: Partial<RouteStep> = {}): RouteStep => ({
  process,
  hoursPerPart,
  baseDefectRate: 0,
  onDefect: 'scrap',
  required: true,
  ...extra,
});

export const wonJob = (id: string, family: string, quantity: number): Job => ({
  id,
  offer: id,
  customer: 'C1',
  family,
  quantity,
  pricePerPart: 100,
  promiseDay: 999,
  status: 'won',
});

/**
 * A printer that runs unattended around the clock (140 h a week) feeding one-shift post-processing:
 * bench 1.25 h per part (32 parts a week), mill 0.5 h (80 a week), inspection 0.4 h on 15 h (37.5 a
 * week). The printer can make 56 parts a week. Releasing 50 a week overloads the bench first.
 */
export function miniShop(jobs = 20, perJob = 50): StartingShop {
  const bracket: PartFamily = {
    id: 'bracket',
    name: 'Bracket',
    material: '17-4PH',
    materialCostPerPart: 10,
    route: [stepAt('print', 2.5), stepAt('bench', 1.25), stepAt('mill', 0.5), stepAt('inspect', 0.4)],
  };
  return {
    cash: 100_000,
    stations: [
      station({ id: 'printer', process: 'print', hoursPerTurn: 140, needsOperator: false, setupHours: 3, setupOn: 'material', costPerTurn: 2800 }),
      station({ id: 'bench', process: 'bench', kind: 'bench' }),
      station({ id: 'mill', process: 'mill', setupHours: 2, costPerTurn: 600 }),
      station({ id: 'inspect', process: 'inspect', kind: 'inspection', hoursPerTurn: 15 }),
    ],
    crew: { bench: 1, mill: 1, inspect: 1 },
    overheadPerTurn: 1000,
    families: [bracket],
    customers: [],
    offers: [],
    jobs: Array.from({ length: jobs }, (_, i) => wonJob(`J${i + 1}`, 'bracket', perJob)),
  };
}

/** Bench (1 h a part, 8 parts a day) feeding a furnace that runs 10 h cycles around the clock. */
export function furnaceShop(opts: { partsPerLoad?: number; batchSize?: number; quantities: number[] }): StartingShop {
  const fam: PartFamily = {
    id: 'nozzle',
    name: 'Nozzle',
    materialCostPerPart: 0,
    route: [stepAt('bench', 1), stepAt('stress', 0, opts.partsPerLoad ? { partsPerLoad: opts.partsPerLoad } : {}), stepAt('inspect', 0.1)],
  };
  return {
    cash: 0,
    stations: [
      station({ id: 'bench', process: 'bench', kind: 'bench' }),
      station({ id: 'furnace', process: 'stress', kind: 'furnace', hoursPerTurn: 168, needsOperator: false, batchSize: opts.batchSize ?? 6, cycleHours: 10 }),
      station({ id: 'inspect', process: 'inspect', kind: 'inspection' }),
    ],
    crew: { bench: 1, inspect: 1 },
    overheadPerTurn: 0,
    families: [fam],
    customers: [],
    offers: [],
    jobs: opts.quantities.map((q, i) => wonJob(`F${i + 1}`, 'nozzle', q)),
  };
}
