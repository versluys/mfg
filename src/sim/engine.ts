// The clock and the moves: create a game, apply moves, run the clock hour by hour. Owned by the Sim agent.
import {
  MOVES_ANY_TIME,
  MOVES_IN_REVIEW,
  TICKS_PER_WEEK,
  type ClockPhase,
  type Lot,
  type ShopMove,
  type StartingShop,
  type Station,
  type Tick,
} from '../shared/game';
import { accrueOvertime, addHire, addPerson, collectReceipts, letGo, money, payOvertime, payWages, quote, refreshOffers, reportEscapes, setOvertime, shipFinishedJobs, shipShort, stepOwnerOff } from './cash';
import { bid, boardDay, boardWeek, markSeen, newBoard, postRequests, setSelling } from './board';
import { shiftCrew } from './calendar';
import { computeLoads, crewBorrowers, crewFactor, findBottleneck, forwardHours, queuedLots, routeLot, stationHoursAt, workShared, workStation, round } from './flow';
import { rulesFor } from './scenario';
import { MoveError, type DoneLot, type ScenarioRules, type SimState } from './types';
import { completeStep, remake, yieldOf } from './yield';

const clone = <T>(x: T): T => structuredClone(x);

/** Week number, starting at 1, for a tick. */
export const weekOf = (tick: Tick): number => Math.floor(tick / TICKS_PER_WEEK) + 1;
export const dayOf = (tick: Tick): number => Math.floor(tick / 24);

function validate(start: StartingShop): void {
  const ids = new Set<string>();
  for (const st of start.stations) {
    if (ids.has(st.id)) throw new Error(`Duplicate station id ${st.id}`);
    ids.add(st.id);
    if (st.kind === 'outside' && !st.outside) throw new Error(`Outside station ${st.id} has no price and lead time`);
    if (st.cycleHours !== undefined && st.cycleHours <= 0) throw new Error(`Batch station ${st.id} needs cycleHours above zero`);
  }
  const processes = new Set(start.stations.map(s => s.process));
  for (const f of start.families) {
    for (const step of f.route) {
      if (!processes.has(step.process)) throw new Error(`Family ${f.id} needs process ${step.process}, which no station runs`);
    }
  }
}

/**
 * A new game at tick 0 (Monday 00:00 of week 1), paused in week review so the player can release
 * work, quote and buy before the clock starts. `rules` is the scenario's data beside the start (wages,
 * hire options, customer profiles, payment terms); left out, the sim looks it up for the StartingShop
 * (sim-spec 11). Customers whose first offer is due at the start post it here.
 */
export function createGame(start: StartingShop, seed: number, rules: ScenarioRules = rulesFor(start)): SimState {
  validate(start);
  const stations = clone(start.stations);
  const crew: Record<string, number> = Object.fromEntries(stations.filter(s => s.needsOperator && s.crewFrom === undefined).map(s => [s.id, start.crew[s.id] ?? 0]));
  const s: SimState = {
    tick: 0,
    phase: 'week-review',
    turn: 1,
    day: 0,
    seed,
    cash: start.cash,
    stations,
    crew,
    overheadPerTurn: start.overheadPerTurn,
    families: clone(start.families),
    offers: clone(start.offers),
    // needDay defaults to promiseDay when the starting data leaves it out (sim-spec 11a).
    jobs: clone(start.jobs).map(j => ({ ...j, needDay: j.needDay ?? j.promiseDay })),
    lots: [],
    inspectionSampling: Object.fromEntries(stations.filter(s => s.kind === 'inspection').map(s => [s.id, 1])),
    // Buyers the shop does not know yet are in the state from the start; the view leaves them out
    // until the shop's reach covers them (issue #90).
    customers: [...clone(start.customers), ...clone(rules.board?.buyers ?? [])],
    overtime: {},
    ledger: [],
    receivables: [],
    hiddenDefects: {},
    hiddenEscapes: {},
    lastFamily: Object.fromEntries(stations.map(s => [s.id, null])),
    rngState: seed >>> 0,
    moveLog: [],
    flow: {
      active: Object.fromEntries(stations.map(s => [s.id, null])),
      outsideDue: {},
      queuedAt: {},
      waited: {},
      weekWorked: {},
      weekAvailable: {},
      lastWorked: {},
      lastAvailable: {},
      events: [],
      nextLot: 0,
      hidden: {},
      reworkReturn: {},
      escapeDue: {},
    },
    office: {
      rules: clone(rules),
      payroll: {},
      nextPerson: 0,
      joined: {},
      poolUsed: {},
      overtimeDue: {},
      deliveries: {},
      deliveryJobs: {},
      skipOffers: {},
      yieldBy: {},
      startScore: Object.fromEntries([...start.customers, ...(rules.board?.buyers ?? [])].map(c => [c.id, c.deliveryScore])),
      marks: [],
      nextOffer: 0,
    },
  };
  // The starting crew, station by station in the shop's order, by name where the scenario names them
  // (issue #65). They are paid from the first week's end; nobody is paid in advance. Anyone beyond a
  // station's room by day is on the second shift, at its premium.
  for (const st of stations) {
    const named = rules.crew?.[st.id] ?? [];
    for (let i = 0; i < (crew[st.id] ?? 0); i++) addPerson(s, st, rules.wages[st.id] ?? 0, named[i], 0);
  }
  const board = newBoard(s);
  if (board) {
    s.office.board = board;
    postRequests(s, board);
    markSeen(s, board);
  }
  refreshOffers(s);
  return s;
}

/** The phase a move is accepted in. */
export function movePhase(move: ShopMove): 'any' | ClockPhase {
  if ((MOVES_ANY_TIME as readonly string[]).includes(move.type)) return 'any';
  if ((MOVES_IN_REVIEW as readonly string[]).includes(move.type)) return 'week-review';
  throw new MoveError(`Unknown move ${(move as { type: string }).type}`);
}

/**
 * Apply one move at the current tick and log it. Returns a new state; the input is not changed.
 * Throws MoveError, with the reason in plain words, if the move is not legal now.
 */
export function applyMove(state: SimState, move: ShopMove): SimState {
  const need = movePhase(move);
  if (need === 'week-review' && state.phase !== 'week-review') {
    throw new MoveError(`"${move.type}" is only allowed in the week review; the clock is running.`);
  }
  const s = clone(state);
  switch (move.type) {
    case 'release':
      release(s, move.job, move.lotSize, move.platesPerLot);
      break;
    case 'set-sampling': {
      const st = s.stations.find(x => x.id === move.station);
      if (!st || st.kind !== 'inspection') throw new MoveError(`${move.station} is not an inspection station.`);
      if (!(move.share >= 0 && move.share <= 1)) throw new MoveError('Sampling share must be between 0 and 1.');
      s.inspectionSampling[st.id] = move.share;
      break;
    }
    case 'reorder-queue':
      reorder(s, move.station, move.lots);
      break;
    case 'buy-station':
      buyStation(s, move.station);
      break;
    case 'hire-operator': {
      const st = s.stations.find(x => x.id === move.station);
      if (!st) throw new MoveError(`No station ${move.station}.`);
      if (st.cycleHours !== undefined) throw new MoveError(`${st.name} runs its cycles in clock time once loaded; another person adds no hours there.`);
      if (!st.needsOperator) throw new MoveError(`${st.name} runs unattended; another person adds no hours there.`);
      if (st.crewFrom !== undefined) {
        // No people of its own (issue #77): the people are hired where they belong.
        const host = s.stations.find(x => x.id === st.crewFrom);
        throw new MoveError(`${host?.name ?? st.crewFrom}'s people run ${st.name}. Hire at ${host?.name ?? st.crewFrom}.`);
      }
      // At the station the owner works part time, the hire takes the owner's place on days (issue #100).
      const ownerHoursWere = st.hoursPerTurn;
      const replaced = stepOwnerOff(s, st);
      // Refused, with nothing changed, when both shifts are full (issue #54).
      const { person, wage } = addHire(s, st);
      s.crew[st.id] = (s.crew[st.id] ?? 0) + 1;
      const split = shiftCrew(st, s.crew[st.id]!);
      const onSecond = st.peoplePerShift !== undefined && s.crew[st.id]! > st.peoplePerShift;
      s.flow.events.push(
        `Hired ${person.name} for ${st.name}${onSecond ? ', second shift (weekdays from 16:00)' : ''}: crew of ${s.crew[st.id]}, ${(split.day + split.second) * st.hoursPerTurn} h a week.` +
          (wage > 0 ? ` ${money(wage)} a week${onSecond && s.office.rules.secondShiftPremium > 0 ? `, the day wage plus ${Math.round(s.office.rules.secondShiftPremium * 100)}%` : ''}; this week's wage is paid now.` : '') +
          (replaced ? ` ${person.name} takes the day shift and the owner steps off ${st.name}: the owner's ${ownerHoursWere} h a week no longer come out of it.` : ''),
      );
      break;
    }
    case 'set-overtime': {
      const st = s.stations.find(x => x.id === move.station);
      if (!st) throw new MoveError(`No station ${move.station}.`);
      setOvertime(s, st, move.days);
      break;
    }
    case 'let-go':
      letGo(s, move.person);
      break;
    case 'remake':
      remake(s, move.job);
      break;
    case 'ship-short':
      shipShort(s, move.job);
      break;
    case 'bid':
      bid(s, move.request, move.pricePerPart, move.promiseDay);
      break;
    case 'set-selling':
      setSelling(s, move.hours);
      break;
    case 'quote':
      quote(s, move.offer, move.pricePerPart, move.promiseDay);
      break;
    case 'end-turn':
      s.phase = 'running';
      s.flow.events = [];
      break;
  }
  s.moveLog.push({ tick: s.tick, move: clone(move) });
  return s;
}

/**
 * Release a won job to the floor (Eric, Dec 17: work is released in whole build plates). When
 * platesPerLot is given and the family has partsPerPlate, each lot is platesPerLot x partsPerPlate
 * parts and lotSize is ignored; the last lot holds what is left if the job is not whole plates.
 * Otherwise lots are lotSize parts.
 */
function release(s: SimState, jobId: string, lotSize: number, platesPerLot?: number): void {
  const job = s.jobs.find(j => j.id === jobId);
  if (!job) throw new MoveError(`No job ${jobId}.`);
  if (job.status !== 'won') throw new MoveError(`Job ${jobId} is ${job.status}; only a won job can be released.`);
  if (platesPerLot !== undefined && (!Number.isInteger(platesPerLot) || platesPerLot < 1)) {
    throw new MoveError('Plates per lot must be a whole number of at least 1.');
  }
  const fam = s.families.find(f => f.id === job.family);
  if (!fam) throw new MoveError(`Job ${jobId} has unknown family ${job.family}.`);
  const perPlate = fam.partsPerPlate;
  const byPlate = platesPerLot !== undefined && perPlate !== undefined && Number.isInteger(perPlate) && perPlate >= 1;
  const size = byPlate ? platesPerLot * perPlate : lotSize;
  if (!byPlate && (!Number.isInteger(lotSize) || lotSize < 1)) throw new MoveError('Lot size must be a whole number of at least 1.');
  // Material is paid when the job starts (design 4). Cash may go below zero; what the game does then
  // is not decided yet (sim-spec 8, a question for Eric).
  const material = fam.materialCostPerPart * job.quantity;
  s.cash -= material;
  s.ledger.push({ turn: s.turn, kind: 'material', amount: -material, job: job.id });
  job.status = 'released';
  yieldOf(s, fam.id).started += job.quantity;
  for (let left = job.quantity; left > 0; left -= size) {
    s.flow.nextLot += 1;
    const lot: Lot = { id: `L${s.flow.nextLot}`, job: job.id, step: 0, quantity: Math.min(size, left), station: null, knownDefects: 0, inWork: false };
    s.lots.push(lot);
    routeLot(s, lot);
  }
  if (byPlate) {
    const plates = job.quantity / perPlate;
    const plateText = Number.isInteger(plates) ? `${plates} plate${plates === 1 ? '' : 's'}` : `${plates.toFixed(1)} plates (the last one part full)`;
    const lotText = `${platesPerLot} plate${platesPerLot === 1 ? '' : 's'} (${size} parts)`;
    s.flow.events.push(`Released ${job.id}: ${job.quantity} ${fam.name} parts, ${plateText} of ${perPlate}, in lots of ${lotText}, material $${material}.`);
  } else {
    s.flow.events.push(`Released ${job.id}: ${job.quantity} ${fam.name} parts in lots of ${lotSize}, material $${material}.`);
  }
}

function reorder(s: SimState, stationId: string, order: string[]): void {
  const queue = queuedLots(s, stationId);
  const ids = queue.map(l => l.id);
  if (order.length !== ids.length || !ids.every(id => order.includes(id))) {
    throw new MoveError(`The new order must list exactly the lots waiting at ${stationId}: ${ids.join(', ') || 'none'}.`);
  }
  const slots = queue.map(l => s.lots.indexOf(l));
  const byId = new Map(queue.map(l => [l.id, l]));
  order.forEach((id, i) => {
    s.lots[slots[i] as number] = byId.get(id) as Lot;
  });
}

function buyStation(s: SimState, proto: Station): void {
  if (!proto.process) throw new MoveError('A station needs a process.');
  const station = clone(proto);
  let id = station.id;
  let n = 1;
  while (s.stations.some(x => x.id === id)) id = `${station.id}-${++n}`;
  if (n > 1) station.name = `${station.name} ${n}`;
  station.id = id;
  const price = station.purchasePrice ?? 0;
  s.stations.push(station);
  s.lastFamily[id] = null;
  if (station.needsOperator && station.crewFrom === undefined) s.crew[id] = 0;
  s.flow.active[id] = null;
  s.cash -= price;
  s.ledger.push({ turn: s.turn, kind: 'purchase', amount: -price, note: `Bought ${station.name}` });
  s.flow.events.push(
    `Bought ${station.name} (${id}) for $${price}.` + (crewFactor(s, station) > 0 ? '' : ' Nobody is assigned to run it.'),
  );
}

/**
 * One game hour: outside lots come back, every station works its share of the hour, then lots move on
 * and finished jobs ship. At midnight customers whose invoices are due pay.
 */
function tickOnce(s: SimState): void {
  const back: DoneLot[] = [];
  for (const lot of s.lots) {
    const due = s.flow.outsideDue[lot.id];
    if (due !== undefined && s.tick >= due) {
      delete s.flow.outsideDue[lot.id];
      s.flow.events.push(`${lot.id} came back from outside.`);
      back.push({ lot, station: null, changeover: false });
    }
  }
  for (const d of back) completeStep(s, d);
  const done: DoneLot[] = [];
  for (const st of s.stations) {
    // A station worked by another station's people takes its hours with that station, below.
    if (st.crewFrom !== undefined) continue;
    const avail = stationHoursAt(s, st, s.tick);
    accrueOvertime(s, st, s.tick);
    s.flow.weekAvailable[st.id] = (s.flow.weekAvailable[st.id] ?? 0) + avail;
    const borrowers = crewBorrowers(s, st);
    for (const b of borrowers) s.flow.weekAvailable[b.id] = (s.flow.weekAvailable[b.id] ?? 0) + stationHoursAt(s, b, s.tick);
    if (avail <= 0) continue;
    if (borrowers.length === 0) {
      const worked = workStation(s, st, avail, done);
      s.flow.weekWorked[st.id] = (s.flow.weekWorked[st.id] ?? 0) + worked;
      continue;
    }
    // One pool of hours for the station and the stations its people also run (issue #77).
    const worked = workShared(s, st, borrowers, s.tick, done);
    for (const [id, w] of Object.entries(worked)) s.flow.weekWorked[id] = (s.flow.weekWorked[id] ?? 0) + w;
  }
  s.tick += 1;
  // Each finished lot's step makes its defects, an inspection finds some, and the lot moves on (yield.ts).
  for (const d of done) completeStep(s, d);
  s.day = Math.floor(s.tick / 24);
  shipFinishedJobs(s);
  if (s.tick % 24 === 0) {
    // Reported escapes come off an invoice before it is collected.
    reportEscapes(s);
    boardDay(s);
    collectReceipts(s);
  }
  if (s.tick % TICKS_PER_WEEK === 0) endWeek(s);
}

/**
 * The week boundary: pay fixed station costs, overhead and wages, roll the week's hours into
 * utilization, close and post offers, pause for review.
 */
function endWeek(s: SimState): void {
  const week = s.turn;
  const fixed = s.stations.reduce((n, st) => n + st.costPerTurn, 0);
  if (fixed > 0) {
    s.cash -= fixed;
    s.ledger.push({ turn: week, kind: 'station', amount: -fixed, note: 'Station fixed costs' });
  }
  if (s.overheadPerTurn > 0) {
    s.cash -= s.overheadPerTurn;
    s.ledger.push({ turn: week, kind: 'station', amount: -s.overheadPerTurn, note: 'Overhead' });
  }
  const wages = payWages(s, week);
  const overtime = payOvertime(s, week);
  s.flow.lastWorked = Object.fromEntries(s.stations.map(st => [st.id, round(s.flow.weekWorked[st.id] ?? 0)]));
  s.flow.lastAvailable = Object.fromEntries(s.stations.map(st => [st.id, round(s.flow.weekAvailable[st.id] ?? 0)]));
  s.flow.weekWorked = {};
  s.flow.weekAvailable = {};
  const loads = computeLoads(s);
  for (const st of s.stations) {
    if (st.kind === 'outside') continue;
    const l = loads.find(x => x.station === st.id);
    const avail = s.flow.lastAvailable[st.id] ?? 0;
    const waiting = l?.queueHours ?? 0;
    const returning = forwardHours(s, st) - waiting;
    s.flow.events.push(
      `Week ${week}: ${st.name} worked ${(s.flow.lastWorked[st.id] ?? 0).toFixed(1)} of ${avail.toFixed(1)} h, ${waiting.toFixed(1)} h of work waiting` +
        (returning > 0.05 ? `, ${returning.toFixed(1)} h more coming back from lots already through it.` : '.'),
    );
  }
  if (fixed + s.overheadPerTurn > 0) s.flow.events.push(`Week ${week}: fixed costs $${fixed + s.overheadPerTurn} (stations $${fixed}, overhead $${s.overheadPerTurn}).`);
  if (wages > 0) s.flow.events.push(`Week ${week}: wages ${money(wages)}.`);
  if (overtime > 0) s.flow.events.push(`Week ${week}: overtime ${money(overtime)}.`);
  const owed = s.receivables.reduce((n, r) => n + r.amount, 0);
  s.flow.events.push(`Week ${week}: cash ${money(s.cash)} at the week's end` + (owed > 0 ? `, ${money(owed)} owed to the shop by customers.` : '.'));
  const b = findBottleneck(s);
  if (b) s.flow.events.push(`Week ${week}: most work in front of it relative to weekly capacity at ${s.stations.find(x => x.id === b)?.name}.`);
  s.turn = weekOf(s.tick);
  s.phase = 'week-review';
  refreshOffers(s);
  boardWeek(s);
}

/**
 * Run the clock for up to `hours` game hours, one tick per hour. Stops early, paused in week review,
 * at the next week boundary. Does nothing while paused. Stepping 5 then 3 hours gives exactly the
 * same state as stepping 8, so the UI's clock speed never changes the game.
 */
export function step(state: SimState, hours: number): SimState {
  if (state.phase !== 'running' || hours <= 0) return state;
  const s = clone(state);
  for (let i = 0; i < Math.floor(hours) && s.phase === 'running'; i++) tickOnce(s);
  return s;
}

/**
 * Advance a state the caller owns by one game hour, in place. For the projection, which runs its own
 * copy of the shop hour by hour (project.ts). Not part of the public API: games advance with step.
 */
export function tickInPlace(s: SimState): void {
  if (s.phase === 'running') tickOnce(s);
}

/** Run until the next week review. */
export function runToReview(state: SimState): SimState {
  return step(state, TICKS_PER_WEEK);
}

/** Old name for createGame, kept so existing callers do not break. */
export const createShop = createGame;

/**
 * Rebuild a game from its start, seed and move log, then run the clock to `untilTick`. Gives the same
 * state as the original game whatever speed the clock ran at.
 */
export function replay(
  start: StartingShop,
  seed: number,
  moveLog: { tick: Tick; move: ShopMove }[],
  untilTick?: Tick,
  rules: ScenarioRules = rulesFor(start),
): SimState {
  let s = createGame(start, seed, rules);
  const runTo = (t: Tick): void => {
    while (s.tick < t) {
      if (s.phase !== 'running') throw new Error(`Replay log is paused at tick ${s.tick} but the next move is at ${t}.`);
      s = step(s, t - s.tick);
    }
  };
  for (const entry of moveLog) {
    runTo(entry.tick);
    s = applyMove(s, entry.move);
  }
  if (untilTick !== undefined) {
    while (s.tick < untilTick && s.phase === 'running') s = step(s, untilTick - s.tick);
  }
  return s;
}
