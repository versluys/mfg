// Yield as a flow (design 4; truths 1, 3 and 5; issue #5) and the player's choice on a short job
// (Eric, Dec 18). Owned by the Sim agent. Rates of 0 and 1 are test values that make a rule certain.
import { describe, expect, it } from 'vitest';
import { optionA } from '../../src/data/index';
import type { RouteStep, ShopMove, Station } from '../../src/shared/game';
import { MoveError, applyMove, buildView, createGame, defectRate, hashState, hiddenIn, missingParts, replay, runToReview, step, type SimState } from '../../src/sim/index';
import { splitHidden } from '../../src/sim/yield';
import { cashRules, cashShop, miniShop, stepAt, yieldRules, yieldShop } from './fixture';

const go = (s: SimState): SimState => applyMove(s, { type: 'end-turn' });
const release = (s: SimState, job: string, lotSize: number): SimState => applyMove(s, { type: 'release', job, lotSize });
/** Start a yield shop with its jobs released in lots of `lotSize` and the clock running. */
function start(shop = yieldShop(), rules = yieldRules(), lotSize = 100, seed = 1): SimState {
  let s = createGame(shop, seed, rules);
  for (const j of s.jobs) s = release(s, j.id, lotSize);
  return go(s);
}
const job = (s: SimState, id = 'Y1') => s.jobs.find(j => j.id === id)!;
const said = (s: SimState, re: RegExp): string[] => s.flow.events.filter(e => re.test(e));
const refused = (s: SimState, move: ShopMove, why: RegExp): void => {
  const before = hashState(s);
  expect(() => applyMove(s, move)).toThrow(MoveError);
  expect(() => applyMove(s, move)).toThrow(why);
  expect(hashState(s)).toBe(before);
};
// One lot of 8: the mill works Monday 08:00 to 16:00, the bench Tuesday, inspection Wednesday 08:00 to 12:00.
const MILL_DONE = 16, BENCH_DONE = 40, INSPECT_START = 56, INSPECTED = 60;
const weeks = (s: SimState, n: number): SimState => {
  for (let i = 0; i < n; i++) s = runToReview(s.phase === 'running' ? s : go(s));
  return s;
};

describe('a shop whose steps make no defects', () => {
  it('draws nothing and ships as it always did', () => {
    const s = step(start(), INSPECTED);
    expect(s.rngState).toBe(1);
    expect(job(s)).toMatchObject({ status: 'shipped', shippedQuantity: 8, shippedDay: 2 });
    expect(job(s).scrappedParts).toBeUndefined();
    expect(buildView(s).yield).toEqual([{ family: 'part', started: 8, scrapped: 0, reworked: 0, shipped: 8, escapesReported: 0 }]);
  });
});

describe('defects are made at a step and hidden until inspection', () => {
  it('a step that always fails makes every part defective, and nobody knows until inspection', () => {
    let s = step(start(yieldShop({ millDefect: 1 })), MILL_DONE);
    const lot = s.lots[0]!;
    expect(hiddenIn(s, lot.id)).toBe(8);
    expect(s.hiddenDefects[lot.id]).toBe(8);
    // The player's view: eight parts on their way to the bench, nothing scrapped, nothing known.
    let v = buildView(s);
    expect(v.lots[0]).toMatchObject({ quantity: 8, knownDefects: 0, station: 'bench' });
    expect(v.jobs[0]!.scrappedParts).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain('hidden');
    s = step(s, BENCH_DONE - MILL_DONE);
    expect(buildView(s).lots[0]).toMatchObject({ quantity: 8, station: 'inspect' });
    // Inspection finds them all (catch rate 1 here): scrap. The bench hours on them were spent for nothing.
    s = step(s, INSPECTED - BENCH_DONE);
    v = buildView(s);
    expect(v.lots).toEqual([]);
    expect(v.jobs[0]).toMatchObject({ status: 'short', scrappedParts: 8 });
    expect(said(s, /^Inspection of L1/)).toEqual(['Inspection of L1, Y1: looked at 8 of 8 Part parts. 8 scrapped (made at machining). 0 passed.']);
    expect(v.yield).toEqual([{ family: 'part', started: 8, scrapped: 8, reworked: 0, shipped: 0, escapesReported: 0 }]);
  });

  it('a part carries at most one defect: a later step draws only for the good ones', () => {
    const s = step(start(yieldShop({ millDefect: 1, benchDefect: 1 })), BENCH_DONE);
    expect(s.flow.hidden[s.lots[0]!.id]).toEqual({ 0: 8 });
  });
});

describe('the defect rate moves with load and changeovers (truth 5)', () => {
  const stepWith = (base: number): RouteStep => stepAt('mill', 1, { baseDefectRate: base });
  const mill = (s: SimState): Station => s.stations[0]!;

  it('is the base rate at an idle station, more at a loaded one, more again after a changeover', () => {
    const s = createGame(yieldShop(), 1, yieldRules({ defectLoadRise: 1, changeoverDefectFactor: 1.5 }));
    expect(defectRate(s, stepWith(0.1), mill(s), false)).toBeCloseTo(0.1, 9);
    s.flow.lastAvailable.mill = 40;
    s.flow.lastWorked.mill = 20;
    expect(defectRate(s, stepWith(0.1), mill(s), false)).toBeCloseTo(0.15, 9);
    s.flow.lastWorked.mill = 40;
    expect(defectRate(s, stepWith(0.1), mill(s), false)).toBeCloseTo(0.2, 9);
    expect(defectRate(s, stepWith(0.1), mill(s), true)).toBeCloseTo(0.3, 9);
    // An outside process has no load the shop can know.
    expect(defectRate(s, stepWith(0.1), null, false)).toBeCloseTo(0.1, 9);
  });

  it('is never certain unless the step itself always fails, and is zero for a step that makes none', () => {
    const s = createGame(yieldShop(), 1, yieldRules({ defectLoadRise: 10, changeoverDefectFactor: 10 }));
    s.flow.lastAvailable.mill = 40;
    s.flow.lastWorked.mill = 40;
    expect(defectRate(s, stepWith(0.5), mill(s), true)).toBe(0.95);
    expect(defectRate(s, stepWith(1), mill(s), false)).toBe(1);
    expect(defectRate(s, stepWith(0), mill(s), true)).toBe(0);
  });

  it('the first lot after a changeover is marked, and the next of the same family is not', () => {
    let s = createGame(yieldShop({ jobs: [{ quantity: 4 }, { quantity: 4 }] }), 1, yieldRules());
    s = go(release(release(s, 'Y1', 4), 'Y2', 4));
    s = step(s, 9);
    expect(s.flow.active.mill).toMatchObject({ lots: ['L1'], changeover: true });
    s = step(s, 4);
    expect(s.flow.active.mill).toMatchObject({ lots: ['L2'], changeover: false });
  });

  it('a busier week scraps more: the same step, the same seeds, idle against flat out', () => {
    const scrapAt = (worked: number): number => {
      let total = 0;
      for (let seed = 1; seed <= 40; seed++) {
        let s = createGame(yieldShop({ millDefect: 0.1, jobs: [{ quantity: 40 }] }), seed, yieldRules({ defectLoadRise: 1 }));
        s.flow.lastAvailable.mill = 40;
        s.flow.lastWorked.mill = worked;
        s = runToReview(go(release(s, 'Y1', 40)));
        total += hiddenIn(s, s.lots[0]!.id);
      }
      return total;
    };
    const idle = scrapAt(0), flatOut = scrapAt(40);
    // 1,600 parts at 10% and at 20%.
    expect(idle).toBeGreaterThan(120);
    expect(idle).toBeLessThan(200);
    expect(flatOut).toBeGreaterThan(idle * 1.6);
  });
});

describe('inspection (truth 3)', () => {
  it('looks at the share of parts the player sets, in whole parts, and takes that share of the hours', () => {
    let s = createGame(yieldShop(), 1, yieldRules());
    s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0.5 });
    s = step(go(release(s, 'Y1', 8)), INSPECT_START + 1);
    expect(s.flow.active.inspect).toMatchObject({ inspected: 4, hoursLeft: 1 });
    s = step(s, 1);
    expect(job(s).status).toBe('shipped');
    // Two hours of inspection, not four.
    expect(s.flow.weekWorked.inspect).toBe(2);
  });

  it('at zero sampling a lot passes with no hours, nothing is found, and every defect ships', () => {
    let s = createGame(yieldShop({ millDefect: 1 }), 1, yieldRules());
    s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0 });
    // It still waits for the inspector to be in on Wednesday morning, and then goes straight through.
    s = step(go(release(s, 'Y1', 8)), INSPECT_START);
    expect(job(s).status).toBe('released');
    s = step(s, 1);
    expect(job(s)).toMatchObject({ status: 'shipped', shippedQuantity: 8 });
    expect(s.flow.weekWorked.inspect ?? 0).toBe(0);
    expect(s.hiddenEscapes.Y1).toBe(8);
    expect(job(s).scrappedParts).toBeUndefined();
  });

  it('with half the parts looked at and a sure eye, about half the defects are found', () => {
    let found = 0;
    for (let seed = 1; seed <= 40; seed++) {
      let s = createGame(yieldShop({ millDefect: 1, jobs: [{ quantity: 40 }] }), seed, yieldRules());
      s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0.5 });
      s = weeks(go(release(s, 'Y1', 40)), 3);
      found += job(s).scrappedParts ?? 0;
    }
    expect(found).toBeGreaterThan(700);
    expect(found).toBeLessThan(900);
  });

  it('a catch rate below 1 lets some defects through even when every part is looked at', () => {
    let scrapped = 0, shippedBad = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let s = start(yieldShop({ millDefect: 1, catchRate: 0.8, jobs: [{ quantity: 40 }] }), yieldRules(), 40, seed);
      s = weeks(s, 3);
      expect(job(s).status).toBe('short');
      s = applyMove(s, { type: 'ship-short', job: 'Y1' });
      scrapped += job(s).scrappedParts ?? 0;
      shippedBad += s.hiddenEscapes.Y1 ?? 0;
    }
    expect(scrapped + shippedBad).toBe(1200);
    expect(shippedBad).toBeGreaterThan(180);
    expect(shippedBad).toBeLessThan(300);
  });
});

describe('rework', () => {
  it('goes back to the step that can fix it as its own lot, then straight to inspection again', () => {
    // Every part picks up a bench defect, and so does every reworked part: the loop never ends, which
    // makes each pass easy to count.
    let s = step(start(yieldShop({ benchDefect: 1 })), INSPECTED);
    expect(said(s, /^Inspection of L1/)).toEqual(['Inspection of L1, Y1: looked at 8 of 8 Part parts. 8 back to hand finish as L2 for rework (made at hand finish). 0 passed.']);
    expect(buildView(s).lots).toEqual([{ id: 'L2', job: 'Y1', step: 1, quantity: 8, station: 'bench', knownDefects: 8, inWork: false, rework: true }]);
    expect(job(s)).toMatchObject({ status: 'released', reworkedParts: 8 });
    expect(job(s).scrappedParts).toBeUndefined();
    s = runToReview(s);
    // Rework used the bench again and never the mill: 8 h there, however many times the lot went round.
    expect(s.flow.lastWorked.mill).toBe(8);
    expect(s.flow.lastWorked.bench).toBe(24);
    // Found twice by Thursday; the third pass is at inspection on Monday.
    expect(job(s).reworkedParts).toBe(16);
    expect(s.lots.every(l => l.rework === true && l.quantity === 8)).toBe(true);
    expect(missingParts(s, 'Y1')).toBe(0);
    refused(s, { type: 'remake', job: 'Y1' }, /missing no parts/);
  });

  it('a reworked lot that passes is ordinary parts again and the job ships whole', () => {
    // The bench fails every part on the first pass. Sampling drops to zero before the rework lot
    // comes back, so it passes unseen: the job ships with all eight.
    let s = step(start(yieldShop({ benchDefect: 1 })), INSPECTED);
    s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0 });
    s = runToReview(s);
    expect(job(s)).toMatchObject({ status: 'shipped', shippedQuantity: 8, reworkedParts: 8 });
    expect(s.flow.reworkReturn).toEqual({});
  });

  it('counts in the forward load only the steps a rework lot will run', () => {
    const s = step(start(yieldShop({ benchDefect: 1 })), INSPECTED);
    const loads = Object.fromEntries(buildView(s).loads.map(l => [l.station, l.forwardHours]));
    // Eight parts back at the bench (8 h), then inspection again (4 h). Nothing for the mill.
    expect(loads).toEqual({ mill: 0, bench: 8, inspect: 4 });
  });
});

describe('a job left short by scrap waits for the player (Eric, Dec 18)', () => {
  // Two lots of four. The mill ruins every part; inspection finds them all.
  const short = (): SimState => runToReview(start(yieldShop({ millDefect: 1, jobs: [{ quantity: 8, promiseDay: 20 }] }), yieldRules(), 4));

  it('never ships short by itself', () => {
    let s = short();
    expect(job(s)).toMatchObject({ status: 'short', scrappedParts: 8 });
    expect(said(s, /is short/)).toEqual(['Y1 is short: 0 of 8 Part parts are good and at the dock, 8 scrapped. It waits to be shipped short or remade.']);
    for (let w = 0; w < 3; w++) s = runToReview(go(s));
    expect(job(s).status).toBe('short');
    expect(s.receivables).toEqual([]);
  });

  it('ship short: the good parts go, the invoice is for those, and the record takes it like a late one', () => {
    // Half the parts are good: the first lot is ruined, then sampling goes to zero and the second passes.
    let s = start(yieldShop({ millDefect: 1, jobs: [{ quantity: 8, promiseDay: 20 }] }), yieldRules(), 4);
    s = step(s, 34);
    expect(job(s).scrappedParts).toBe(4);
    s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0 });
    s = runToReview(s);
    expect(job(s).status).toBe('short');
    refused(createGame(yieldShop(), 1, yieldRules()), { type: 'ship-short', job: 'Y1' }, /only a job that is short/);
    s = applyMove(s, { type: 'ship-short', job: 'Y1' });
    expect(job(s)).toMatchObject({ status: 'shipped', shippedQuantity: 4, shippedDay: 7 });
    expect(s.receivables).toEqual([{ job: 'Y1', amount: 400, dueDay: 37 }]);
    expect(said(s, /^Shipped/)).toEqual(['Shipped Y1 short on day 7, 13 days ahead of the promised day 20: 4 of the 8 Part parts ordered to Client. Invoice $400, due day 37.']);
    // On time and still against the record: 0.80 over ten, one of them now a miss.
    expect(s.customers[0]!.deliveryScore).toBe(0.72);
    expect(s.lots).toEqual([]);
    refused(s, { type: 'ship-short', job: 'Y1' }, /Y1 is shipped/);
    refused(s, { type: 'remake', job: 'Y1' }, /Y1 is shipped/);
  });

  it('a job with nothing good can still be closed: nothing ships and nothing is invoiced', () => {
    const s = applyMove(short(), { type: 'ship-short', job: 'Y1' });
    expect(job(s)).toMatchObject({ status: 'shipped', shippedQuantity: 0 });
    expect(s.receivables).toEqual([]);
    expect(said(s, /^Shipped/)[0]).toMatch(/0 of the 8 Part parts ordered to Client\. Nothing to invoice\.$/);
  });

  it('remake: a make-up lot for the missing parts, material bought again, and the job is back on the floor', () => {
    const before = short();
    const s = applyMove(before, { type: 'remake', job: 'Y1' });
    expect(s.cash).toBe(before.cash - 80);
    expect(s.ledger.at(-1)).toEqual({ turn: 2, kind: 'material', amount: -80, job: 'Y1', note: 'Make-up lot' });
    expect(job(s)).toMatchObject({ status: 'released', remadeParts: 8, scrappedParts: 8 });
    expect(buildView(s).lots).toEqual([{ id: 'L3', job: 'Y1', step: 0, quantity: 8, station: 'mill', knownDefects: 0, inWork: false, makeup: true }]);
    expect(s.flow.events.at(-1)).toBe('Remake for Y1: 8 Part parts released as L3, material $80.');
    expect(buildView(s).yield![0]).toMatchObject({ started: 16, scrapped: 8 });
    refused(s, { type: 'remake', job: 'Y1' }, /missing no parts/);
  });

  it('a make-up lot can scrap too, and a clean one ships the job whole', () => {
    // Still a mill that ruins everything: the make-up lot goes the same way and the job is short again.
    let s = runToReview(go(applyMove(short(), { type: 'remake', job: 'Y1' })));
    expect(job(s)).toMatchObject({ status: 'short', scrappedParts: 16, remadeParts: 8 });
    // Remake again and stop inspecting: the parts pass unseen and the job ships all eight.
    s = applyMove(applyMove(s, { type: 'remake', job: 'Y1' }), { type: 'set-sampling', station: 'inspect', share: 0 });
    s = runToReview(go(s));
    expect(job(s)).toMatchObject({ status: 'shipped', shippedQuantity: 8, remadeParts: 16 });
    expect(s.hiddenEscapes.Y1).toBe(8);
  });

  it('remake is allowed as soon as scrap is known, before the rest of the job is done', () => {
    let s = start(yieldShop({ millDefect: 1 }), yieldRules(), 4);
    s = step(s, 34);
    expect(job(s)).toMatchObject({ status: 'released', scrappedParts: 4 });
    expect(missingParts(s, 'Y1')).toBe(4);
    s = applyMove(s, { type: 'remake', job: 'Y1' });
    expect(s.lots.map(l => [l.id, l.quantity, l.makeup === true])).toEqual([['L2', 4, false], ['L3', 4, true]]);
    expect(job(s).status).toBe('released');
    refused(createGame(yieldShop(), 1, yieldRules()), { type: 'remake', job: 'Y1' }, /Y1 is won/);
    refused(s, { type: 'remake', job: 'nope' }, /No job nope/);
  });
});

describe('escapes: the customer reports what inspection missed', () => {
  /** Eight parts, every one ruined at the mill, shipped unseen on day 2. */
  const shipped = (rules = yieldRules()): SimState => {
    let s = createGame(yieldShop({ millDefect: 1, jobs: [{ quantity: 8, promiseDay: 5 }] }), 1, rules);
    s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0 });
    return runToReview(go(release(s, 'Y1', 8)));
  };

  it('ships on time and looks good until the report', () => {
    const s = shipped();
    expect(job(s)).toMatchObject({ status: 'shipped', shippedDay: 2 });
    expect(s.customers[0]!.deliveryScore).toBe(0.82);
    expect(buildView(s).jobs[0]!.escapesReported).toBeUndefined();
    expect(buildView(s).yield![0]).toMatchObject({ shipped: 8, escapesReported: 0 });
    expect(JSON.stringify(buildView(s))).not.toContain('scape":8');
  });

  it('ten days after delivery each bad part is credited off the unpaid invoice and the delivery turns bad', () => {
    let s = shipped();
    expect(s.receivables).toEqual([{ job: 'Y1', amount: 800, dueDay: 32 }]);
    s = step(go(s), 4 * 24);
    expect(said(s, /reports/)).toEqual([]);
    s = step(s, 24);
    expect(said(s, /reports/)).toEqual(['Day 12: Client reports 8 defective parts in Y1, shipped day 2. $800 comes off the invoice, now $0.']);
    expect(job(s).escapesReported).toBe(8);
    expect(s.receivables).toEqual([]);
    expect(s.hiddenEscapes).toEqual({});
    expect(s.customers[0]!.deliveryScore).toBe(0.72);
    expect(buildView(s).yield![0]).toMatchObject({ shipped: 8, escapesReported: 8 });
    // Nothing was ever collected, so nothing is refunded.
    expect(s.ledger.filter(e => e.kind === 'credit' || e.kind === 'receipt')).toEqual([]);
  });

  it('an invoice already paid is refunded, as a credit in the ledger', () => {
    let s = shipped(yieldRules({ paymentTermsDays: 5 }));
    s = runToReview(go(s));
    expect(s.ledger.filter(e => e.kind === 'receipt' || e.kind === 'credit').map(e => [e.kind, e.amount, e.note])).toEqual([
      ['receipt', 800, undefined],
      ['credit', -800, '8 defective parts returned'],
    ]);
    expect(said(s, /reports/)[0]).toMatch(/\$800 refunded\.$/);
    expect(s.cash).toBe(10_000 - 80);
  });

  it('a customer whose profile says so places no next order, and no draw is made for it', () => {
    const profile = { customer: 'C1', family: 'part', firstOfferTurn: 0, everyTurns: 1, quantity: 8, quantityRange: [8, 8] as [number, number], needAfterDays: 30, openTurns: 1, maxPricePerPart: 100, priceSensitivity: 0, escapeCostsNextOrder: true };
    let s = shipped(yieldRules({ customerProfiles: [profile] }));
    const before = s.rngState;
    // Reported on day 12, in week 2. The order due at that week's end is not placed.
    s = runToReview(go(s));
    expect(said(s, /no order/)).toEqual(['Client places no order this time, after the defective parts it reported.']);
    expect(s.offers.filter(o => o.expiresTurn >= s.turn)).toEqual([]);
    expect(s.rngState).toBe(before);
    // The order after that comes as usual.
    s = runToReview(go(s));
    expect(s.offers).toHaveLength(1);
  });
});

describe('splitting a lot shares its hidden defects', () => {
  it('in proportion, losing none and never more than the parts on either side', () => {
    for (const [quantity, hidden, moved] of [[12, 5, 6], [12, 12, 5], [7, 3, 1], [10, 1, 9], [9, 4, 3]] as const) {
      const s = createGame(yieldShop(), 1, yieldRules());
      const from = { id: 'A', job: 'Y1', step: 1, quantity, station: null, knownDefects: 0 };
      const to = { ...from, id: 'B', quantity: moved };
      s.flow.hidden.A = { 0: hidden };
      splitHidden(s, from, to, moved);
      const a = hiddenIn(s, 'A'), b = hiddenIn(s, 'B');
      expect(a + b).toBe(hidden);
      expect(b).toBe(Math.floor((hidden * moved) / quantity));
      expect(a).toBeLessThanOrEqual(quantity - moved);
      expect(s.hiddenDefects.A ?? 0).toBe(a);
      expect(s.hiddenDefects.B ?? 0).toBe(b);
    }
  });
});

describe('with scrap on, the books still balance and the game still replays', () => {
  /** Option A, the opening book released in week 1, short jobs remade or shipped short week by week. */
  function play(seed: number, choice: 'remake' | 'ship-short', chunk: number): SimState {
    let s = createGame(optionA, seed);
    for (const j of s.jobs) s = applyMove(s, { type: 'release', job: j.id, lotSize: 12, platesPerLot: 1 });
    for (let w = 0; w < 10; w++) {
      for (const j of s.jobs.filter(x => x.status === 'short')) s = applyMove(s, { type: choice, job: j.id });
      s = go(s);
      while (s.phase === 'running') s = step(s, chunk);
    }
    return s;
  }

  it('every part released is shipped, scrapped or still on the floor', () => {
    for (const seed of [1, 2, 3]) {
      for (const choice of ['remake', 'ship-short'] as const) {
        const s = play(seed, choice, 168);
        for (const j of s.jobs.filter(x => x.status !== 'won')) {
          const onFloor = s.lots.filter(l => l.job === j.id).reduce((n, l) => n + l.quantity, 0);
          expect(j.quantity + (j.remadeParts ?? 0), `${seed} ${choice} ${j.id}`).toBe((j.shippedQuantity ?? 0) + (j.scrappedParts ?? 0) + onFloor);
          if (j.shippedQuantity !== undefined && choice === 'remake') expect(j.shippedQuantity).toBe(j.quantity);
        }
        for (const l of s.lots) expect(hiddenIn(s, l.id)).toBeLessThanOrEqual(l.quantity);
        for (const y of buildView(s).yield!) {
          const jobs = s.jobs.filter(j => j.family === y.family && j.status !== 'won');
          expect(y.started).toBe(jobs.reduce((n, j) => n + j.quantity + (j.remadeParts ?? 0), 0));
          expect(y.scrapped).toBe(jobs.reduce((n, j) => n + (j.scrappedParts ?? 0), 0));
          expect(y.shipped).toBe(jobs.reduce((n, j) => n + (j.shippedQuantity ?? 0), 0));
        }
        expect(s.cash).toBe(optionA.cash + s.ledger.reduce((n, e) => n + e.amount, 0));
      }
    }
  });

  it('scrap happens in the real starting shop: some parts are scrapped, some reworked, some escape', () => {
    const s = play(1, 'remake', 168);
    const total = (f: (y: { scrapped: number; reworked: number; escapesReported: number }) => number): number => buildView(s).yield!.reduce((n, y) => n + f(y), 0);
    expect(total(y => y.scrapped)).toBeGreaterThan(0);
    expect(total(y => y.reworked)).toBeGreaterThan(0);
    expect(total(y => y.escapesReported)).toBeGreaterThan(0);
  });

  it('the same seed and moves give the same scrap at any clock speed, and replay reproduces it', () => {
    const a = play(4, 'remake', 168), b = play(4, 'remake', 7);
    expect(hashState(b)).toBe(hashState(a));
    expect(b.jobs).toEqual(a.jobs);
    const again = replay(optionA, 4, a.moveLog, a.tick);
    expect(hashState(again)).toBe(hashState(a));
    expect(play(5, 'remake', 168).jobs).not.toEqual(a.jobs);
  });

  it('the older test shops, which make no defects, never draw for one', () => {
    let s = createGame(miniShop(2, 10), 9);
    for (const j of s.jobs) s = release(s, j.id, 10);
    s = runToReview(runToReview(go(s)));
    expect(s.rngState).toBe(9);
    let c = createGame(cashShop(1), 3, cashRules());
    c = runToReview(go(release(c, c.jobs[0]!.id, 40)));
    expect(c.rngState).toBe(3);
  });
});
