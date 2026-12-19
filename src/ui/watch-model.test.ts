// The watch bar's model on the real sim with Option A (issue #97). Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK, type DeliveryMark, type ShopView } from '../shared/game';
import { addedLoad } from './board-model';
import { stationState } from './load';
import { estimateQuote } from './quote-math';
import { createSource, type GameSource } from './source';
import { bottleneckFact, daysText, faultText, lateCount, markText, outlookOf, outlooks, ownerWeek, recordShare, recordSlots } from './watch-model';

function releaseAll(g: GameSource): void {
  for (const j of g.view().jobs) if (j.status === 'won') expect(g.submit({ type: 'release', job: j.id, lotSize: 1, platesPerLot: 1 })).toBeNull();
}
function week(g: GameSource): void {
  for (const j of g.view().jobs) if (j.status === 'short') expect(g.submit({ type: 'ship-short', job: j.id })).toBeNull();
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  g.step(TICKS_PER_WEEK);
}
const mark = (o: Partial<DeliveryMark>): DeliveryMark => ({ job: 'j-1', customer: 'c', day: 20, good: true, faults: [], daysLate: 0, ...o });
const withMarks = (view: ShopView, deliveries: DeliveryMark[]): ShopView => ({ ...view, deliveries });

describe('the record as its last ten deliveries', () => {
  it('starts as ten empty slots', () => {
    const v = createSource(1).view();
    expect(recordSlots(v).map(s => s.state)).toEqual(Array(10).fill('none'));
    expect(recordShare(v)).toEqual({ good: 0, bad: 0, counted: 0 });
  });

  it('fills from the right: oldest first, newest last, empty slots before them', () => {
    const v = withMarks(createSource(1).view(), [mark({ job: 'a' }), mark({ job: 'b', good: false, faults: ['late'], daysLate: 3 }), mark({ job: 'c' })]);
    expect(recordSlots(v).map(s => s.state)).toEqual([...Array(7).fill('none'), 'good', 'bad', 'good']);
    expect(recordSlots(v).at(-1)!.mark!.job).toBe('c');
    expect(recordShare(v)).toEqual({ good: 2, bad: 1, counted: 3 });
  });

  it('says why a delivery counts against the record, and where the job waited', () => {
    const v = createSource(1).view();
    expect(faultText(mark({ good: false, faults: ['late', 'short', 'escape'], daysLate: 3 }))).toBe('3 d late, short, defect reported');
    expect(markText(v, mark({ job: 'ob-1', day: 28, good: false, faults: ['late'], daysLate: 3, waitedAt: 'inspection', waitedHours: 113 }))).toBe('ob-1, day 28: 3 d late. Waited longest at Inspection, 4.7 d.');
    expect(markText(v, mark({ job: 'ob-2', day: 20 }))).toBe('ob-2, day 20: on time, in full.');
    expect(daysText(36)).toBe('1.5 d');
  });

  it('the real game fills it: after the opening jobs ship there is a mark for each, with a station on the bad ones', () => {
    const g = createSource(1);
    releaseAll(g);
    for (let i = 0; i < 9; i++) week(g);
    const marks = g.view().deliveries!;
    expect(marks.length).toBeGreaterThanOrEqual(5);
    expect(recordSlots(g.view()).filter(s => s.state !== 'none')).toHaveLength(Math.min(10, marks.length));
    for (const m of marks.filter(x => !x.good)) {
      expect(m.faults.length).toBeGreaterThan(0);
      expect(g.view().stations.some(st => st.id === m.waitedAt)).toBe(true);
      expect(markText(g.view(), m)).toMatch(/Waited longest at \S+, \d+\.\d d\.$/);
    }
  });
});

describe('open jobs against their promise', () => {
  it('nothing is projected until a job is released', () => {
    const g = createSource(1);
    expect(g.projections()).toEqual([]);
    expect(lateCount(g.view(), g.projections())).toEqual({ late: 0, open: 0, worst: 0 });
  });

  it('every released job has a projected day against its promise, the latest first', () => {
    const g = createSource(1);
    releaseAll(g);
    const rows = outlooks(g.view(), g.projections());
    expect(rows.map(r => r.job).sort()).toEqual(g.view().jobs.filter(j => j.status === 'released').map(j => j.id).sort());
    expect(rows.map(r => r.daysLate)).toEqual([...rows.map(r => r.daysLate)].sort((a, b) => b - a));
    for (const r of rows) {
      expect(r.shipDay).not.toBeNull();
      expect(r.daysLate).toBe(Math.max(0, r.shipDay! - r.promiseDay));
      expect(r.text).toBe(`day ${r.shipDay}, ${r.daysLate > 0 ? `${r.daysLate} d late` : r.daysEarly > 0 ? `${r.daysEarly} d early` : 'on the day'}`);
    }
    const count = lateCount(g.view(), g.projections());
    expect(count.open).toBe(rows.length);
    expect(count.late).toBe(rows.filter(r => r.daysLate > 0).length);
    expect(count.worst).toBe(rows[0]!.daysLate);
    expect(outlookOf(g.view(), g.projections(), rows[0]!.job)).toEqual(rows[0]);
  });

  it('the projection moves when the shop is set up differently: selling the owner\u2019s hours pushes jobs later', () => {
    const g = createSource(1);
    releaseAll(g);
    const before = outlooks(g.view(), g.projections());
    expect(g.submit({ type: 'set-selling', hours: 10 })).toBeNull();
    const after = outlooks(g.view(), g.projections());
    const day = (rows: typeof before, job: string): number => rows.find(r => r.job === job)!.shipDay ?? 999;
    expect(before.every(r => day(after, r.job) >= day(before, r.job))).toBe(true);
    expect(before.some(r => day(after, r.job) > day(before, r.job))).toBe(true);
    expect(lateCount(g.view(), g.projections()).late).toBeGreaterThanOrEqual(before.filter(r => r.daysLate > 0).length);
  });

  it('a job left short at the dock is open, and late once its promise has passed', () => {
    const g = createSource(1);
    releaseAll(g);
    let short: string | undefined;
    for (let i = 0; i < 9 && !short; i++) {
      expect(g.submit({ type: 'end-turn' })).toBeNull();
      g.step(TICKS_PER_WEEK);
      short = g.view().jobs.find(j => j.status === 'short')?.id;
    }
    expect(short).toBeDefined();
    const v = g.view();
    const row = outlooks(v, g.projections()).find(r => r.job === short)!;
    const past = Math.max(0, v.day - row.promiseDay);
    expect(row).toMatchObject({ atDock: true, shipDay: null, daysLate: past, text: `at the dock, short${past > 0 ? `, ${past} d past` : ''}` });
    expect(lateCount(v, g.projections()).open).toBe(v.jobs.filter(j => j.status === 'released' || j.status === 'short').length);
  });

  it('asking for the projection does not change the game', () => {
    const a = createSource(3), b = createSource(3);
    releaseAll(a); releaseAll(b);
    for (let i = 0; i < 3; i++) {
      a.projections();
      week(a); week(b);
      a.projections();
    }
    expect(a.view()).toEqual(b.view());
  });
});

describe('the bottleneck and the owner', () => {
  it('names the bottleneck with its backlog in weeks', () => {
    const g = createSource(1);
    releaseAll(g);
    const bn = bottleneckFact(g.view())!;
    expect(bn.station).toBe(g.view().bottleneck);
    expect(bn.text).toMatch(/^\d+\.\d wk$/);
  });

  it('splits the owner\u2019s week between the station and selling', () => {
    const g = createSource(1);
    // Before any hire, the next inspector would take the day shift at the day wage.
    expect(g.view().labor!.find(l => l.station === 'inspection')!.nextHire).toEqual({ shift: 'day', wagePerTurn: 1_600 });
    expect(ownerWeek(g.view())).toEqual({ station: 'inspection', name: 'Inspection', atStation: 15, selling: 0, free: 0, text: '15 h Inspection, 0 h selling' });
    expect(g.submit({ type: 'set-selling', hours: 5 })).toBeNull();
    expect(ownerWeek(g.view())).toMatchObject({ atStation: 10, selling: 5, text: '10 h Inspection, 5 h selling' });
    // With an inspector hired the owner is off the station: the same 15 hours, none of them inspection's (issue #100).
    expect(g.submit({ type: 'hire-operator', station: 'inspection' })).toBeNull();
    expect(ownerWeek(g.view())).toEqual({ station: '', name: '', atStation: 0, selling: 5, free: 10, text: '5 h selling of 15' });
    const inspection = g.view().stations.find(st => st.id === 'inspection')!;
    expect(inspection.hoursPerTurn).toBe(40);
    expect(g.view().labor!.find(l => l.station === 'inspection')!.nextHire).toEqual({ shift: 'second', wagePerTurn: 1_920 });
  });

  it('the floor says when the owner is out selling: the last hours of the owner\u2019s day', () => {
    const g = createSource(1);
    const inspection = () => g.view().stations.find(st => st.id === 'inspection')!;
    expect(g.submit({ type: 'set-selling', hours: 5 })).toBeNull();
    expect(g.submit({ type: 'end-turn' })).toBeNull();
    const texts: string[] = [];
    for (let hour = 0; hour < 24; hour++) { texts.push(stationState(g.view(), inspection()).text); g.step(1); }
    // Monday: off before eight, at the station two hours, then out selling for the hour the owner gave up.
    expect(texts.slice(0, 8).every(t => t === 'off shift')).toBe(true);
    expect(texts.slice(8, 10).every(t => /on shift/.test(t))).toBe(true);
    expect(texts[10]).toBe('owner out selling');
    expect(texts.slice(11).every(t => t === 'off shift')).toBe(true);
    expect(stationState(g.view(), inspection()).away).toBeUndefined();
  });
});

describe('what a bid would add', () => {
  it('names the station the job loads hardest, with its backlog before and after', () => {
    const g = createSource(1);
    releaseAll(g);
    const v = g.view();
    const est = estimateQuote(v, 'manifold', 18)!;
    const added = addedLoad(v, est)!;
    expect(v.stations.some(st => st.id === added.station)).toBe(true);
    const hours = est.steps.filter(s => s.station?.id === added.station).reduce((a, s) => a + s.hours + s.reworkHours, 0);
    expect(added.hours).toBeCloseTo(hours, 9);
    expect(added.after!).toBeGreaterThan(added.before!);
    // No station on the route ends deeper in work than the one named.
    for (const s of est.steps) if (s.station) expect(addedLoad(v, { ...est, steps: [s] })!.after!).toBeLessThanOrEqual(added.after! + 1e-9);
  });
});
