// Queues, the bottleneck, setup, batching and outside processes. Owned by the Sim agent.
import { describe, expect, it } from 'vitest';
import { applyMove, buildView, createGame, queueHours, runToReview, step, type SimState, type StartingShop } from '../../src/sim/index';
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
    expect(s.tick).toBe(sent + 169);
    expect(s.lots[0]!.step).toBeGreaterThanOrEqual(2);
    expect(s.flow.events.some(e => e.includes('came back'))).toBe(true);
  });
});
