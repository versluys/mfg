// The weekly calendar, the clock and the phase rules. Owned by the Sim agent.
import { describe, expect, it } from 'vitest';
import { applyMove, createGame, hoursAvailable, MoveError, runToReview, step, TICKS_PER_WEEK, buildView } from '../../src/sim/index';
import { miniShop, station } from './fixture';

const weekSum = (st: Parameters<typeof hoursAvailable>[0]): number =>
  Array.from({ length: TICKS_PER_WEEK }, (_, t) => hoursAvailable(st, t)).reduce((a, b) => a + b, 0);

describe('weekly calendar (design 5.6, assumption 1)', () => {
  const bench = station({ id: 'bench', process: 'bench' });
  const printer = station({ id: 'printer', process: 'print', hoursPerTurn: 140, needsOperator: false });

  it('a 40 h station works 08:00 to 16:00, Monday to Friday', () => {
    expect(hoursAvailable(bench, 0)).toBe(0); // Monday 00:00
    expect(hoursAvailable(bench, 7)).toBe(0);
    expect(hoursAvailable(bench, 8)).toBe(1);
    expect(hoursAvailable(bench, 15)).toBe(1);
    expect(hoursAvailable(bench, 16)).toBe(0);
    expect(hoursAvailable(bench, 5 * 24 + 10)).toBe(0); // Saturday 10:00
    expect(weekSum(bench)).toBeCloseTo(40, 9);
  });

  it('an unattended printer works every hour, nights and weekends included', () => {
    expect(hoursAvailable(printer, 2)).toBeCloseTo(140 / 168, 9); // Monday 02:00
    expect(hoursAvailable(printer, 6 * 24 + 3)).toBeCloseTo(140 / 168, 9); // Sunday 03:00
    expect(weekSum(printer)).toBeCloseTo(140, 9);
  });

  it('a short shift is shorter each day, not fewer days', () => {
    const insp = station({ id: 'i', process: 'inspect', hoursPerTurn: 15 });
    expect(hoursAvailable(insp, 10)).toBe(1);
    expect(hoursAvailable(insp, 11)).toBe(0);
    expect(weekSum(insp)).toBeCloseTo(15, 9);
  });

  it('a printer with plenty of work out-produces a one-shift bench by its calendar alone', () => {
    let s = createGame(miniShop(), 1);
    s = applyMove(s, { type: 'release', job: 'J1', lotSize: 10 });
    s = applyMove(s, { type: 'release', job: 'J2', lotSize: 10 });
    s = applyMove(s, { type: 'end-turn' });
    s = runToReview(s);
    s = applyMove(s, { type: 'end-turn' });
    s = runToReview(s);
    const loads = Object.fromEntries(buildView(s).loads.map(l => [l.station, l]));
    expect(loads.bench!.utilization).toBe(1);
    expect(s.flow.lastWorked.bench).toBeCloseTo(40, 6);
    expect(s.flow.lastWorked.printer).toBeGreaterThan(100);
    expect(buildView(s).bottleneck).toBe('bench');
  });
});

describe('clock and phases', () => {
  it('starts paused in week review at tick 0, week 1', () => {
    const s = createGame(miniShop(), 1);
    expect([s.tick, s.phase, s.turn, s.day]).toEqual([0, 'week-review', 1, 0]);
    expect(step(s, 10)).toBe(s); // paused: the clock does not move
  });

  it('runs hour by hour and pauses itself at the week boundary', () => {
    let s = applyMove(createGame(miniShop(), 1), { type: 'end-turn' });
    s = step(s, 100);
    expect([s.tick, s.phase, s.day]).toEqual([100, 'running', 4]);
    s = step(s, 500);
    expect([s.tick, s.phase, s.turn]).toEqual([168, 'week-review', 2]);
  });

  it('charges station fixed costs and overhead at each week boundary', () => {
    let s = applyMove(createGame(miniShop(), 1), { type: 'end-turn' });
    s = runToReview(s);
    expect(s.cash).toBe(100_000 - 2800 - 600 - 1000);
  });

  it('accepts buy, hire, quote and end-turn only in week review', () => {
    const running = applyMove(createGame(miniShop(), 1), { type: 'end-turn' });
    const bench = running.stations[1]!;
    expect(() => applyMove(running, { type: 'buy-station', station: bench })).toThrow(MoveError);
    expect(() => applyMove(running, { type: 'hire-operator', station: 'bench' })).toThrow(/week review/);
    expect(() => applyMove(running, { type: 'end-turn' })).toThrow(MoveError);
  });

  it('accepts release, set-sampling and reorder-queue while the clock runs', () => {
    let s = applyMove(createGame(miniShop(), 1), { type: 'end-turn' });
    s = step(s, 20);
    s = applyMove(s, { type: 'release', job: 'J1', lotSize: 25 });
    s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0.5 });
    const q = s.lots.filter(l => l.station === 'printer' && !s.flow.active.printer?.lots.includes(l.id)).map(l => l.id);
    s = applyMove(s, { type: 'reorder-queue', station: 'printer', lots: [...q].reverse() });
    expect(s.moveLog.map(m => [m.tick, m.move.type])).toEqual([
      [0, 'end-turn'],
      [20, 'release'],
      [20, 'set-sampling'],
      [20, 'reorder-queue'],
    ]);
  });

  it('a hired person adds the station base hours; an unattended station cannot take one', () => {
    let s = createGame(miniShop(), 1);
    expect(() => applyMove(s, { type: 'hire-operator', station: 'printer' })).toThrow(/unattended/);
    s = applyMove(s, { type: 'hire-operator', station: 'bench' });
    expect(s.crew.bench).toBe(2);
    expect(buildView(s).crew.bench).toBe(2);
  });
});

describe('view', () => {
  it('carries no hidden fields', () => {
    const start = miniShop();
    start.offers = [{ id: 'O1', customer: 'C1', family: 'bracket', quantity: 5, needDay: 30, maxPricePerPart: 999, expiresTurn: 3 }];
    const v = buildView(createGame(start, 1)) as unknown as Record<string, unknown>;
    for (const k of ['hiddenDefects', 'hiddenEscapes', 'rngState', 'lastFamily', 'flow', 'moveLog']) expect(v).not.toHaveProperty(k);
    expect((v.offers as object[])[0]).not.toHaveProperty('maxPricePerPart');
  });
});

describe('contract types (issue #22)', () => {
  it('movePhase follows the contract phase lists', async () => {
    const shared = await import('../../src/shared/game');
    const sim = await import('../../src/sim/index');
    for (const t of shared.MOVES_ANY_TIME) expect(sim.movePhase({ type: t } as never)).toBe('any');
    for (const t of shared.MOVES_IN_REVIEW) expect(sim.movePhase({ type: t } as never)).toBe('week-review');
  });

  it('createShop is createGame under its old name', async () => {
    const sim = await import('../../src/sim/index');
    expect(sim.createShop).toBe(sim.createGame);
  });
});
