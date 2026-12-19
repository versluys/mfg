// Material flow: queues, routing, station work, loads and the bottleneck. Owned by the Sim agent.
import {
  TICKS_PER_WEEK,
  type FamilyId,
  type Lot,
  type LotId,
  type PartFamily,
  type RouteStep,
  type Station,
  type StationId,
  type StationLoad,
  type Tick,
} from '../shared/game';
import { sellingOf } from './board';
import { canLoadAt, crewHoursAt, hoursAvailable, isCrewed, sellingCut, shiftCrew, SHIFT_DAYS } from './calendar';
import type { ActiveWork, DoneLot, SimState } from './types';
import { splitHidden, stepsAhead } from './yield';

const EPS = 1e-9;

export function familyOfLot(s: SimState, lot: Lot): PartFamily {
  const job = s.jobs.find(j => j.id === lot.job);
  if (!job) throw new Error(`Lot ${lot.id} belongs to unknown job ${lot.job}`);
  const fam = s.families.find(f => f.id === job.family);
  if (!fam) throw new Error(`Job ${job.id} has unknown family ${job.family}`);
  return fam;
}

function stepOf(s: SimState, lot: Lot): RouteStep | undefined {
  return familyOfLot(s, lot).route[lot.step];
}

/**
 * Parts of a lot a station works on. An inspection station looks at the share of parts the player has
 * set, in whole parts (design 4: inspecting less ships faster and lets more through). Every other
 * station works every part.
 */
export function partsWorked(s: SimState, st: Station, lot: Lot): number {
  if (st.kind !== 'inspection') return lot.quantity;
  return Math.round(lot.quantity * (s.inspectionSampling[st.id] ?? 1));
}

/** A batch station runs fixed cycles (cycleHours) that do not depend on how full the load is. */
export function isBatch(st: Station): boolean {
  return st.cycleHours !== undefined;
}

/**
 * How many people's worth of base hours a station has. Design 5.6, assumption 2: labor is per station
 * and people do not move. A station that needs an operator gets hoursPerTurn for each person in its
 * crew and does nothing with none. A station that runs unattended gets its base hours with no crew.
 * A batch station needs no crew to start a load (issue #25; the loading time is not modeled yet).
 */
export function crewFactor(s: SimState, st: Station): number {
  if (st.kind === 'outside') return 0;
  if (isBatch(st)) return 1;
  if (!st.needsOperator) return 1;
  if (st.crewFrom !== undefined) {
    // A station worked by another station's people (issue #77): as many of them as it has room for,
    // on each shift they work.
    const host = crewHost(s, st);
    const split = shiftCrew(host, s.crew[host.id] ?? 0);
    const room = st.peoplePerShift ?? Infinity;
    return Math.min(room, split.day) + Math.min(room, split.second);
  }
  // People with a place to work: both shifts, up to the station's room on each (issue #54).
  const split = shiftCrew(st, s.crew[st.id] ?? 0);
  return split.day + split.second;
}

/**
 * Station hours available in the hour starting at `tick`. A crewed station gets them from its people,
 * shift by shift, with any weekend overtime (calendar.ts); the others from the plain calendar.
 */
export function stationHoursAt(s: SimState, st: Station, tick: Tick): number {
  if (st.crewFrom !== undefined && isCrewed(st)) {
    // What it could work this hour if the host's people came to it: no more than it has room for.
    const host = crewHost(s, st);
    const hours = crewHoursAt(host, s.crew[host.id] ?? 0, s.overtime[host.id] ?? 0, tick);
    return Math.min(st.peoplePerShift ?? Infinity, hours);
  }
  if (isCrewed(st)) {
    const hours = crewHoursAt(st, s.crew[st.id] ?? 0, s.overtime[st.id] ?? 0, tick);
    // The owner's hours spent selling are not worked at the owner's station (issue #90).
    const sell = sellingOf(s);
    return sell.station?.id === st.id ? Math.max(0, hours - sellingCut(st, sell.hours, s.overtime[st.id] ?? 0, tick)) : hours;
  }
  return crewFactor(s, st) * hoursAvailable(st, tick);
}

/**
 * Weekly capacity in hours: base hours times the crew. For a batch station this is the Designer's
 * hoursPerTurn (cycle hours it can run in a week given the load window), used to rank the bottleneck
 * and route lots. Its utilization is measured against all 168 clock hours instead.
 */
export function weeklyCapacity(s: SimState, st: Station): number {
  // Each weekend day of overtime adds one more day of everyone's hours.
  // A station worked by another's people follows that station's overtime.
  const overtime = isCrewed(st) ? (s.overtime[crewHost(s, st).id] ?? 0) / SHIFT_DAYS : 0;
  const sell = sellingOf(s);
  const sold = sell.station?.id === st.id ? Math.min(st.hoursPerTurn, sell.hours) : 0;
  return Math.max(0, crewFactor(s, st) * st.hoursPerTurn - sold) * (1 + overtime);
}

// ---------- A station worked by another station's people (Eric, Dec 18; issue #77) ----------

/** The station whose people work this one: the one named by crewFrom, else itself. */
export function crewHost(s: SimState, st: Station): Station {
  if (st.crewFrom === undefined) return st;
  return s.stations.find(x => x.id === st.crewFrom) ?? st;
}

/** The stations that have no people of their own and are worked by this station's people. */
export function crewBorrowers(s: SimState, host: Station): Station[] {
  return s.stations.filter(x => x.crewFrom === host.id && x.id !== host.id && isCrewed(x));
}

/**
 * How long the work a station would do next has waited: the tick it joined the queue, then the lot's
 * number, so of two lots queued in the same hour the one released first counts as waiting longer.
 * Null when the station has nothing to do.
 */
function waitingSince(s: SimState, st: Station): [number, number] | null {
  const active = s.flow.active[st.id];
  const ids = active ? active.lots : queuedLots(s, st.id).slice(0, 1).map(l => l.id);
  if (ids.length === 0) return null;
  const since = Math.min(...ids.map(id => s.flow.queuedAt[id] ?? -1));
  const lot = Math.min(...ids.map(id => Number(id.replace(/\D/g, '')) || 0));
  return [since, lot];
}

/**
 * One hour at a station and the stations its people also work. The people who are in make one pool
 * of hours, and an hour spent at one station is an hour not spent at another.
 *
 * People go to work in the order it has waited. First each station with work gets one person, the
 * station whose next lot has waited longest first, while people last. Then whoever is left joins the
 * stations in the same order, up to each one's room. A borrowing station never takes more than it
 * has room for (one saw, one person). Hours a station cannot use go back to the pool.
 * Returns the hours worked at each.
 */
export function workShared(s: SimState, host: Station, borrowers: Station[], tick: Tick, done: DoneLot[]): Record<StationId, number> {
  const worked: Record<StationId, number> = {};
  let pool = stationHoursAt(s, host, tick);
  const order = [host, ...borrowers]
    .map((st, i) => ({ st, since: waitingSince(s, st), i }))
    .filter((x): x is { st: Station; since: [number, number]; i: number } => x.since !== null)
    .sort((a, b) => a.since[0] - b.since[0] || a.since[1] - b.since[1] || a.i - b.i);
  const room = (st: Station): number => (st.id === host.id ? Infinity : st.peoplePerShift ?? Infinity);
  for (const first of [true, false]) {
    for (const { st } of order) {
      if (pool <= EPS) break;
      const left = room(st) - (worked[st.id] ?? 0);
      const share = Math.min(pool, first ? 1 : Infinity, left);
      if (share <= EPS) continue;
      const w = workStation(s, st, share, done);
      worked[st.id] = (worked[st.id] ?? 0) + w;
      pool -= w;
    }
  }
  return worked;
}

/**
 * True if running `next` after `last` is a changeover. With setupOn 'material' only a change of
 * material counts (a powder change on a printer); otherwise any change of family does. A station
 * that has never run pays setup on its first job.
 */
export function isChangeover(s: SimState, st: Station, last: FamilyId | null, next: FamilyId): boolean {
  if (last === null) return true;
  if (last === next) return false;
  if (st.setupOn !== 'material') return true;
  const mat = (id: FamilyId): string => {
    const f = s.families.find(x => x.id === id);
    return f?.material ?? id;
  };
  return mat(last) !== mat(next);
}

/** Parts in one load of a family's step at a batch station: the step's partsPerLoad, else the station's batchSize. */
function loadSize(st: Station, step: RouteStep | undefined): number {
  return Math.max(1, step?.partsPerLoad ?? st.batchSize);
}

/** Lots waiting in a station's queue, in queue order, excluding work the station has started. */
export function queuedLots(s: SimState, stationId: StationId): Lot[] {
  const active = new Set(s.flow.active[stationId]?.lots ?? []);
  return s.lots.filter(l => l.station === stationId && !active.has(l.id));
}

/** Lots at a batch station grouped into loads of one family at one route step, in queue order. */
function batchGroups(s: SimState, lots: Lot[]): { family: FamilyId; step: RouteStep | undefined; lots: Lot[] }[] {
  const groups: { key: string; family: FamilyId; step: RouteStep | undefined; lots: Lot[] }[] = [];
  for (const l of lots) {
    const fam = familyOfLot(s, l);
    const key = `${fam.id}#${l.step}`;
    let g = groups.find(x => x.key === key);
    if (!g) {
      g = { key, family: fam.id, step: fam.route[l.step], lots: [] };
      groups.push(g);
    }
    g.lots.push(l);
  }
  return groups;
}

/**
 * Hours of work at a station: what is left of started work plus everything queued, with setup paid
 * at each changeover in queue order. Batch stations count one cycle per full or partial load.
 * These are station hours; a crew of two clears them twice as fast.
 */
export function queueHours(s: SimState, st: Station): number {
  const active = s.flow.active[st.id];
  let hours = active?.hoursLeft ?? 0;
  let fam: FamilyId | null = s.lastFamily[st.id] ?? null;
  const queue = queuedLots(s, st.id);
  if (isBatch(st)) {
    for (const g of batchGroups(s, queue)) {
      if (isChangeover(s, st, fam, g.family)) hours += st.setupHours;
      fam = g.family;
      const parts = g.lots.reduce((n, l) => n + l.quantity, 0);
      hours += Math.ceil(parts / loadSize(st, g.step)) * (st.cycleHours ?? 0);
    }
  } else {
    for (const l of queue) {
      const f = familyOfLot(s, l).id;
      const parts = partsWorked(s, st, l);
      if (parts <= 0) continue;
      if (isChangeover(s, st, fam, f)) hours += st.setupHours;
      fam = f;
      hours += parts * (stepOf(s, l)?.hoursPerPart ?? 0);
    }
  }
  return hours;
}

/**
 * Hours of work still to come back to a process: for every released lot, each route step after the
 * one it is waiting for or in that uses `process`. The current step is not counted here; it is in
 * the queue hours of the station that holds the lot (or at an outside process). One-at-a-time steps
 * count quantity x hoursPerPart, without setup (the order they will arrive in is not known yet).
 * Batch steps count one cycle per full or partial load, grouping parts by family and step.
 * `proto` is a station that runs the process; it says whether the process is batch and its load size.
 */
function futureHours(s: SimState, process: string, proto: Station): number {
  let hours = 0;
  const batchParts = new Map<string, { step: RouteStep; parts: number }>();
  for (const lot of s.lots) {
    const route = familyOfLot(s, lot).route;
    // Only work that will return: the lot is at this process now or has already been through it.
    // A lot that has not reached the process yet is not counted; see sim-spec 7 for why.
    // A rework lot has been through every step up to the inspection that sent it back.
    const seen = Math.max(lot.step, s.flow.reworkReturn[lot.id] ?? 0);
    if (!route.slice(0, seen + 1).some(r => r.process === process)) continue;
    // A rework lot skips from the reworked step to its inspection (yield.ts), so only the steps it
    // will really run are counted.
    for (const i of stepsAhead(s, lot)) {
      const r = route[i] as RouteStep;
      if (r.process !== process) continue;
      if (isBatch(proto)) {
        const key = `${familyOfLot(s, lot).id}#${i}`;
        const g = batchParts.get(key) ?? { step: r, parts: 0 };
        g.parts += lot.quantity;
        batchParts.set(key, g);
      } else {
        hours += partsWorked(s, proto, lot) * r.hoursPerPart;
      }
    }
  }
  for (const g of batchParts.values()) hours += Math.ceil(g.parts / loadSize(proto, g.step)) * (proto.cycleHours ?? 0);
  return hours;
}

/**
 * Forward load of a station (issue #30): the work waiting at it now (queueHours) plus its share of
 * the work that released lots will still bring back to its process. In Option A a plate waiting at
 * the furnace will return to the bench twice (saw, then support removal); that bench work counts
 * here, though it is not in the bench's queue yet.
 *
 * When several in-house stations run the same process, the future work is shared in proportion to
 * their weekly capacity, which is how routing will spread it (least load relative to capacity). A
 * station with no crew gets no share unless every station of that process has none; then they share
 * it evenly. Outside processes have no forward load.
 */
export function forwardHours(s: SimState, st: Station): number {
  if (st.kind === 'outside') return 0;
  const now = queueHours(s, st);
  const peers = s.stations.filter(x => x.process === st.process && x.kind !== 'outside');
  const future = futureHours(s, st.process, st);
  if (future <= EPS) return now;
  const totalCap = peers.reduce((n, x) => n + weeklyCapacity(s, x), 0);
  if (totalCap <= 0) return now + future / peers.length;
  return now + (future * weeklyCapacity(s, st)) / totalCap;
}

export function computeLoads(s: SimState): StationLoad[] {
  return s.stations.map(st => {
    const avail = s.flow.lastAvailable[st.id] ?? 0;
    const worked = s.flow.lastWorked[st.id] ?? 0;
    return {
      station: st.id,
      queueHours: round(queueHours(s, st)),
      forwardHours: round(forwardHours(s, st)),
      utilization: avail > 0 ? round(worked / avail) : 0,
    };
  });
}

/**
 * The station with the most remaining work relative to its weekly capacity (design 4, issue #30).
 * Remaining work is the forward load: waiting now plus what released lots will still bring back.
 * Weekly capacity is base hours times crew; a batch station's is its cycle hours a week. A station
 * with work and no crew has zero capacity and is the bottleneck. Outside processes are not stations
 * with capacity and are never the bottleneck. Ties go to the earlier station in the list.
 */
export function findBottleneck(s: SimState): StationId | null {
  let best: StationId | null = null;
  let bestRatio = 0;
  for (const st of s.stations) {
    if (st.kind === 'outside') continue;
    // People shared with other stations are counted once: a host is measured with the work of the
    // stations its people also run. Each of those is still measured alone, against its own room.
    const q = forwardHours(s, st) + crewBorrowers(s, st).reduce((n, b) => n + forwardHours(s, b), 0);
    if (q <= EPS) continue;
    const cap = weeklyCapacity(s, st);
    const ratio = cap > 0 ? q / cap : Infinity;
    if (ratio > bestRatio + EPS) {
      bestRatio = ratio;
      best = st.id;
    }
  }
  return best;
}

function newLotId(s: SimState): LotId {
  s.flow.nextLot += 1;
  return `L${s.flow.nextLot}`;
}

/** Split `quantity` parts off a lot into a new lot placed right after it in the same queue. */
function splitLot(s: SimState, lot: Lot, quantity: number): Lot {
  // Hidden defects are shared in proportion to the parts each side takes (yield.ts). A rework lot's
  // parts are all known defects, and both halves still owe the same inspection.
  const rest: Lot = { ...lot, id: newLotId(s), quantity, knownDefects: lot.rework ? quantity : 0, inWork: false };
  splitHidden(s, lot, rest, quantity);
  lot.quantity -= quantity;
  if (lot.rework) lot.knownDefects = lot.quantity;
  const back = s.flow.reworkReturn[lot.id];
  if (back !== undefined) s.flow.reworkReturn[rest.id] = back;
  s.lots.splice(s.lots.indexOf(lot) + 1, 0, rest);
  const at = s.flow.queuedAt[lot.id];
  if (at !== undefined) s.flow.queuedAt[rest.id] = at;
  return rest;
}

/**
 * Send a lot to the station for its current step. In-house stations are preferred over outside ones;
 * among in-house stations the one with the least work waiting relative to its capacity wins. A lot past its last step is
 * finished: it leaves every queue and waits for the rest of its job, which ships whole (cash.ts).
 */
export function routeLot(s: SimState, lot: Lot): void {
  const fam = familyOfLot(s, lot);
  const step = fam.route[lot.step];
  delete s.flow.queuedAt[lot.id];
  if (!step) {
    lot.station = null;
    s.flow.events.push(`${lot.id} finished its route: ${lot.quantity} ${fam.name} parts ready to ship.`);
    return;
  }
  const candidates = s.stations.filter(st => st.process === step.process);
  const inHouse = candidates.filter(st => st.kind !== 'outside');
  if (inHouse.length > 0) {
    // Least work waiting relative to weekly capacity. A station with no crew is chosen only if every
    // candidate has none, so a bought machine with nobody to run it does not swallow work.
    const score = (st: Station): number => {
      const cap = weeklyCapacity(s, st);
      return cap > 0 ? queueHours(s, st) / cap : Infinity;
    };
    let pick = inHouse[0] as Station;
    let best = score(pick);
    for (const st of inHouse.slice(1)) {
      const q = score(st);
      if (q < best - EPS) {
        pick = st;
        best = q;
      }
    }
    lot.station = pick.id;
    s.flow.queuedAt[lot.id] = s.tick;
    return;
  }
  const out = candidates[0];
  if (!out || !out.outside) throw new Error(`No station runs process ${step.process}`);
  const leadTicks = out.outside.leadTurns * TICKS_PER_WEEK;
  const cost = out.outside.pricePerPart * lot.quantity;
  lot.station = null;
  s.flow.outsideDue[lot.id] = s.tick + leadTicks;
  s.cash -= cost;
  s.ledger.push({ turn: s.turn, kind: 'outside', amount: -cost, job: lot.job, note: `${lot.id} to ${out.name}` });
  s.flow.events.push(`${lot.id} sent to ${out.name}: ${lot.quantity} parts, $${cost}, back in ${leadTicks} h.`);
}

/** Lots of `family` that will still need this station's process and are not already at such a station. */
function moreComing(s: SimState, st: Station, family: FamilyId): boolean {
  const sameProcess = new Set(s.stations.filter(x => x.process === st.process && x.kind !== 'outside').map(x => x.id));
  return s.lots.some(l => {
    if (l.station !== null && sameProcess.has(l.station)) return false;
    const fam = familyOfLot(s, l);
    if (fam.id !== family) return false;
    return fam.route.slice(l.step).some(r => r.process === st.process);
  });
}

/**
 * Pick the next work for an idle station, or null if it should stay idle.
 * - One-at-a-time stations take the lot at the head of the queue, adding setup on a changeover.
 * - Batch stations load parts of one family at one step, up to the load size (the step's
 *   partsPerLoad, else the station's batchSize), splitting a lot if needed. A load goes in when it is
 *   full, when no more parts of that family are coming, or when a part in it has waited a full week
 *   (168 h). Otherwise the station waits for the load to fill and tries the next family. A load only
 *   starts while someone is in the building (the day shift, a second shift or weekend overtime); once
 *   started it runs in clock time.
 */
/**
 * Work is starting on these lots: keep, for each lot's job, the longest any of its lots has waited
 * in this station's queue (issue #96). Clock hours from joining the queue, nights and weekends
 * included: the lot was waiting.
 */
function noteWait(s: SimState, st: Station, lots: Lot[]): void {
  for (const lot of lots) {
    const joined = s.flow.queuedAt[lot.id];
    if (joined === undefined) continue;
    const hours = s.tick - Math.max(joined, s.flow.waitFrom ?? 0);
    if (hours <= 0) continue;
    const byStation = (s.flow.waited[lot.job] ??= {});
    if (hours > (byStation[st.id] ?? 0)) byStation[st.id] = hours;
  }
}

/** The station where a job's lots have waited longest so far, and that wait in clock hours. Null if none waited. */
export function longestWait(s: SimState, jobId: string): { station: StationId; hours: number } | null {
  let best: { station: StationId; hours: number } | null = null;
  for (const [station, hours] of Object.entries(s.flow.waited[jobId] ?? {})) if (!best || hours > best.hours) best = { station, hours };
  return best;
}

function startWork(s: SimState, st: Station): ActiveWork | null {
  const queue = queuedLots(s, st.id);
  if (queue.length === 0) return null;
  const last = s.lastFamily[st.id] ?? null;
  if (!isBatch(st)) {
    const head = queue[0] as Lot;
    const fam = familyOfLot(s, head);
    const parts = partsWorked(s, st, head);
    // A lot nobody looks at (inspection sampling at zero) passes with no setup and no hours.
    const changeover = parts > 0 && isChangeover(s, st, last, fam.id);
    const hours = (changeover ? st.setupHours : 0) + parts * (stepOf(s, head)?.hoursPerPart ?? 0);
    if (parts > 0) s.lastFamily[st.id] = fam.id;
    noteWait(s, st, [head]);
    const work: ActiveWork = { lots: [head.id], family: fam.id, hoursLeft: hours, parts: head.quantity, changeover };
    if (st.kind === 'inspection') work.inspected = parts;
    return work;
  }
  // A person loads the furnace, so a load starts only while someone is in: the day shift (issue #25),
  // a second shift, or weekend overtime (issue #54).
  if (!canLoadAt(s, s.tick)) return null;
  for (const g of batchGroups(s, queue)) {
    const size = loadSize(st, g.step);
    const parts = g.lots.reduce((n, l) => n + l.quantity, 0);
    const waitedWeek = g.lots.some(l => s.tick - (s.flow.queuedAt[l.id] ?? s.tick) >= TICKS_PER_WEEK);
    if (parts < size && moreComing(s, st, g.family) && !waitedWeek) continue;
    const load: LotId[] = [];
    const taken: Lot[] = [];
    let n = 0;
    for (const l of g.lots) {
      if (n >= size) break;
      if (n + l.quantity > size) splitLot(s, l, n + l.quantity - size);
      load.push(l.id);
      taken.push(l);
      n += l.quantity;
    }
    noteWait(s, st, taken);
    const changeover = isChangeover(s, st, last, g.family);
    s.lastFamily[st.id] = g.family;
    return { lots: load, family: g.family, hoursLeft: (changeover ? st.setupHours : 0) + (st.cycleHours ?? 0), parts: n, changeover };
  }
  return null;
}

/**
 * Spend `hours` of a station's time. Finished lots are pushed onto `done` and move on after every
 * station has worked this hour, so a lot passes through at most one station per hour.
 * Returns the hours actually worked; the rest were idle.
 */
export function workStation(s: SimState, st: Station, hours: number, done: DoneLot[]): number {
  let left = hours;
  let worked = 0;
  for (let guard = 0; left > EPS && guard < 1000; guard++) {
    let a = s.flow.active[st.id] ?? null;
    if (!a) {
      a = startWork(s, st);
      if (!a) break;
      s.flow.active[st.id] = a;
      for (const id of a.lots) {
        const lot = s.lots.find(l => l.id === id);
        if (lot) lot.inWork = true;
      }
    }
    const spend = Math.min(left, a.hoursLeft);
    a.hoursLeft -= spend;
    left -= spend;
    worked += spend;
    if (a.hoursLeft <= EPS) {
      for (const id of a.lots) {
        const lot = s.lots.find(l => l.id === id);
        if (lot) {
          lot.inWork = false;
          const d: DoneLot = { lot, station: st.id, changeover: a.changeover === true };
          if (a.inspected !== undefined) d.inspected = a.inspected;
          done.push(d);
        }
      }
      s.flow.active[st.id] = null;
      // Finished lots leave the queue view now so the station does not pick them again this hour.
      for (const d of done) if (d.lot.station === st.id) d.lot.station = null;
    }
  }
  return worked;
}

export function round(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}
