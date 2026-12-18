// The lanes and station states, on the real sim with Option A. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import type { ShopView, Station } from '../shared/game';
import { contrast, laneModel, offShift, stationLabel, stationState, textOn, weeksText } from './load';
import { FAMILY_COLORS } from './palette';
import { createSource, type GameSource } from './source';

/** Three weeks of the opening book released in lots of one plate, stopped at week 3, Wednesday 10:00. */
function wednesday(): GameSource {
  const g = createSource(1);
  const go = (job: string, lotSize: number) => expect(g.submit({ type: 'release', job, lotSize, platesPerLot: 1 })).toBeNull();
  go('ob-1', 12); go('ob-2', 6); go('ob-3', 12);
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  g.step(168);
  go('ob-4', 10);
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  g.step(168);
  go('ob-5', 6);
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  g.step(58);
  return g;
}
const st = (v: ShopView, id: string): Station => v.stations.find(s => s.id === id) as Station;

describe('laneModel', () => {
  const v = wednesday().view();

  it('measures work ahead on forward load, the number the sim ranks the bottleneck on', () => {
    expect(v.tick).toBe(394);
    expect(v.bottleneck).toBe('bench');
    const bench = laneModel(v, st(v, 'bench'));
    const load = v.loads.find(l => l.station === 'bench');
    expect(bench.queue + bench.back).toBeCloseTo(load?.forwardHours ?? -1, 6);
    expect(bench.weeks).toBeCloseTo((load?.forwardHours ?? 0) / 40, 6);
    // Little is waiting at the bench this hour; most of its load is still on its way back.
    expect(bench.back).toBeGreaterThan(bench.queue * 5);
    expect(bench.weeks).toBeGreaterThan(2);
  });

  it('makes the bottleneck the longest lane', () => {
    const weeks = v.stations.map(s => ({ id: s.id, weeks: laneModel(v, s).weeks ?? Infinity }));
    const longest = weeks.reduce((a, b) => (b.weeks > a.weeks ? b : a));
    expect(longest.id).toBe(v.bottleneck);
  });

  it('splits the hours waiting now among the lots there, and the parts add up to the sim\u2019s figure', () => {
    for (const s of v.stations) {
      const m = laneModel(v, s);
      const here = v.lots.filter(l => l.station === s.id);
      expect(m.blocks.map(b => b.lot).sort(), s.id).toEqual(here.map(l => l.id).sort());
      expect(m.blocks.reduce((a, b) => a + b.hours, 0), s.id).toBeCloseTo(here.length ? m.queue : 0, 6);
      for (const b of m.blocks) expect(b.hours, `${s.id} ${b.lot}`).toBeGreaterThanOrEqual(0);
      // Lots in work come first.
      const firstWaiting = m.blocks.findIndex(b => !b.inWork);
      if (firstWaiting >= 0) expect(m.blocks.slice(firstWaiting).some(b => b.inWork), s.id).toBe(false);
    }
  });

  it('says there is no crew when work waits at a station nobody runs', () => {
    const none: ShopView = { ...v, crew: { ...v.crew, bench: 0 } };
    expect(laneModel(none, st(none, 'bench')).weeks).toBeNull();
    expect(weeksText(null)).toBe('no crew');
  });
});

describe('stationState', () => {
  it('on a weekday morning the bench is working on shift', () => {
    const v = wednesday().view();
    expect(offShift(v.tick)).toBe(false);
    expect(stationState(v, st(v, 'bench'))).toEqual({ text: 'working, on shift', working: true });
    expect(stationState(v, st(v, 'printer')).working).toBe(true);
  });

  it('on Saturday night the printer still runs and the bench is dark with work on it', () => {
    const g = wednesday();
    g.step(64);
    const v = g.view();
    expect(v.tick).toBe(458);
    expect(offShift(v.tick)).toBe(true);
    expect(stationState(v, st(v, 'printer'))).toEqual({ text: 'running unattended', working: true });
    expect(v.lots.some(l => l.station === 'bench' && l.inWork)).toBe(true);
    expect(stationState(v, st(v, 'bench'))).toEqual({ text: 'off shift', working: false });
    expect(stationState(v, st(v, 'furnace')).text).toBe('empty, loads on shift');
  });
});

describe('names and figures', () => {
  const v = createSource(1).view();

  it('gives each Option A station a one-word tag', () => {
    expect(v.stations.map(s => stationLabel(s, true))).toEqual(['Printer', 'Furnace', 'Bench', 'Mill', 'Inspection']);
    expect(stationLabel(st(v, 'bench'))).toBe('Technician bench');
  });

  it('keeps the number of a bought machine', () => {
    const second: Station = { ...st(v, 'bench'), id: 'bench-2', name: `${st(v, 'bench').name} 2` };
    expect(stationLabel(second, true)).toBe('Bench 2');
    expect(stationLabel(second)).toBe('Technician bench 2');
  });

  it('writes weeks of work plainly', () => {
    expect(weeksText(0)).toBe('0 wk');
    expect(weeksText(0.04)).toBe('0 wk');
    expect(weeksText(2.09)).toBe('2.1 wk');
  });

  it('picks the better of ink and white for the number on each family color', () => {
    for (const c of FAMILY_COLORS) {
      expect(contrast(c, textOn(c)), c).toBeGreaterThanOrEqual(Math.max(contrast(c, '#15293d'), contrast(c, '#ffffff')) - 1e-9);
      // Two of the eight family colors (green and pink) fall a little short of 4.5 to 1 with either
      // text color. The count is also written in the station panel's queue.
      expect(contrast(c, textOn(c)), c).toBeGreaterThanOrEqual(4.2);
    }
  });
});
