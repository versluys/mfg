// The player's own quoting arithmetic, done from numbers the ShopView already shows: route hours,
// station cost per hour, base defect rates and today's queues. It is a spreadsheet the player could
// keep, not a game rule. The sim decides what actually happens; this only estimates it.
import type { PartFamily, RouteStep, ShopView, Station } from '../shared/game';

export interface StepEstimate {
  index: number;
  step: RouteStep;
  station: Station | null;
  /** Parts arriving at this step, after scrap at earlier steps. Fractional: it is an expectation. */
  partsIn: number;
  /** Station hours for this step: setup plus parts times hours per part, or cycles times cycle hours. */
  hours: number;
  /** Extra hours of steps repeated by expected rework from this step. */
  reworkHours: number;
  /** Station cost per hour: cost per turn divided by hours per turn. */
  rate: number;
  cost: number;
  /** Days the lot waits behind today's queue at this station. */
  waitDays: number;
  /** Days of this station's weekly hours the lot itself uses. */
  workDays: number;
  /** Outside processes: lead time in days. */
  outsideDays: number;
}

export interface QuoteEstimate {
  family: PartFamily;
  quantity: number;
  /** Product of (1 - base defect rate) over scrap steps. */
  yieldShare: number;
  startQty: number;
  materialCost: number;
  steps: StepEstimate[];
  conversionCost: number;
  totalCost: number;
  costPerGoodPart: number;
  /** Today's day plus every wait, work and outside day, if released today. */
  shipDay: number;
}

export function stationFor(view: ShopView, process: string): Station | null {
  return view.stations.find(st => st.process === process) ?? null;
}

/** Hours a station can work in a week: its base hours times the people assigned, if it needs an operator
 *  (contract: each person adds the station's base hours). Display arithmetic, read from the view. */
export function weeklyHours(view: ShopView, st: Station): number {
  if (st.kind === 'outside') return 0;
  return st.needsOperator ? st.hoursPerTurn * Math.max(0, view.crew[st.id] ?? 0) : st.hoursPerTurn;
}

/** Station cost per hour it can work: weekly cost over weekly hours. */
export function rateOf(view: ShopView, st: Station | null): number {
  const hours = st ? weeklyHours(view, st) : 0;
  return st && hours > 0 ? st.costPerTurn / hours : 0;
}

export function estimateQuote(view: ShopView, familyId: string, quantity: number): QuoteEstimate | null {
  const family = view.families.find(f => f.id === familyId);
  if (!family || quantity <= 0) return null;
  const route = family.route;
  const yieldShare = route.reduce((y, st) => (st.onDefect === 'scrap' ? y * (1 - st.baseDefectRate) : y), 1);
  const startQty = Math.ceil(quantity / yieldShare - 1e-9);

  let parts = startQty;
  let elapsed = 0;
  const steps: StepEstimate[] = route.map((step, index) => {
    const station = stationFor(view, step.process);
    const partsIn = parts;
    const rate = rateOf(view, station);
    const cap = station ? weeklyHours(view, station) : 0;
    let hours = 0, cost = 0, waitDays = 0, workDays = 0, outsideDays = 0, reworkHours = 0;
    if (station?.outside) {
      cost = Math.ceil(partsIn) * station.outside.pricePerPart;
      outsideDays = station.outside.leadTurns * 7;
    } else if (station) {
      const perLoad = Math.max(1, step.partsPerLoad ?? station.batchSize);
      hours = station.cycleHours !== undefined
        ? station.setupHours + Math.ceil(partsIn / perLoad) * station.cycleHours
        : station.setupHours + partsIn * step.hoursPerPart;
      cost = hours * rate;
      if (step.onDefect === 'rework' && step.baseDefectRate > 0) {
        const from = step.reworkToStep ?? index;
        for (let j = from; j <= index; j++) {
          const rs = route[j];
          if (!rs) continue;
          const extra = partsIn * step.baseDefectRate * rs.hoursPerPart;
          reworkHours += extra;
          cost += extra * rateOf(view, stationFor(view, rs.process));
        }
      }
      const queue = view.loads.find(l => l.station === station.id)?.queueHours ?? 0;
      if (cap > 0) {
        waitDays = (queue / cap) * 7;
        workDays = ((hours + reworkHours) / cap) * 7;
      } else {
        waitDays = Infinity;
      }
    }
    elapsed += waitDays + workDays + outsideDays;
    if (step.onDefect === 'scrap') parts = partsIn * (1 - step.baseDefectRate);
    return { index, step, station, partsIn, hours, reworkHours, rate, cost, waitDays, workDays, outsideDays };
  });

  const materialCost = startQty * family.materialCostPerPart;
  const conversionCost = steps.reduce((a, st) => a + st.cost, 0);
  const totalCost = materialCost + conversionCost;
  return {
    family, quantity, yieldShare, startQty, materialCost, steps, conversionCost, totalCost,
    costPerGoodPart: totalCost / quantity,
    shipDay: Math.ceil(view.day + elapsed),
  };
}
