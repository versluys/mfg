// The Board tab's model on the real sim with Option A (issue #91). Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK } from '../shared/game';
import { awardRows, barParts, partsText, processName, requestRows, sellingFacts } from './board-model';
import { weeklyHours } from './quote-math';
import { createSource, type GameSource } from './source';

function week(g: GameSource): void {
  for (const j of g.view().jobs) if (j.status === 'short') expect(g.submit({ type: 'ship-short', job: j.id })).toBeNull();
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  g.step(TICKS_PER_WEEK);
  expect(g.view().phase).toBe('week-review');
}

/** A game selling five hours a week, run until the first request is in reach. */
function withRequest(): GameSource {
  const g = createSource(1);
  expect(g.submit({ type: 'set-selling', hours: 5 })).toBeNull();
  for (let i = 0; i < 6 && (g.view().board ?? []).length === 0; i++) week(g);
  expect(g.view().board!.length).toBeGreaterThan(0);
  return g;
}

describe('selling and reach', () => {
  it('the owner\u2019s hours: none sold at the start, and each hour sold leaves one fewer at the owner\u2019s station', () => {
    const g = createSource(1);
    const inspection = g.view().stations.find(st => st.id === 'inspection')!;
    expect(sellingFacts(g.view())).toEqual({ hours: 0, max: 15, station: 'Inspection', left: 15, reach: 0.25 });
    expect(weeklyHours(g.view(), inspection)).toBe(15);
    expect(g.submit({ type: 'set-selling', hours: 5 })).toBeNull();
    expect(sellingFacts(g.view())).toMatchObject({ hours: 5, left: 10 });
    // The quote desk and the station table use the hours that are left.
    expect(weeklyHours(g.view(), inspection)).toBe(10);
    week(g);
    expect(sellingFacts(g.view())!.reach).toBeGreaterThan(0.25);
    // The sim worked the station for those hours and no more.
    expect(g.view().lastTurnEvents.some(e => /Inspection.*of 10\.0 h/.test(e))).toBe(true);
  });

  it('a view with no board has no selling facts, no requests and no awards', () => {
    const { board: _b, bids: _i, awards: _a, rivals: _r, selling: _s, deliveryScore: _d, ...bare } = createSource(1).view();
    expect(sellingFacts(bare)).toBeNull();
    expect(requestRows(bare)).toEqual([]);
    expect(awardRows(bare)).toEqual([]);
  });
});

describe('requests', () => {
  it('names the buyer and the parts, and carries the shop\u2019s sealed bid once it has one', () => {
    const g = withRequest();
    const row = requestRows(g.view())[0]!;
    expect(row.customer).toBe('Pellisade Controls');
    expect(row.business).toBe('Flow control maker');
    expect(row.parts).toBe(`${row.request.quantity} manifold blocks`);
    expect(row.bid).toBeUndefined();
    expect(g.submit({ type: 'bid', request: row.request.id, pricePerPart: 600, promiseDay: row.request.needDay })).toBeNull();
    expect(requestRows(g.view())[0]!.bid).toMatchObject({ pricePerPart: 600, promiseDay: row.request.needDay });
  });

  it('says when a request is at its last review for a bid, and lists the soonest to close first', () => {
    const g = withRequest();
    const first = requestRows(g.view())[0]!;
    expect(first.lastCall).toBe(first.request.closingTurn - g.view().turn <= 1);
    while (first.request.closingTurn - g.view().turn > 1) week(g);
    const rows = requestRows(g.view());
    expect(rows[0]!.request.id).toBe(first.request.id);
    expect(rows[0]!.lastCall).toBe(true);
    expect(rows.map(r => r.request.closingTurn)).toEqual([...rows.map(r => r.request.closingTurn)].sort((a, b) => a - b));
  });
});

describe('a bid as the buyer prices it', () => {
  it('the source prices a bid with the sim\u2019s rule, and the award notice later carries the same numbers', () => {
    const g = withRequest();
    const r = requestRows(g.view())[0]!.request;
    const priced = g.priceBid(r.id, 600, r.needDay + 3)!;
    expect(priced.bid).toBe(600 * r.quantity);
    expect(priced.daysLate).toBe(3);
    expect(priced.delayCost).toBe(3 * r.dailyCostOfDelay);
    expect(priced.evaluated).toBe(priced.bid + priced.delayCost + priced.riskMarkup);
    expect(g.priceBid('r-999', 600, r.needDay)).toBeNull();
    // Pricing sends nothing.
    expect(g.view().bids).toEqual([]);
    expect(g.submit({ type: 'bid', request: r.id, pricePerPart: 600, promiseDay: r.needDay + 3 })).toBeNull();
    const score = g.view().deliveryScore;
    while (g.view().turn < r.closingTurn) week(g);
    const award = awardRows(g.view()).find(a => a.award.request === r.id)!;
    // The record may have moved between the bid and the award; with the same record the numbers are the same.
    if (award.award.mine!.deliveryScore === score) expect(award.award.mine).toEqual(priced);
    expect(award.award.mine).toMatchObject({ bid: priced.bid, daysLate: 3, delayCost: priced.delayCost });
  });

  it('draws the three parts to one scale', () => {
    const e = { bid: 10_000, daysLate: 4, delayCost: 800, deliveryScore: 0.8, riskMarkup: 1_000, evaluated: 11_800 };
    expect(barParts(e).map(p => [p.key, p.amount])).toEqual([['bid', 10_000], ['late', 800], ['risk', 1_000]]);
    expect(barParts(e).reduce((a, p) => a + p.share, 0)).toBeCloseTo(1, 9);
    // Against a dearer bid's scale the same bid is a shorter bar.
    expect(barParts(e, 23_600).reduce((a, p) => a + p.share, 0)).toBeCloseTo(0.5, 9);
    // A bar is never drawn past its track.
    expect(barParts(e, 5_000).reduce((a, p) => a + p.share, 0)).toBeCloseTo(1, 9);
  });
});

describe('awards', () => {
  it('says who won, how the shop did, and sizes both bids of an award to one scale', () => {
    const g = withRequest();
    const mine = requestRows(g.view())[0]!.request;
    // A bid at cost price wins; every other request is left alone.
    expect(g.submit({ type: 'bid', request: mine.id, pricePerPart: 300, promiseDay: mine.needDay })).toBeNull();
    for (let i = 0; i < 6; i++) week(g);
    const rows = awardRows(g.view());
    const won = rows.find(a => a.award.request === mine.id)!;
    expect(won).toMatchObject({ outcome: 'won', winner: 'The shop', customer: 'Pellisade Controls', parts: partsText(g.view(), mine.family, mine.quantity) });
    expect(won.scale).toBe(won.award.mine!.evaluated);
    expect(g.view().jobs.some(j => j.id === mine.id)).toBe(true);
    const other = rows.find(a => a.outcome === 'nobid')!;
    expect(other.award.mine).toBeUndefined();
    expect(g.view().rivals!.map(r => r.name)).toContain(other.winner);
    expect(other.scale).toBe(other.award.winning!.evaluated);
  });

  it('a lost award shows both bids against the dearer one', () => {
    const g = withRequest();
    const r = requestRows(g.view())[0]!.request;
    expect(g.submit({ type: 'bid', request: r.id, pricePerPart: 5_000, promiseDay: r.needDay })).toBeNull();
    while (g.view().turn < r.closingTurn) week(g);
    const lost = awardRows(g.view()).find(a => a.award.request === r.id)!;
    expect(lost.outcome).toBe('lost');
    expect(lost.scale).toBe(lost.award.mine!.evaluated);
    expect(barParts(lost.award.winning!, lost.scale).reduce((a, p) => a + p.share, 0)).toBeLessThan(1);
  });
});

describe('words', () => {
  it('reads a process id as words', () => {
    expect(processName('stress-relief')).toBe('stress relief');
    expect(processName('saw')).toBe('saw');
  });
});
