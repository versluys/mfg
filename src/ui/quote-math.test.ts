// Unit tests for the player's quoting arithmetic. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { fakeSource } from './fake-view';
import { estimateQuote } from './quote-math';

describe('estimateQuote', () => {
  const view = fakeSource.view();

  it('starts enough parts to cover expected scrap', () => {
    const est = estimateQuote(view, 'bracket', 24);
    expect(est).not.toBeNull();
    if (!est) return;
    expect(est.yieldShare).toBeLessThan(1);
    expect(est.startQty).toBe(Math.ceil(24 / est.yieldShare - 1e-9));
    expect(est.startQty * est.yieldShare).toBeGreaterThanOrEqual(24 - 1e-9);
  });

  it('adds up material and step costs', () => {
    const est = estimateQuote(view, 'manifold', 12);
    if (!est) throw new Error('no estimate');
    const steps = est.steps.reduce((a, s) => a + s.cost, 0);
    expect(est.totalCost).toBeCloseTo(est.materialCost + steps, 6);
    expect(est.costPerGoodPart).toBeCloseTo(est.totalCost / 12, 6);
  });

  it('waits longer where today\u2019s queue is longer relative to capacity', () => {
    const est = estimateQuote(view, 'bracket', 24);
    if (!est) throw new Error('no estimate');
    const bench = est.steps.find(s => s.station?.id === 'bench');
    const printer = est.steps.find(s => s.station?.id === 'printer');
    expect(bench && printer && bench.waitDays > printer.waitDays).toBe(true);
    expect(est.shipDay).toBeGreaterThan(view.day);
  });

  it('returns null for an unknown family', () => {
    expect(estimateQuote(view, 'nope', 5)).toBeNull();
  });
});
