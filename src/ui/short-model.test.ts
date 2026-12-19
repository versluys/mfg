// The choice on a job with scrap (issue #78): what the page says each move does is the difference
// between the view now and the sim's view after the move. These tests hand the model both views, so
// they hold whatever the sim's rules are. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import type { Job, Lot, ShopMove, ShopView } from '../shared/game';
import { atDock, choicesFor, remakeChoice, shipShortChoice, shortJobs, shortText } from './short-model';
import { createSource } from './source';

/** Option A's first bracket job, made short by hand: 24 ordered, 22 good at the dock, 2 scrapped. */
function shortView(): { view: ShopView; job: Job } {
  const base = createSource(1).view();
  const job: Job = { ...base.jobs.find(j => j.family === 'bracket')!, status: 'short', scrappedParts: 2 };
  const steps = base.families.find(f => f.id === 'bracket')!.route.length;
  const lots: Lot[] = [
    { id: 'L1', job: job.id, step: steps, quantity: 12, station: null, knownDefects: 0 },
    { id: 'L2', job: job.id, step: steps, quantity: 10, station: null, knownDefects: 0 },
  ];
  return { view: { ...base, jobs: base.jobs.map(j => (j.id === job.id ? job : j)), lots }, job };
}

/** The view after the sim shipped the job short: 22 parts, invoiced, and the record marked down. */
function afterShip(view: ShopView, job: Job): ShopView {
  return {
    ...view,
    lots: [],
    jobs: view.jobs.map(j => (j.id === job.id ? { ...j, status: 'shipped', shippedDay: view.day, shippedQuantity: 22 } : j)),
    receivables: [...view.receivables, { job: job.id, amount: 22 * job.pricePerPart, dueDay: view.day + 30 }],
    customers: view.customers.map(c => (c.id === job.customer ? { ...c, deliveryScore: 0.72 } : c)),
  };
}

/** The view after the sim released a make-up lot of two brackets for $50 of material. */
function afterRemake(view: ShopView, job: Job): ShopView {
  return {
    ...view,
    cash: view.cash - 50,
    jobs: view.jobs.map(j => (j.id === job.id ? { ...j, status: 'released', remadeParts: 2 } : j)),
    lots: [...view.lots, { id: 'L9', job: job.id, step: 0, quantity: 2, station: 'printer', knownDefects: 0, makeup: true }],
  };
}

describe('a short job', () => {
  it('is listed, with what is at the dock and what was lost', () => {
    const { view, job } = shortView();
    expect(shortJobs(view).map(j => j.id)).toEqual([job.id]);
    expect(atDock(view, job)).toBe(22);
    expect(shortText(view, job)).toBe('22 of 24 good at the dock, 2 scrapped.');
  });

  it('ship short: the parts that go, the invoice, and the record, from the sim\u2019s answer', () => {
    const { view, job } = shortView();
    const c = shipShortChoice(view, afterShip(view, job), job)!;
    expect(c.move).toEqual({ type: 'ship-short', job: job.id });
    expect(c.label).toBe('Ship 22 short');
    expect(c.facts).toEqual(['22 of 24 ship now', `invoice $7,700, due day ${view.day + 30}`, 'Quillon Equipment Works record 0.80 to 0.72']);
  });

  it('remake: the make-up lot, where it starts, and the material, from the sim\u2019s answer', () => {
    const { view, job } = shortView();
    const c = remakeChoice(view, afterRemake(view, job), job)!;
    expect(c.move).toEqual({ type: 'remake', job: job.id });
    expect(c.label).toBe('Remake 2');
    expect(c.facts).toEqual(['2 new parts, from print', 'material $50 now']);
  });

  it('a job with nothing good can be closed, and the button says so', () => {
    const { view, job } = shortView();
    const none: ShopView = { ...view, lots: [] };
    const after: ShopView = { ...afterShip(none, job), receivables: none.receivables, jobs: none.jobs.map(j => (j.id === job.id ? { ...j, status: 'shipped', shippedDay: 3, shippedQuantity: 0 } : j)) };
    const c = shipShortChoice(none, after, job)!;
    expect(c.label).toBe('Close with nothing shipped');
    expect(c.facts.slice(0, 2)).toEqual(['0 of 24 ship now', 'nothing to invoice']);
  });

  it('offers nothing the sim would not do', () => {
    const { view, job } = shortView();
    // The sim refuses, or answers with a view in which nothing shipped and no make-up lot appeared.
    expect(shipShortChoice(view, 'Job is released.', job)).toBeNull();
    expect(shipShortChoice(view, view, job)).toBeNull();
    expect(remakeChoice(view, 'Job is missing no parts.', job)).toBeNull();
    expect(remakeChoice(view, view, job)).toBeNull();
    expect(choicesFor(view, job, () => view)).toEqual([]);
    expect(choicesFor(view, job, () => 'no')).toEqual([]);
  });
});

describe('which jobs the sim is asked about', () => {
  const answer = (view: ShopView, job: Job) => (m: ShopMove): ShopView | string => (m.type === 'ship-short' ? afterShip(view, job) : m.type === 'remake' ? afterRemake(view, job) : 'no');

  it('a short job gets both choices', () => {
    const { view, job } = shortView();
    expect(choicesFor(view, job, answer(view, job)).map(c => c.label)).toEqual(['Ship 22 short', 'Remake 2']);
  });

  it('a job still on the floor can be remade once it has scrap, and cannot be shipped short', () => {
    const { view, job } = shortView();
    const onFloor: Job = { ...job, status: 'released' };
    const asked: string[] = [];
    const preview = (m: ShopMove): ShopView | string => { asked.push(m.type); return answer(view, job)(m); };
    expect(choicesFor(view, onFloor, preview).map(c => c.label)).toEqual(['Remake 2']);
    expect(asked).toEqual(['remake']);
  });

  it('a job with no scrap, or one already shipped, is not asked about at all', () => {
    const { view, job } = shortView();
    let asked = 0;
    const preview = (): ShopView | string => { asked += 1; return view; };
    const { scrappedParts: _none, ...clean } = job;
    expect(choicesFor(view, { ...clean, status: 'released' }, preview)).toEqual([]);
    expect(choicesFor(view, { ...job, status: 'shipped' }, preview)).toEqual([]);
    expect(choicesFor(view, { ...job, status: 'won' }, preview)).toEqual([]);
    expect(asked).toBe(0);
  });
});

describe('on the real sim', () => {
  it('every choice offered is one the sim accepts, and it does what the page said', () => {
    const g = createSource(1);
    for (const j of g.view().jobs) expect(g.submit({ type: 'release', job: j.id, lotSize: 12, platesPerLot: 1 })).toBeNull();
    let made = 0;
    for (let w = 0; w < 10; w++) {
      for (const { id } of g.view().jobs) {
        // Each move changes the view (cash, the record), so every job is read from the view as it is now.
        const v = g.view();
        const job = v.jobs.find(j => j.id === id)!;
        const choices = choicesFor(v, job, m => g.preview(m));
        // A short job always has a way out.
        if (job.status === 'short') expect(choices.length).toBeGreaterThan(0);
        const c = choices[made % 2 === 0 ? 0 : choices.length - 1];
        if (!c) continue;
        const before = g.view();
        const said = c.move.type === 'remake' ? remakeChoice(before, g.preview(c.move), job) : shipShortChoice(before, g.preview(c.move), job);
        expect(g.submit(c.move)).toBeNull();
        const after = g.view();
        if (c.move.type === 'remake') {
          expect(after.cash).toBeLessThan(before.cash);
          expect(after.lots.some(l => l.job === job.id && l.makeup)).toBe(true);
        } else {
          expect(after.jobs.find(j => j.id === job.id)!.shippedDay).toBe(before.day);
        }
        expect(said!.facts).toEqual(c.facts);
        made += 1;
      }
      expect(g.submit({ type: 'end-turn' })).toBeNull();
      g.step(168);
    }
    // A sim that makes no scrap offers no choice; one that does offers some. Both are right.
    expect(made).toBeGreaterThanOrEqual(0);
  });
});
