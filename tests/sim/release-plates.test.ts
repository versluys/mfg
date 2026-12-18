// Release in whole build plates and forward hours on the loads (issue #37). Owned by the Sim agent.
// Every number here is a test value chosen to make a rule visible, not game data.
import { describe, expect, it } from 'vitest';
import type { StartingShop } from '../../src/shared/game';
import { applyMove, buildView, createGame, forwardHours, MoveError, queueHours, runToReview } from '../../src/sim/index';
import { miniShop, wonJob } from './fixture';

/** The mini shop with a 12-part plate on the bracket and three won jobs: 24, 30 and 12 parts. */
function plateShop(partsPerPlate: number | null = 12): StartingShop {
  const base = miniShop(0);
  const fam = { ...base.families[0]!, ...(partsPerPlate === null ? {} : { partsPerPlate }) };
  return { ...base, families: [fam], jobs: [wonJob('P1', 'bracket', 24), wonJob('P2', 'bracket', 30), wonJob('P3', 'bracket', 12)] };
}

const lotsOf = (s: ReturnType<typeof createGame>, job: string) => s.lots.filter(l => l.job === job).map(l => l.quantity);

describe('release in plates (issue #37)', () => {
  it('one plate per lot gives lots of partsPerPlate parts', () => {
    const s = applyMove(createGame(plateShop(), 1), { type: 'release', job: 'P1', lotSize: 12, platesPerLot: 1 });
    expect(lotsOf(s, 'P1')).toEqual([12, 12]);
  });

  it('two plates per lot gives one lot of 24', () => {
    const s = applyMove(createGame(plateShop(), 1), { type: 'release', job: 'P1', lotSize: 24, platesPerLot: 2 });
    expect(lotsOf(s, 'P1')).toEqual([24]);
  });

  it('the last lot holds what is left when the job is not whole plates', () => {
    const s = applyMove(createGame(plateShop(), 1), { type: 'release', job: 'P2', lotSize: 12, platesPerLot: 1 });
    expect(lotsOf(s, 'P2')).toEqual([12, 12, 6]);
    expect(s.flow.events.at(-1)).toContain('2.5 plates (the last one part full) of 12');
  });

  it('platesPerLot wins over lotSize when the family has partsPerPlate', () => {
    // The UI sends both. A lotSize that disagrees, or is not even valid, is ignored.
    const a = applyMove(createGame(plateShop(), 1), { type: 'release', job: 'P1', lotSize: 5, platesPerLot: 1 });
    expect(lotsOf(a, 'P1')).toEqual([12, 12]);
    const b = applyMove(createGame(plateShop(), 1), { type: 'release', job: 'P1', lotSize: 0, platesPerLot: 1 });
    expect(lotsOf(b, 'P1')).toEqual([12, 12]);
  });

  it('a family with no plate falls back to lotSize', () => {
    const s = applyMove(createGame(plateShop(null), 1), { type: 'release', job: 'P1', lotSize: 10, platesPerLot: 1 });
    expect(lotsOf(s, 'P1')).toEqual([10, 10, 4]);
    expect(s.flow.events.at(-1)).toContain('in lots of 10');
  });

  it('rejects platesPerLot below 1 or not whole, and changes nothing', () => {
    const s = createGame(plateShop(), 1);
    for (const bad of [0, -1, 1.5]) {
      expect(() => applyMove(s, { type: 'release', job: 'P1', lotSize: 12, platesPerLot: bad })).toThrow(MoveError);
    }
    expect(s.lots).toHaveLength(0);
    expect(s.jobs.find(j => j.id === 'P1')!.status).toBe('won');
  });

  it('the event says plates', () => {
    const s = applyMove(createGame(plateShop(), 1), { type: 'release', job: 'P1', lotSize: 12, platesPerLot: 1 });
    expect(s.flow.events.at(-1)).toBe('Released P1: 24 Bracket parts, 2 plates of 12, in lots of 1 plate (12 parts), material $240.');
    const t = applyMove(createGame(plateShop(), 1), { type: 'release', job: 'P3', lotSize: 24, platesPerLot: 2 });
    expect(t.flow.events.at(-1)).toBe('Released P3: 12 Bracket parts, 1 plate of 12, in lots of 2 plates (24 parts), material $120.');
    expect(lotsOf(t, 'P3')).toEqual([12]);
  });

  it('material is still paid for the whole job, not the plates', () => {
    const s0 = createGame(plateShop(), 1);
    const s = applyMove(s0, { type: 'release', job: 'P2', lotSize: 12, platesPerLot: 1 });
    expect(s0.cash - s.cash).toBe(300);
  });
});

describe('forward hours on the loads (issue #37)', () => {
  it('each StationLoad carries forwardHours from forwardHours(), at least queueHours', () => {
    let s = createGame(plateShop(), 1);
    for (const j of ['P1', 'P2', 'P3']) s = applyMove(s, { type: 'release', job: j, lotSize: 12, platesPerLot: 1 });
    s = applyMove(s, { type: 'end-turn' });
    s = runToReview(s);
    const view = buildView(s);
    expect(view.loads).toHaveLength(s.stations.length);
    for (const load of view.loads) {
      const st = s.stations.find(x => x.id === load.station)!;
      expect(load.forwardHours).toBeCloseTo(forwardHours(s, st), 6);
      expect(load.queueHours).toBeCloseTo(queueHours(s, st), 6);
      expect(load.forwardHours!).toBeGreaterThanOrEqual(load.queueHours);
    }
  });
});
