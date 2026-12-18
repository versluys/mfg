// Unit tests for the player's quoting arithmetic. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { optionA } from '../data';
import { buildView, createGame } from '../sim';
import { estimateQuote } from './quote-math';

describe('estimateQuote', () => {
  // Option A as the sim opens it. The queue hours are set here only to test the arithmetic.
  const view = buildView(createGame(optionA, 1));
  view.loads = view.loads.map(l => ({ ...l, queueHours: l.station === 'bench' ? 60 : l.station === 'printer' ? 30 : 0 }));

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
    // 60 h against 40 h a week waits longer than 30 h against 140 h a week.
    expect(bench && printer && bench.waitDays > printer.waitDays).toBe(true);
    expect(est.shipDay).toBeGreaterThan(view.day);
  });

  it('counts furnace loads by the step\u2019s parts per load', () => {
    const est = estimateQuote(view, 'bracket', 24);
    if (!est) throw new Error('no estimate');
    const furnace = est.steps.find(s => s.station?.id === 'furnace');
    const st = furnace?.station;
    if (!furnace || !st?.cycleHours) throw new Error('no furnace step');
    const perLoad = furnace.step.partsPerLoad ?? st.batchSize;
    expect(furnace.hours).toBeCloseTo(st.setupHours + Math.ceil(furnace.partsIn / perLoad) * st.cycleHours, 6);
  });

  it('returns null for an unknown family', () => {
    expect(estimateQuote(view, 'nope', 5)).toBeNull();
  });
});
