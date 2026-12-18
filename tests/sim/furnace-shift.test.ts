// Issue #25 (Eric, Dec 17): a furnace is loaded on the day shift and then runs its cycle in clock time,
// nights and weekends included. Owned by the Sim agent. Numbers are test values chosen to make the rule visible.
import { describe, expect, it } from 'vitest';
import { applyMove, buildView, createGame, hoursAvailable, inLoadWindow, MoveError, runToReview, step, type SimState, type StartingShop } from '../../src/sim/index';
import { station, stepAt, wonJob } from './fixture';

/** A furnace first in the route, so a released lot is at the furnace at once. One load is 12 parts. */
function shop(opts: { needsOperator?: boolean; jobs?: number } = {}): StartingShop {
  return {
    cash: 0,
    stations: [
      station({ id: 'furnace', process: 'stress', kind: 'furnace', hoursPerTurn: 50, needsOperator: opts.needsOperator ?? false, batchSize: 12, cycleHours: 10 }),
      station({ id: 'inspect', process: 'inspect', kind: 'inspection' }),
    ],
    crew: { inspect: 1 },
    overheadPerTurn: 0,
    families: [{ id: 'nozzle', name: 'Nozzle', materialCostPerPart: 0, route: [stepAt('stress', 0), stepAt('inspect', 0.1)] }],
    customers: [],
    offers: [],
    jobs: Array.from({ length: opts.jobs ?? 1 }, (_, i) => wonJob(`F${i + 1}`, 'nozzle', 12)),
  };
}

/** Run to `tick`, resuming from week review on the way. */
function runTo(s: SimState, tick: number): SimState {
  while (s.tick < tick) {
    if (s.phase === 'week-review') s = applyMove(s, { type: 'end-turn' });
    s = step(s, tick - s.tick);
  }
  return s;
}

/** Hour the furnace starts its next load and hour the cycle is done, stepping one hour at a time. */
function nextCycle(s: SimState): { s: SimState; start: number; end: number } {
  while (!s.flow.active.furnace) {
    if (s.phase === 'week-review') s = applyMove(s, { type: 'end-turn' });
    s = step(s, 1);
  }
  const start = s.tick - 1;
  while (s.flow.active.furnace) {
    if (s.phase === 'week-review') s = applyMove(s, { type: 'end-turn' });
    s = step(s, 1);
  }
  return { s, start, end: s.tick };
}

const DAY = 24;

describe('furnace loads on shift and runs in real hours (issue #25)', () => {
  it('the load window is weekdays 08:00 to 16:00', () => {
    expect(inLoadWindow(7)).toBe(false); // Monday 07:00
    expect(inLoadWindow(8)).toBe(true);
    expect(inLoadWindow(15)).toBe(true);
    expect(inLoadWindow(16)).toBe(false);
    expect(inLoadWindow(4 * DAY + 15)).toBe(true); // Friday 15:00
    expect(inLoadWindow(5 * DAY + 10)).toBe(false); // Saturday 10:00
    expect(inLoadWindow(168 + 8)).toBe(true); // next Monday 08:00
  });

  it('a full load ready at Monday 00:00 waits for the shift and goes in at 08:00', () => {
    let s = createGame(shop(), 1);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 12 });
    s = applyMove(s, { type: 'end-turn' });
    const c = nextCycle(s);
    expect(c.start).toBe(8);
    expect(c.end - c.start).toBe(10); // 08:00 to 18:00, after the shift has gone home
  });

  it('a load started Friday 15:00 runs straight through to Saturday 01:00', () => {
    let s = createGame(shop(), 1);
    s = applyMove(s, { type: 'end-turn' });
    s = runTo(s, 4 * DAY + 15);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 12 });
    const c = nextCycle(s);
    expect(c.start).toBe(4 * DAY + 15);
    expect(c.end).toBe(5 * DAY + 1);
  });

  it('a load ready Friday 16:00 waits for Monday 08:00', () => {
    let s = createGame(shop(), 1);
    s = applyMove(s, { type: 'end-turn' });
    s = runTo(s, 4 * DAY + 16);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 12 });
    const c = nextCycle(s);
    expect(c.start).toBe(168 + 8);
  });

  it('a 10 h cycle started at 08:00 ends after the shift, so the next load waits for tomorrow', () => {
    let s = createGame(shop({ jobs: 2 }), 1);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 12 });
    s = applyMove(s, { type: 'release', job: 'F2', lotSize: 12 });
    s = applyMove(s, { type: 'end-turn' });
    const a = nextCycle(s);
    const b = nextCycle(a.s);
    expect(a.start).toBe(8);
    expect(b.start).toBe(DAY + 8); // Tuesday 08:00, not Monday 18:00
  });

  it('every hour of the week is available to a batch station', () => {
    const st = shop().stations[0]!;
    expect(hoursAvailable(st, 2)).toBe(1); // Monday 02:00
    expect(hoursAvailable(st, 6 * DAY + 3)).toBe(1); // Sunday 03:00
  });

  it('utilization is cycle hours run over 168 hours', () => {
    let s = createGame(shop({ jobs: 2 }), 1);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 12 });
    s = applyMove(s, { type: 'release', job: 'F2', lotSize: 12 });
    s = applyMove(s, { type: 'end-turn' });
    s = runToReview(s);
    const u = buildView(s).loads.find(l => l.station === 'furnace')!.utilization;
    expect(u).toBeCloseTo(20 / 168, 6);
  });

  it('no crew is needed to start a load, and hiring for a batch station is rejected', () => {
    let s = createGame(shop({ needsOperator: true }), 1);
    s = applyMove(s, { type: 'release', job: 'F1', lotSize: 12 });
    expect(() => applyMove(s, { type: 'hire-operator', station: 'furnace' })).toThrow(MoveError);
    s = applyMove(s, { type: 'end-turn' });
    expect(nextCycle(s).start).toBe(8);
  });
});
