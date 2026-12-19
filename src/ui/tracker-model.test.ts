// The job tracker's arithmetic on the real sim with Option A (issue #55). Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK, type ShopView } from '../shared/game';
import { createSource, type GameSource } from './source';
import { againstText, recordRows, recordTotals, shortStep, trackRows, trackerKey } from './tracker-model';

/** Option A with the whole opening book released in lots of one plate, clock running. */
function started(): GameSource {
  const g = createSource(1);
  for (const j of g.view().jobs) expect(g.submit({ type: 'release', job: j.id, lotSize: 12, platesPerLot: 1 })).toBeNull();
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  return g;
}

/** Ship any job that scrap has left short, as it is, so the game keeps moving (the sim never does it itself). */
function shipShort(g: GameSource): void {
  for (const j of g.view().jobs) if (j.status === 'short') expect(g.submit({ type: 'ship-short', job: j.id })).toBeNull();
}

/** Step the clock, passing through week reviews, and call `see` on every view along the way. */
function play(g: GameSource, hours: number, every: number, see: (v: ShopView) => void): void {
  for (let t = 0; t < hours; t += every) {
    shipShort(g);
    if (g.view().phase === 'week-review') g.submit({ type: 'end-turn' });
    g.step(every);
    see(g.view());
  }
}

describe('where each lot stands', () => {
  it('every lot of every released job is on its job\u2019s bar exactly once, at the step the view gives', () => {
    const g = started();
    let looked = 0, states = new Set<string>();
    play(g, 5 * TICKS_PER_WEEK, 7, v => {
      const rows = trackRows(v);
      const chips = rows.flatMap(r => r.chips.map(c => ({ ...c, job: r.job.id })));
      expect(chips.map(c => c.lot).sort()).toEqual(v.lots.map(l => l.id).sort());
      for (const c of chips) {
        const lot = v.lots.find(l => l.id === c.lot)!;
        const row = rows.find(r => r.job.id === c.job)!;
        const n = row.stops.length;
        expect(lot.job).toBe(c.job);
        expect(c.step).toBe(lot.step);
        expect(c.quantity).toBe(lot.quantity);
        const want = lot.step >= n ? 'done' : lot.station === null ? 'out' : lot.inWork ? 'work' : 'waiting';
        expect(c.state).toBe(want);
        states.add(c.state);
        const stop = row.stops[Math.min(lot.step, n - 1)]!;
        if (c.state === 'work' || c.state === 'out') expect(c.x).toBeCloseTo(stop.x, 9);
        if (c.state === 'waiting') {
          // Before its own stop, and past the stop before it.
          expect(c.x).toBeLessThan(stop.x);
          expect(c.x).toBeGreaterThan(lot.step === 0 ? 0 : row.stops[lot.step - 1]!.x);
        }
        if (c.state === 'done') {
          expect(c.x).toBeGreaterThan(row.stops[n - 1]!.x);
          expect(c.x).toBeLessThan(1);
        }
        looked += 1;
      }
      // No two plates of a job share a place: lots at the same spot stack upward from level 0.
      for (const r of rows) {
        // Row 0 is on the bar, for a lot in work or out; waiting lots float from row 1.
        const at = new Map<string, { base: number; levels: number[] }>();
        for (const c of r.chips) {
          const e = at.get(c.x.toFixed(4)) ?? { base: c.state === 'work' || c.state === 'out' ? 0 : 1, levels: [] };
          e.levels.push(c.level);
          at.set(c.x.toFixed(4), e);
        }
        for (const e of at.values()) expect([...e.levels].sort((a, b) => a - b)).toEqual(e.levels.map((_, i) => e.base + i));
      }
    });
    expect(looked).toBeGreaterThan(500);
    expect([...states].sort()).toEqual(['done', 'waiting', 'work']);
  });

  it('stops run left to right in route order, evenly spaced between Released and Shipped', () => {
    const v = started().view();
    for (const r of trackRows(v)) {
      const route = v.families.find(f => f.id === r.job.family)!.route;
      expect(r.stops.map(s => s.index)).toEqual(route.map((_, i) => i));
      const n = route.length;
      r.stops.forEach((s, i) => expect(s.x).toBeCloseTo((i + 1) / (n + 1), 9));
      for (const s of r.stops) expect(s.station?.process).toBe(route[s.index]!.process);
      // Names alternate lines; the last stop is on the upper line and "Released" is off the first stop's line.
      expect(r.stops[n - 1]!.low).toBe(false);
      r.stops.forEach((s, i) => { if (i > 0) expect(s.low).toBe(!r.stops[i - 1]!.low); });
      expect(r.startLow).toBe(!r.stops[0]!.low);
    }
  });

  it('rows are the won and released jobs in the Jobs panel\u2019s order; a won job has an empty bar', () => {
    const g = createSource(1);
    const before = trackRows(g.view());
    expect(before.map(r => r.job.id)).toEqual(g.view().jobs.map(j => j.id));
    expect(before.every(r => !r.released && r.chips.length === 0 && r.stops.length > 0)).toBe(true);
    g.submit({ type: 'release', job: 'ob-2', lotSize: 6, platesPerLot: 1 });
    const after = trackRows(g.view());
    expect(after.map(r => r.job.id)).toEqual(g.view().jobs.map(j => j.id));
    expect(after.find(r => r.job.id === 'ob-2')).toMatchObject({ released: true });
    expect(after.find(r => r.job.id === 'ob-2')!.chips.length).toBe(3);
    expect(after.find(r => r.job.id === 'ob-2')!.daysLeft).toBe(g.view().jobs.find(j => j.id === 'ob-2')!.promiseDay);
  });

  it('marks the stops whose station is the bottleneck, and only those', () => {
    const g = started();
    let marked = 0;
    play(g, 2 * TICKS_PER_WEEK, 24, v => {
      const bn = v.stations.find(s => s.id === v.bottleneck);
      for (const r of trackRows(v)) for (const s of r.stops) {
        const route = v.families.find(f => f.id === r.job.family)!.route;
        expect(s.bottleneck).toBe(bn !== undefined && route[s.index]!.process === bn.process);
        if (s.bottleneck) marked += 1;
      }
    });
    expect(marked).toBeGreaterThan(0);
  });

  it('the key changes when a lot moves and not otherwise', () => {
    const g = started();
    const k0 = trackerKey(g.view());
    expect(trackerKey(g.view())).toBe(k0);
    g.step(TICKS_PER_WEEK);
    expect(trackerKey(g.view())).not.toBe(k0);
  });
});

describe('the shipped record', () => {
  it('a shipped job leaves the bars and joins the record with its ship day, promise and payment', () => {
    const g = started();
    play(g, 7 * TICKS_PER_WEEK, 24, () => {});
    const v = g.view();
    const rows = recordRows(v);
    const shipped = v.jobs.filter(j => j.status === 'shipped' || j.status === 'paid');
    expect(rows.length).toBe(shipped.length);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(trackRows(v).some(r => shipped.some(j => j.id === r.job.id))).toBe(false);
    expect(rows.map(r => r.shippedDay)).toEqual([...rows.map(r => r.shippedDay)].sort((a, b) => b - a));
    for (const r of rows) {
      const job = v.jobs.find(j => j.id === r.job.id)!;
      expect(r.shippedDay).toBe(job.shippedDay);
      expect(r.againstPromise).toBe(job.shippedDay! - job.promiseDay);
      expect(r.started).toBe(job.quantity + (job.remadeParts ?? 0));
      expect(r.ordered).toBe(job.quantity);
      expect(r.shipped).toBe(job.shippedQuantity ?? job.quantity);
      expect(r.customer).toBe(v.customers.find(c => c.id === job.customer)!.name);
      // The invoice is for the parts that shipped, less any the customer has reported defective.
      const billed = (r.shipped - r.escapes) * job.pricePerPart;
      if (billed > 0) expect(r.amount).toBe(billed);
      if (job.status === 'paid') expect(r).toMatchObject({ paid: true, dueDay: null });
      else if (billed > 0) expect(r).toMatchObject({ paid: false, dueDay: job.shippedDay! + 30 });
    }
  });

  it('counts jobs on or before the promise and after it', () => {
    const g = started();
    play(g, 8 * TICKS_PER_WEEK, TICKS_PER_WEEK, () => {});
    const rows = recordRows(g.view());
    const t = recordTotals(rows);
    expect(t.shipped).toBe(rows.length);
    expect(t.onTime + t.late).toBe(t.shipped);
    expect(t.onTime).toBe(rows.filter(r => r.againstPromise <= 0).length);
    expect(rows.some(r => r.paid)).toBe(true);
  });

  it('says scrap is not known while the sim reports none, and counts it once it does', () => {
    const g = started();
    play(g, 6 * TICKS_PER_WEEK, TICKS_PER_WEEK, () => {});
    const played = g.view();
    // A view from a sim that reports no scrap: the field is absent.
    const v: ShopView = { ...played, jobs: played.jobs.map(({ scrappedParts: _none, ...j }) => j) };
    const rows = recordRows(v);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(r => r.scrapped === null)).toBe(true);
    expect(recordTotals(rows)).toMatchObject({ scrapped: null, started: 0 });
    // The contract's field, filled.
    const withScrap: ShopView = { ...v, jobs: v.jobs.map(j => (j.shippedDay === undefined ? j : { ...j, scrappedParts: 2 })) };
    const rows2 = recordRows(withScrap);
    expect(rows2.every(r => r.scrapped === 2)).toBe(true);
    expect(recordTotals(rows2)).toMatchObject({ scrapped: 2 * rows2.length, started: rows2.reduce((a, r) => a + r.started, 0) });
  });

  it('says what shipped short, what was reworked and what the customer reported', () => {
    const g = started();
    play(g, 5 * TICKS_PER_WEEK, 24, () => {});
    const v = g.view();
    const first = v.jobs.find(j => j.shippedDay !== undefined)!;
    const marked: ShopView = { ...v, jobs: v.jobs.map(j => (j.id === first.id ? { ...j, shippedQuantity: j.quantity - 3, scrappedParts: 4, remadeParts: 1, reworkedParts: 2, escapesReported: 1 } : j)) };
    const row = recordRows(marked).find(r => r.job.id === first.id)!;
    expect(row).toMatchObject({ ordered: first.quantity, shipped: first.quantity - 3, started: first.quantity + 1, scrapped: 4, reworked: 2, escapes: 1 });
    const all = recordRows(marked);
    expect(recordTotals(all)).toMatchObject({ shortJobs: all.filter(r => r.shipped < r.ordered).length, escapes: all.reduce((n, r) => n + r.escapes, 0) });
    expect(recordTotals(all).shortJobs).toBeGreaterThanOrEqual(1);
    expect(recordTotals(all).escapes).toBeGreaterThanOrEqual(1);
  });
});

describe('words', () => {
  it('cuts a step name to its first phrase', () => {
    expect(shortStep('stress relief on plate')).toBe('stress relief');
    expect(shortStep('support removal and hand finish')).toBe('support removal');
    expect(shortStep('print')).toBe('print');
    expect(shortStep('saw off plate')).toBe('saw off plate');
  });

  it('says a ship day against its promise in days', () => {
    expect(againstText(0)).toBe('on the day');
    expect(againstText(-1)).toBe('1 day ahead');
    expect(againstText(-6)).toBe('6 days ahead');
    expect(againstText(3)).toBe('3 days after');
  });
});
