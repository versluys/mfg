// Yield as a flow (design 4; truths 1, 3 and 5; issue #5; Eric, Dec 18: "scrap isn't a factor yet and
// needs to be"). Owned by the Sim agent.
//
// A step makes defects when a lot finishes it. They stay hidden until an inspection step looks at the
// part. Inspection looks at the share of parts the player has set and finds its catch rate of the
// defects among them. A found defect is scrapped or sent back for rework, as the step that made it
// says. What nobody finds ships (cash.ts) and the customer reports it later.
//
// Every draw goes through the game's seeded generator, and no draw is made where the chance is zero,
// so a shop whose steps make no defects plays exactly as it did before this file existed.
import type { FamilyId, FamilyYield, Lot, LotId, RouteStep, Station } from '../shared/game';
import { money } from './cash';
import { familyOfLot, routeLot } from './flow';
import { draw } from './rng';
import { MoveError, type DoneLot, type SimState } from './types';

/** Never certain: even the worst hour leaves some parts good. */
const MAX_DEFECT_RATE = 0.95;

// ---------- Bookkeeping ----------

/** Hidden defects in a lot, all origins together. */
export function hiddenIn(s: SimState, id: LotId): number {
  return Object.values(s.flow.hidden[id] ?? {}).reduce((n, c) => n + c, 0);
}

/** Keep the contract's per-lot total in step with the sim's count by origin, and drop empty entries. */
function syncHidden(s: SimState, id: LotId): void {
  const byStep = s.flow.hidden[id];
  if (byStep) for (const k of Object.keys(byStep)) if ((byStep[Number(k)] ?? 0) <= 0) delete byStep[Number(k)];
  const total = hiddenIn(s, id);
  if (total > 0) s.hiddenDefects[id] = total;
  else {
    delete s.hiddenDefects[id];
    delete s.flow.hidden[id];
  }
}

/** The shop's yield record for a family, made on first use. */
export function yieldOf(s: SimState, family: FamilyId): FamilyYield {
  return (s.office.yieldBy[family] ??= { family, started: 0, scrapped: 0, reworked: 0, shipped: 0, escapesReported: 0 });
}

/** The record for the player's view: families the shop has released, in the scenario's order. */
export function yieldView(s: SimState): FamilyYield[] {
  return s.families.flatMap(f => (s.office.yieldBy[f.id] ? [s.office.yieldBy[f.id] as FamilyYield] : []));
}

/**
 * When a lot is split, its hidden defects are shared in proportion to the parts each side takes,
 * rounded down for the part split off. Call before the original's quantity is reduced.
 */
export function splitHidden(s: SimState, from: Lot, to: Lot, moved: number): void {
  const byStep = s.flow.hidden[from.id];
  if (!byStep || from.quantity <= 0) return;
  const out: Record<number, number> = {};
  for (const k of Object.keys(byStep).map(Number).sort((a, b) => a - b)) {
    const n = Math.floor(((byStep[k] ?? 0) * moved) / from.quantity);
    if (n > 0) {
      out[k] = n;
      byStep[k] = (byStep[k] ?? 0) - n;
    }
  }
  if (Object.keys(out).length > 0) s.flow.hidden[to.id] = out;
  syncHidden(s, from.id);
  syncHidden(s, to.id);
}

// ---------- Making defects ----------

/**
 * The chance a good part comes out of a step defective (truth 5: not a fixed machine percentage).
 * The step's base rate, raised by how full the station was last week and by a changeover:
 *
 *   rate = base x (1 + defectLoadRise x utilization) x (changeoverDefectFactor after a changeover)
 *
 * Utilization is the share of its available hours the station worked in the last full week, 0 to 1,
 * the number the load board shows. In week 1 there is no last week, so it is 0. An outside process
 * has no utilization the shop can know.
 */
export function defectRate(s: SimState, step: RouteStep, station: Station | null, changeover: boolean): number {
  if (step.baseDefectRate <= 0) return 0;
  const rules = s.office.rules;
  let u = 0;
  if (station) {
    const avail = s.flow.lastAvailable[station.id] ?? 0;
    u = avail > 0 ? Math.min(1, (s.flow.lastWorked[station.id] ?? 0) / avail) : 0;
  }
  const load = 1 + (rules.defectLoadRise ?? 0) * u;
  const change = changeover ? rules.changeoverDefectFactor ?? 1 : 1;
  // A step that always fails (a base rate of 1, used in tests) is not softened.
  return Math.min(step.baseDefectRate >= 1 ? 1 : MAX_DEFECT_RATE, step.baseDefectRate * load * change);
}

/** One draw for each good part in the lot. Nothing is drawn when the step makes no defects. */
function makeDefects(s: SimState, lot: Lot, stepIndex: number, step: RouteStep, station: Station | null, changeover: boolean): void {
  const rate = defectRate(s, step, station, changeover);
  if (rate <= 0) return;
  const good = lot.quantity - hiddenIn(s, lot.id);
  let made = 0;
  for (let i = 0; i < good; i++) if (draw(s) < rate) made += 1;
  if (made === 0) return;
  const byStep = (s.flow.hidden[lot.id] ??= {});
  byStep[stepIndex] = (byStep[stepIndex] ?? 0) + made;
  syncHidden(s, lot.id);
}

// ---------- Inspection ----------

/**
 * An inspection of a lot (truth 3: never every defect). The inspector looks at `inspected` of the
 * lot's parts. Each hidden defect is among them with chance inspected / quantity, and is then found
 * with the step's catch rate: one draw per hidden defect. Found defects leave the lot. Scrap is gone;
 * rework goes back as its own lot to the step that can fix it and then straight to this inspection
 * again, without repeating the steps in between.
 */
function inspect(s: SimState, lot: Lot, stepIndex: number, step: RouteStep, inspected: number): void {
  const byStep = s.flow.hidden[lot.id];
  if (!byStep || inspected <= 0 || lot.quantity <= 0) return;
  const fam = familyOfLot(s, lot);
  const job = s.jobs.find(j => j.id === lot.job);
  const before = lot.quantity;
  const chance = Math.min(1, inspected / before) * (step.catchRate ?? 0);
  let scrapped = 0;
  const said: string[] = [];
  for (const k of Object.keys(byStep).map(Number).sort((a, b) => a - b)) {
    let found = 0;
    for (let i = 0; i < (byStep[k] ?? 0); i++) if (draw(s) < chance) found += 1;
    if (found === 0) continue;
    byStep[k] = (byStep[k] ?? 0) - found;
    lot.quantity -= found;
    const origin = fam.route[k];
    const made = origin?.label ?? origin?.process ?? `step ${k + 1}`;
    if (origin?.onDefect === 'rework') {
      const back = origin.reworkToStep ?? k;
      s.flow.nextLot += 1;
      const rework: Lot = { id: `L${s.flow.nextLot}`, job: lot.job, step: back, quantity: found, station: null, knownDefects: found, inWork: false, rework: true };
      if (lot.makeup) rework.makeup = true;
      s.lots.splice(s.lots.indexOf(lot) + 1, 0, rework);
      s.flow.reworkReturn[rework.id] = stepIndex;
      if (job) job.reworkedParts = (job.reworkedParts ?? 0) + found;
      yieldOf(s, fam.id).reworked += found;
      said.push(`${found} back to ${fam.route[back]?.label ?? 'an earlier step'} as ${rework.id} for rework (made at ${made})`);
      routeLot(s, rework);
    } else {
      scrapped += found;
      said.push(`${found} scrapped (made at ${made})`);
    }
  }
  if (scrapped > 0) {
    if (job) job.scrappedParts = (job.scrappedParts ?? 0) + scrapped;
    yieldOf(s, fam.id).scrapped += scrapped;
  }
  syncHidden(s, lot.id);
  if (said.length > 0) s.flow.events.push(`Inspection of ${lot.id}, ${lot.job}: looked at ${inspected} of ${before} ${fam.name} parts. ${said.join('; ')}. ${lot.quantity} passed.`);
}

// ---------- A lot finishes a step ----------

/**
 * What happens when a lot finishes the step it was in: the step makes its defects, an inspection
 * finds some, and the lot moves on. A rework lot goes from the reworked step straight to the
 * inspection that sent it back. A lot with no parts left is taken off the floor.
 */
export function completeStep(s: SimState, d: DoneLot): void {
  const lot = d.lot;
  const fam = familyOfLot(s, lot);
  const index = lot.step;
  const step = fam.route[index];
  const station = d.station ? s.stations.find(x => x.id === d.station) ?? null : null;
  if (step) {
    makeDefects(s, lot, index, step, station, d.changeover);
    if (step.catchRate !== undefined && d.inspected !== undefined) inspect(s, lot, index, step, d.inspected);
  }
  if (lot.quantity <= 0) {
    s.lots = s.lots.filter(l => l.id !== lot.id);
    delete s.flow.hidden[lot.id];
    delete s.hiddenDefects[lot.id];
    delete s.flow.queuedAt[lot.id];
    delete s.flow.reworkReturn[lot.id];
    s.flow.events.push(`${lot.id} has no parts left.`);
    return;
  }
  const back = s.flow.reworkReturn[lot.id];
  if (back !== undefined && index < back) {
    lot.step = back;
  } else {
    if (back !== undefined) {
      // Through its inspection again: these are ordinary parts now.
      delete s.flow.reworkReturn[lot.id];
      delete lot.rework;
      lot.knownDefects = 0;
    }
    lot.step = index + 1;
  }
  routeLot(s, lot);
}

/** The route steps a lot still has ahead of the one it is waiting for or in. */
export function stepsAhead(s: SimState, lot: Lot): number[] {
  const length = familyOfLot(s, lot).route.length;
  const back = s.flow.reworkReturn[lot.id];
  const from = back !== undefined && lot.step < back ? back : lot.step + 1;
  const out: number[] = [];
  for (let i = from; i < length; i++) out.push(i);
  return out;
}

// ---------- The player's choice on scrap (Eric, Dec 18) ----------

/** Parts a job is missing: what the customer ordered less every part still in its lots. */
export function missingParts(s: SimState, jobId: string): number {
  const job = s.jobs.find(j => j.id === jobId);
  if (!job) return 0;
  return job.quantity - s.lots.filter(l => l.job === jobId).reduce((n, l) => n + l.quantity, 0);
}

/**
 * Release a make-up lot for the parts a job has lost to scrap and not yet replaced. Material is
 * bought again. Allowed as soon as the scrap is known, on a job that is on the floor or waiting short
 * at the dock. The make-up lot runs the whole route and can scrap too.
 */
export function remake(s: SimState, jobId: string): void {
  const job = s.jobs.find(j => j.id === jobId);
  if (!job) throw new MoveError(`No job ${jobId}.`);
  if (job.status !== 'released' && job.status !== 'short') throw new MoveError(`Job ${jobId} is ${job.status}; only a job on the floor or short at the dock can be remade.`);
  const missing = missingParts(s, jobId);
  if (missing <= 0) throw new MoveError(`Job ${jobId} is missing no parts.`);
  const fam = s.families.find(f => f.id === job.family);
  if (!fam) throw new MoveError(`Job ${jobId} has unknown family ${job.family}.`);
  const material = fam.materialCostPerPart * missing;
  s.cash -= material;
  s.ledger.push({ turn: s.turn, kind: 'material', amount: -material, job: job.id, note: 'Make-up lot' });
  s.flow.nextLot += 1;
  const lot: Lot = { id: `L${s.flow.nextLot}`, job: job.id, step: 0, quantity: missing, station: null, knownDefects: 0, inWork: false, makeup: true };
  s.lots.push(lot);
  job.remadeParts = (job.remadeParts ?? 0) + missing;
  job.status = 'released';
  yieldOf(s, fam.id).started += missing;
  s.flow.events.push(`Remake for ${job.id}: ${missing} ${fam.name} part${missing === 1 ? '' : 's'} released as ${lot.id}, material ${money(material)}.`);
  routeLot(s, lot);
}
