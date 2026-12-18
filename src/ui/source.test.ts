// The UI's game source on the real sim with Option A. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK } from '../shared/game';
import { createSource, DEFAULT_SEED, seedFromSearch } from './source';

describe('seedFromSearch', () => {
  it('reads ?seed= and falls back to the default', () => {
    expect(seedFromSearch('?seed=42')).toBe(42);
    expect(seedFromSearch('')).toBe(DEFAULT_SEED);
    expect(seedFromSearch('?seed=abc')).toBe(DEFAULT_SEED);
    expect(seedFromSearch('?seed=1.5')).toBe(DEFAULT_SEED);
    expect(seedFromSearch('?seed=-3')).toBe(DEFAULT_SEED);
  });
});

describe('createSource', () => {
  it('opens Option A paused at tick 0 with the seed in the view', () => {
    const v = createSource(7).view();
    expect(v.tick).toBe(0);
    expect(v.phase).toBe('week-review');
    expect(v.seed).toBe(7);
    expect(v.stations.map(s => s.id)).toContain('bench');
  });

  it('returns the sim\u2019s reason for a rejected move instead of throwing', () => {
    const g = createSource(1);
    expect(g.submit({ type: 'end-turn' })).toBeNull();
    const err = g.submit({ type: 'hire-operator', station: 'bench' });
    expect(err).toMatch(/week review/);
    expect(g.submit({ type: 'release', job: 'nope', lotSize: 1 })).toMatch(/No job/);
  });

  it('runs the clock to the next week review and stops there', () => {
    const g = createSource(1);
    g.step(10);
    expect(g.view().tick).toBe(0);
    g.submit({ type: 'end-turn' });
    g.step(5);
    g.step(1000);
    const v = g.view();
    expect(v.tick).toBe(TICKS_PER_WEEK);
    expect(v.phase).toBe('week-review');
    expect(v.turn).toBe(2);
  });
});
