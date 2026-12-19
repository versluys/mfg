// Unit tests for the player's quoting arithmetic. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { optionA } from '../data';
import { buildView, createGame } from '../sim';
import { estimateQuote, rateOf, weeklyCost, weeklyHours } from './quote-math';
import { createSource } from './source';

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

describe('what a station costs an hour, wages included (issue #59)', () => {
  const stationOf = (v: ReturnType<typeof buildView>, id: string) => v.stations.find(s => s.id === id)!;

  it('the rate is the station\u2019s weekly cost plus its people\u2019s wages over its weekly hours', () => {
    const v = buildView(createGame(optionA, 1));
    // Bench: $35 a week and a $1,500 technician over 40 h. Mill: $600 and a $1,700 machinist over 40 h.
    expect(weeklyCost(v, stationOf(v, 'bench'))).toBe(1_535);
    expect(rateOf(v, stationOf(v, 'bench'))).toBeCloseTo(38.375, 6);
    // The bandsaw has no people of its own: an hour there is the technician's hour ($1,500 over 40 h)
    // plus the saw's own $15 a week over the 40 h it could run.
    expect(weeklyHours(v, stationOf(v, 'saw'))).toBe(40);
    expect(weeklyCost(v, stationOf(v, 'saw'))).toBe(15);
    expect(rateOf(v, stationOf(v, 'saw'))).toBeCloseTo(37.5 + 0.375, 6);
    expect(rateOf(v, stationOf(v, 'mill'))).toBeCloseTo(57.5, 6);
    // The owner inspects for nothing; the printer needs nobody.
    expect(rateOf(v, stationOf(v, 'inspection'))).toBe(0);
    const printer = stationOf(v, 'printer');
    expect(rateOf(v, printer)).toBeCloseTo(printer.costPerTurn / printer.hoursPerTurn, 6);
  });

  it('a quote\u2019s cost now carries labor: more than the station costs alone', () => {
    const v = buildView(createGame(optionA, 1));
    const est = estimateQuote(v, 'bracket', 24)!;
    const bare: typeof v = { ...v, labor: undefined };
    const before = estimateQuote(bare, 'bracket', 24)!;
    // 24 brackets take about 2,460 dollars of bench and mill labor on top of the station costs.
    expect(est.totalCost - before.totalCost).toBeGreaterThan(2_000);
    expect(est.materialCost).toBe(before.materialCost);
  });

  it('a second-shift machinist adds 40 hours and $2,040; a Saturday of overtime adds a day of hours and $1,122', () => {
    const g = createSource(1);
    g.submit({ type: 'hire-operator', station: 'mill' });
    let v = g.view();
    expect(weeklyHours(v, stationOf(v, 'mill'))).toBe(80);
    expect(weeklyCost(v, stationOf(v, 'mill'))).toBe(600 + 1_700 + 2_040);
    g.submit({ type: 'set-overtime', station: 'mill', days: 1 });
    v = g.view();
    expect(weeklyHours(v, stationOf(v, 'mill'))).toBe(96);
    expect(weeklyCost(v, stationOf(v, 'mill'))).toBe(600 + 1_700 + 2_040 + 1_122);
  });
});
