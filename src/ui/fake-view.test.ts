// STAND-IN test: delete with fake-view.ts once the sim engine (#4) lands.
import { describe, expect, it } from 'vitest';
import { fakeSource } from './fake-view';

describe('stand-in stepper', () => {
  it('opens on the week review with the bench as bottleneck, then runs a week and stops again', () => {
    const v = fakeSource.view();
    expect(v.phase).toBe('week-review');
    expect(v.bottleneck).toBe('bench');
    const start = v.tick;
    fakeSource.submit({ type: 'end-turn' });
    fakeSource.step(1000);
    const w = fakeSource.view();
    expect(w.tick).toBe(start + 168);
    expect(w.phase).toBe('week-review');
    expect(w.turn).toBe(5);
    expect(w.lastTurnEvents.length).toBeGreaterThan(0);
  });
});
