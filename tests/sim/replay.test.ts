// Determinism and replay: same seed and moves give the same game at any clock speed. Owned by the Sim agent.
import { describe, expect, it } from 'vitest';
import { applyMove, createRng, createShop, hashState, replay, step, type SimState } from '../../src/sim/index';
import { miniShop } from './fixture';

const WEEKS = 20;

/**
 * Play 20 weeks with a fixed script of moves. `chunk` decides how many hours the UI advances per
 * frame, standing in for the clock speed. Review moves happen at each week boundary; one any-time
 * move happens mid-week, at a fixed tick.
 */
function play(seed: number, chunk: () => number): SimState {
  let s = createShop(miniShop(WEEKS), seed);
  while (s.turn <= WEEKS) {
    if (s.phase === 'week-review') {
      const w = s.turn;
      s = applyMove(s, { type: 'release', job: `J${w}`, lotSize: 10 });
      if (w === 4) s = applyMove(s, { type: 'buy-station', station: { ...s.stations[1]!, purchasePrice: 5000 } });
      if (w === 5) s = applyMove(s, { type: 'hire-operator', station: 'bench-2' });
      s = applyMove(s, { type: 'end-turn' });
      continue;
    }
    const midWeek = (s.turn - 1) * 168 + 61; // Wednesday 13:00
    const target = s.tick < midWeek ? Math.min(s.tick + chunk(), midWeek) : s.tick + chunk();
    s = step(s, target - s.tick);
    if (s.tick === midWeek && s.phase === 'running') s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: (s.turn % 4) / 4 });
  }
  return s;
}

describe('determinism and replay', () => {
  it('same seed and moves give an identical state hash after 20 weeks', () => {
    const a = play(7, () => 168);
    const b = play(7, () => 168);
    expect(a.turn).toBe(WEEKS + 1);
    expect(hashState(a)).toBe(hashState(b));
  });

  it('the clock speed does not change the game', () => {
    const fast = play(7, () => 168);
    const slow = play(7, () => 1);
    const rng = createRng(99);
    const jittery = play(7, () => 1 + Math.floor(rng() * 30));
    expect(hashState(slow)).toBe(hashState(fast));
    expect(hashState(jittery)).toBe(hashState(fast));
  });

  it('replay(seed, moveLog) reproduces the state exactly', () => {
    const rng = createRng(3);
    const live = play(7, () => 1 + Math.floor(rng() * 50));
    const again = replay(miniShop(WEEKS), 7, live.moveLog, live.tick);
    expect(hashState(again)).toBe(hashState(live));
  });

  it('the hash notices a different move', () => {
    const a = createShop(miniShop(), 7);
    const b = applyMove(a, { type: 'set-sampling', station: 'inspect', share: 0.5 });
    expect(hashState(a)).not.toBe(hashState(b));
  });
});
