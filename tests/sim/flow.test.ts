// Queues, the bottleneck, setup, batching and outside processes. Owned by the Sim agent.
import { describe, expect, it } from 'vitest';
import { applyMove, buildView, createGame, forwardHours, queueHours, runToReview, step, type SimState, type StartingShop } from '../../src/sim/index';
import { furnaceShop, miniShop, station, stepAt, wonJob } from './fixture';

/** In each week review: release the next 50-part job, apply any extra moves, resume, run the week. */
function runWeeks(s: SimState, weeks: number, firstJob: number, extra: (s: SimState, week: number) => SimState = x => x): SimState {
  for (let w = 0; w < weeks; w++) {
    s = applyMove(s, { type: 'release', job: `J${firstJob + w}`, lotSize: 10 });
    s = extra(s, w);
    s = applyMove(s, { type: 'end-turn' });
    s = runToReview(s);
  }
  return s;
}

const qh = (s: SimState, id: string): number => queueHours(s, s.stations.find(x => x.id === id)!);

describe('queues and the bottleneck (design 4, truth 8)', () => {
  it('a queue builds week after week where load exceeds capacity', () => {
    let s = createGame(miniShop(), 1);
    const benchQueue: number[] = [];
    for (let w = 0; w < 5; w++) {
      s = runWeeks(s, 1, w + 1);
      benchQueue.push(qh(s, 'bench'));
    }
    for (let i = 1; i < benchQueue.length; i++) expect(benchQueue[i]!).toBeGreaterThan(benchQueue[i - 1]!);
    // The printer keeps up: 56 parts a week of capacity against 50 released.
    expect(qh(s, 'printer')).toBeLessThan(qh(s, 'bench'));
    expect(buildView(s).bottleneck).toBe('bench');
  });

  it('a bought machine with nobody to run it moves nothing; adding a person moves the bottleneck to the next constraint', () => {
    let s = createGame(miniShop(), 1);
    s = runWeeks(s, 4, 1);
    expect(buildView(s).bottleneck).toBe('bench');

    const bench = s.stations.find(x => x.id === 'bench')!;
    s = applyMove(s, { type: 'buy-station', station: { ...bench, purchasePrice: 5000 } });
    expect(s.stations.map(x => x.id)).toContain('bench-2');
    s = runWeeks(s, 2, 5);
    expect(buildView(s).bottleneck).toBe('bench');
    expect(s.lots.some(l => l.station === 'bench-2')).toBe(false);

    s = applyMove(s, { type: 'hire-operator', station: 'bench-2' });
    s = runWeeks(s, 8, 7);
    const v = buildView(s);
    expect(v.bottleneck).toBe('inspect');
    expect(v.loads.find(l => l.station === 'inspect')!.utilization).toBeGreaterThan(0.99);
  });

  it('a station with work and no crew has zero capacity and is the bottleneck', () => {
    const start = miniShop();
    start.crew = { bench: 0, mill: 1, inspect: 1 };
    let s = createGame(start, 1);
    s = runWeeks(s, 1, 1);
    expect(s.flow.lastWorked.bench).toBe(0);
    expect(buildView(s).bottleneck).toBe('bench');
  });
});

describe('setup on changeover', () => {
  const shop = (setupOn?: 'family' | 'material'): StartingShop => ({
    cash: 0,
    stations: [station({ id: 'mill', process: 'mill', setupHours: 2, setupOn })],
    crew: { mill: 1 },
    overheadPerTurn: 0,
    customers: [],
    offers: [],
    families: [
      { id: 'A', name: 'A', material: '316L', materialCostPerPart: 0, route: [stepAt('mill', 1)] },
      { id: 'B', name: 'B', material: '316L', materialCostPerPart: 0, route: [stepAt('mill', 1)] },
    ],
    jobs: [wonJob('a1', 'A', 3), wonJob('b1', 'B', 3), wonJob('a2', 'A', 3)],
  });
  const release = (s: SimState): SimState =>
    ['a1', 'b1', 'a2'].reduce((x, job) => applyMove(x, { type: 'release', job, lotSize: 3 }), s);

  it('pays setup at every family change in queue order', () => {
    const s = release(createGame(shop(), 1));
    expect(qh(s, 'mill')).toBe(3 * 2 + 9); // A, B, A: three setups
    const [l1, l2, l3] = s.lots.map(l => l.id);
    const grouped = applyMove(s, { type: 'reorder-queue', station: 'mill', lots: [l1!, l3!, l2!] });
    expect(qh(grouped, 'mill')).toBe(2 * 2 + 9); // A, A, B: two setups
  });

  it('grouping families finishes the same work sooner', () => {
    const finishTick = (s: SimState): number => {
      s = applyMove(s, { type: 'end-turn' });
      while (s.lots.some(l => l.station !== null)) s = step(s, 1);
      return s.tick;
    };
    const s = release(createGame(shop(), 1));
    const [l1, l2, l3] = s.lots.map(l => l.id);
    const grouped = applyMove(s, { type: 'reorder-queue', station: 'mill', lots: [l1!, l3!, l2!] });
    expect(finishTick(grouped)).toBeLessThan(finishTick(s));
  });

  it("with setupOn 'material' only a material change costs setup", () => {
    const s = release(createGame(shop('material'), 1));
    expect(qh(s, 'mill')).toBe(2 + 9); // one setup from cold, A and B share 316L
  });
});

describe('furnace batching', () => {
  /** Run until every lot has left the furnace, recording the parts in each load as it starts. */
  function loads(start: StartingShop, release: (s: SimState) => SimState = s => s): number[] {
    let s = createGame(start, 1);
    for (const j of s.jobs) s = applyMove(s, { type: 'release', job: j.id, lotSize: 4 });
    s = release(s);
    s = applyMove(s, { type: 'end-turn' });
    const seen: number[] = [];
    let prev: string | null = null;
    for (let t = 0; t < 2000; t++) {
      if (s.phase === 'week-review') s = applyMove(s, { type: 'end-turn' });
      s = step(s, 1);
      const a = s.flow.active.furnace;
      const key = a ? a.lots.join(',') : null;
      if (a && key !== prev) seen.push(a.parts);
      prev = key;
      if (s.lots.every(l => l.step >= 2)) break;
    }
    return seen;
  }

  it('waits to fill a load of partsPerLoad parts while more are coming', () => {
    expect(loads(furnaceShop({ partsPerLoad: 12, quantities: [24] }))).toEqual([12, 12]);
  });

  it('runs the last partial load when nothing more is coming', () => {
    expect(loads(furnaceShop({ partsPerLoad: 12, quantities: [18] }))).toEqual([12, 6]);
  });

  it("falls back to the station's batchSize without partsPerLoad", () => {
    expect(loads(furnaceShop({ quantities: [12] }))).toEqual([6, 6]);
  });

  it('a cycle takes the same hours however full the load is', () => {
    let s = createGame(furnaceShop({ partsPerLoad: 12, quantities: [2] }), 1);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 2 });
    s = applyMove(s, { type: 'end-turn' });
    while (!s.flow.active.furnace) s = step(s, 1);
    const started = s.tick - 1;
    while (s.flow.active.furnace) s = step(s, 1);
    expect(s.tick - started).toBe(10);
  });

  it('a partial load waiting a full week goes in even if more parts are still coming', () => {
    let s = createGame(furnaceShop({ partsPerLoad: 12, quantities: [8] }), 1);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 4 });
    s = applyMove(s, { type: 'end-turn' });
    while (!s.lots.some(l => l.station === 'furnace')) s = step(s, 1);
    // The bench's only person leaves: the second lot is stuck upstream, still "coming".
    s = { ...s, crew: { ...s.crew, bench: 0 } };
    const arrived = s.tick;
    while (!s.flow.active.furnace) {
      if (s.phase === 'week-review') s = applyMove(s, { type: 'end-turn' });
      s = step(s, 1);
    }
    expect(s.tick - 1 - arrived).toBeGreaterThanOrEqual(167);
    expect(s.flow.active.furnace!.parts).toBe(4);
  });
});

describe('outside processes', () => {
  const shop = (): StartingShop => ({
    cash: 1000,
    stations: [
      station({ id: 'bench', process: 'bench', kind: 'bench' }),
      station({ id: 'ht', name: 'Heat treater', process: 'heat', kind: 'outside', hoursPerTurn: 0, needsOperator: false, outside: { pricePerPart: 20, leadTurns: 1 } }),
      station({ id: 'inspect', process: 'inspect', kind: 'inspection' }),
    ],
    crew: { bench: 1, inspect: 1 },
    overheadPerTurn: 0,
    customers: [],
    offers: [],
    families: [{ id: 'P', name: 'P', materialCostPerPart: 0, route: [stepAt('bench', 0.1), stepAt('heat', 0), stepAt('inspect', 0.1)] }],
    jobs: [wonJob('J1', 'P', 5)],
  });

  it('a lot sent out is paid for and comes back after leadTurns x 168 hours, review pauses included', () => {
    let s = createGame(shop(), 1);
    s = applyMove(s, { type: 'release', job: 'J1', lotSize: 5 });
    s = applyMove(s, { type: 'end-turn' });
    while (s.flow.outsideDue.L1 === undefined) s = step(s, 1);
    const sent = s.tick;
    expect(s.lots[0]!.station).toBeNull();
    expect(s.cash).toBe(1000 - 100);
    expect(s.flow.outsideDue.L1).toBe(sent + 168);
    while (s.tick < sent + 167) {
      if (s.phase === 'week-review') s = applyMove(s, { type: 'end-turn' });
      s = step(s, 1);
    }
    expect(s.lots[0]!.station).toBeNull();
    while (s.flow.outsideDue.L1 !== undefined) {
      if (s.phase === 'week-review') s = applyMove(s, { type: 'end-turn' });
      s = step(s, 1);
    }
    // Back at the start of tick sent+168 and into inspection, which may finish it in that same hour.
    // A finished job ships at once and its lot leaves the floor (issue #6).
    expect(s.tick).toBe(sent + 169);
    const lot = s.lots[0];
    if (lot) expect(lot.step).toBeGreaterThanOrEqual(2);
    else expect(s.jobs[0]!.status).toBe('shipped');
    expect(s.flow.events.some(e => e.includes('came back'))).toBe(true);
  });
});

/**
 * A re-entrant route, like Option A's bench: bench (0.5 h a part), mill (0.1 h), bench again (2 h),
 * inspection (0.1 h). The second bench visit is work that will come back to the bench.
 */
function reentrantShop(quantity = 10): StartingShop {
  return {
    cash: 0,
    stations: [
      station({ id: 'bench', process: 'bench', kind: 'bench' }),
      station({ id: 'mill', process: 'mill' }),
      station({ id: 'inspect', process: 'inspect', kind: 'inspection', hoursPerTurn: 15 }),
    ],
    crew: { bench: 1, mill: 1, inspect: 1 },
    overheadPerTurn: 0,
    customers: [],
    offers: [],
    families: [
      { id: 'part', name: 'Part', materialCostPerPart: 0, route: [stepAt('bench', 0.5), stepAt('mill', 0.1), stepAt('bench', 2), stepAt('inspect', 0.1)] },
    ],
    jobs: [wonJob('R1', 'part', quantity)],
  };
}

const fh = (s: SimState, id: string): number => forwardHours(s, s.stations.find(x => x.id === id)!);

describe('forward load and the bottleneck (issue #30)', () => {
  it('counts the later visits a lot will make to the station it is waiting at', () => {
    let s = createGame(reentrantShop(), 1);
    s = applyMove(s, { type: 'release', job: 'R1', lotSize: 10 });
    // Waiting now: 10 x 0.5 h. Coming back after the mill: 10 x 2 h.
    expect(qh(s, 'bench')).toBeCloseTo(5, 9);
    expect(fh(s, 'bench')).toBeCloseTo(25, 9);
    // The lot has not reached inspection or the mill yet, so they carry only what waits at them now.
    expect(fh(s, 'inspect')).toBe(0);
    expect(fh(s, 'mill')).toBe(0);
  });

  it('keeps counting the return while the lot is at another station, and the bench stays the bottleneck', () => {
    let s = createGame(reentrantShop(), 1);
    s = applyMove(s, { type: 'release', job: 'R1', lotSize: 10 });
    s = applyMove(s, { type: 'end-turn' });
    // Monday 08:00 to 13:00 at the bench (5 h); at 13:00 the lot joins the mill queue.
    s = step(s, 13);
    const lot = s.lots[0]!;
    expect(lot.station).toBe('mill');
    expect(qh(s, 'bench')).toBe(0);
    expect(fh(s, 'bench')).toBeCloseTo(20, 9);
    // Mill: 1 h on 40 h. Bench: nothing waiting but 20 h coming back on 40 h. The bench is the bottleneck.
    expect(buildView(s).bottleneck).toBe('bench');
  });

  it('shares the work coming back among stations of the same process by weekly capacity', () => {
    let s = createGame(reentrantShop(), 1);
    const bench = s.stations.find(x => x.id === 'bench')!;
    s = applyMove(s, { type: 'buy-station', station: bench });
    s = applyMove(s, { type: 'release', job: 'R1', lotSize: 10 });
    // bench-2 has no crew: it gets none of the 20 h coming back.
    expect(fh(s, 'bench-2')).toBe(0);
    expect(fh(s, 'bench')).toBeCloseTo(25, 9);
    s = applyMove(s, { type: 'hire-operator', station: 'bench-2' });
    // Equal capacity: 10 h each of the 20 h coming back, plus what waits at each now.
    expect(fh(s, 'bench')).toBeCloseTo(15, 9);
    expect(fh(s, 'bench-2')).toBeCloseTo(10, 9);
  });

  it('keeps queueHours as the work waiting now (what the view shows)', () => {
    let s = createGame(reentrantShop(), 1);
    s = applyMove(s, { type: 'release', job: 'R1', lotSize: 10 });
    expect(buildView(s).loads.find(l => l.station === 'bench')!.queueHours).toBe(5);
  });
});

describe('contract fields filled by the sim (#32)', () => {
  it('marks only the lot a station is working on as inWork, including a running furnace load', () => {
    let s = createGame(furnaceShop({ partsPerLoad: 6, quantities: [6, 6] }), 1);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 6 });
    s = applyMove(s, { type: 'release', job: 'F2', lotSize: 6 });
    expect(s.lots.every(l => l.inWork === false)).toBe(true);
    s = applyMove(s, { type: 'end-turn' });
    s = step(s, 9); // Monday 08:00 to 09:00: the bench has started the first lot
    expect(s.lots.filter(l => l.inWork).map(l => l.id)).toEqual(['L1']);
    // The first lot (6 h) leaves the bench at 14:00 and the furnace loads it in the same shift.
    s = step(s, 7);
    const inWork = s.lots.filter(l => l.inWork);
    expect(inWork.map(l => `${l.id}@${l.station}`).sort()).toEqual(['L1@furnace', 'L2@bench']);
    // Waiting lots are never in work.
    for (const l of s.lots) if (!l.inWork) expect(s.flow.active[l.station ?? '']?.lots ?? []).not.toContain(l.id);
  });

  it('fills Job.needDay from the starting data, defaulting to promiseDay when it is missing', () => {
    const start = miniShop(2);
    start.jobs[0] = { ...start.jobs[0]!, needDay: 40, promiseDay: 45 };
    const s = createGame(start, 1);
    expect(s.jobs[0]!.needDay).toBe(40);
    expect(s.jobs[1]!.needDay).toBe(s.jobs[1]!.promiseDay);
    expect(buildView(s).jobs[1]!.needDay).toBe(999);
  });
});
