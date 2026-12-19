// The board, first slice (Eric, Dec 18; design 5.2, 5.3 and 5.7; issue #90). Owned by the Sim agent.
// The test shop's other shop has nothing left to chance, so every award here can be worked out by hand.
import { describe, expect, it } from 'vitest';
import { optionA } from '../../src/data/index';
import type { ShopMove } from '../../src/shared/game';
import { MoveError, applyMove, buildView, createGame, evaluateBid, hashState, noRules, priceBid, replay, runToReview, step, weeklyCapacity, type SimState } from '../../src/sim/index';
import { boardRules, boardShop, buyerOf, cashRules, cashShop, rivalOf } from './fixture';

const go = (s: SimState): SimState => applyMove(s, { type: 'end-turn' });
const week = (s: SimState, n = 1): SimState => { for (let i = 0; i < n; i++) s = runToReview(go(s)); return s; };
const bid = (s: SimState, request: string, pricePerPart: number, promiseDay: number): SimState => applyMove(s, { type: 'bid', request, pricePerPart, promiseDay });
const said = (s: SimState, re: RegExp): string[] => s.flow.events.filter(e => re.test(e));
const refused = (s: SimState, move: ShopMove, why: RegExp): void => {
  const before = hashState(s);
  expect(() => applyMove(s, move)).toThrow(MoveError);
  expect(() => applyMove(s, move)).toThrow(why);
  expect(hashState(s)).toBe(before);
};
const start = (rules = boardRules()): SimState => createGame(boardShop(), 1, rules);
/** The first request, r-1, is awarded at the end of week 2, on day 14. */
const toAward = (s: SimState): SimState => week(s, 2);

describe('the award rule (design 5.2)', () => {
  it('prices the design\u2019s worked example: the dearer bid wins', () => {
    // Need date day 30, a late day costs $200. A bids $10,000 for day 30 with a record of 0.95.
    // B bids $9,400 for day 34 with a record of 0.80.
    const a = evaluateBid(10_000, 30, 30, 200, 0.95);
    const b = evaluateBid(9_400, 34, 30, 200, 0.8);
    expect(a).toEqual({ bid: 10_000, daysLate: 0, delayCost: 0, deliveryScore: 0.95, riskMarkup: 250, evaluated: 10_250 });
    expect(b).toEqual({ bid: 9_400, daysLate: 4, delayCost: 800, deliveryScore: 0.8, riskMarkup: 940, evaluated: 11_140 });
    expect(a.evaluated).toBeLessThan(b.evaluated);
  });

  it('charges nothing for a promise on or before the need date, and nothing for risk at a perfect record', () => {
    expect(evaluateBid(1_000, 20, 30, 200, 1)).toMatchObject({ daysLate: 0, delayCost: 0, riskMarkup: 0, evaluated: 1_000 });
    expect(evaluateBid(1_000, 31, 30, 200, 0)).toMatchObject({ daysLate: 1, delayCost: 200, riskMarkup: 500, evaluated: 1_700 });
  });
});

describe('a shop with no board', () => {
  it('has none: no board fields in the view, every company visible, and the board moves refused', () => {
    const s = createGame(cashShop(1), 1, cashRules());
    const v = buildView(s);
    expect(s.office.board).toBeUndefined();
    for (const key of ['board', 'bids', 'awards', 'rivals', 'selling', 'deliveryScore']) expect(key in v, key).toBe(false);
    refused(s, { type: 'bid', request: 'r-1', pricePerPart: 1, promiseDay: 1 }, /no board/);
    refused(s, { type: 'set-selling', hours: 1 }, /no board/);
    expect(createGame(boardShop(), 1, noRules()).office.board).toBeUndefined();
  });

  it('the board draws from its own stream: with one or without, the game\u2019s own draws are the same', () => {
    const profile = { customer: 'C1', family: 'widget', firstOfferTurn: 0, everyTurns: 1, quantity: 20, quantityRange: [10, 40] as [number, number], needAfterDays: 30, openTurns: 1, maxPricePerPart: 100, priceSensitivity: 0, escapeCostsNextOrder: false };
    const shop = { ...boardShop(), customers: [{ id: 'C1', name: 'Client', deliveryScore: 0.8 }] };
    const withBoard = week(createGame(shop, 7, boardRules({ profiles: [profile], rivals: [rivalOf({ otherWork: [0.1, 0.9] })] })), 4);
    const { board: _none, ...bare } = boardRules({ profiles: [profile] });
    const without = week(createGame(shop, 7, bare), 4);
    expect(withBoard.rngState).toBe(without.rngState);
    expect(withBoard.offers.map(o => o.quantity)).toEqual(without.offers.map(o => o.quantity));
    expect(withBoard.office.board!.rngState).not.toBe(createGame(shop, 7, boardRules()).office.board!.rngState);
  });
});

describe('requests', () => {
  it('a buyer in reach posts a request the shop can see, with what a late day costs and when bids close', () => {
    const s = start();
    const v = buildView(s);
    expect(v.board).toEqual([{ id: 'r-1', customer: 'B1', family: 'widget', quantity: 20, needDay: 28, closingTurn: 3, dailyCostOfDelay: 50 }]);
    expect(v.customers).toEqual([{ id: 'B1', name: 'Buyer B1', business: 'Buys widgets', deliveryScore: 0.8, buyer: true }]);
    expect(said(s, /^On the board/)).toEqual(['On the board, r-1: Buyer B1 asks for 20 Widget parts by day 28. A late day costs it $50. The award is made at the end of week 2.']);
    expect(v.selling).toEqual({ hoursPerWeek: 0, station: 'bench', maxHours: 40, reach: 0.5 });
    expect(v.deliveryScore).toBe(0.8);
    expect(v.rivals).toEqual([{ id: 'R1', name: 'Other shop', processes: ['bench'], deliveryScore: 0.8 }]);
  });

  it('a buyer out of reach posts too, but the shop sees neither the request nor the company', () => {
    const s = start(boardRules({ buyers: [buyerOf({ knowsAt: 0.9 })] }));
    expect(s.office.board!.requests).toHaveLength(1);
    const v = buildView(s);
    expect(v.board).toEqual([]);
    expect(v.customers).toEqual([]);
    refused(s, { type: 'bid', request: 'r-1', pricePerPart: 100, promiseDay: 20 }, /No open request r-1 on the board/);
    // It is awarded among the other shops, and the shop is told nothing.
    const later = toAward(s);
    expect(buildView(later).awards).toEqual([]);
    expect(said(later, /Board/)).toEqual([]);
    expect(later.office.board!.rivals.R1!.committed).toBe(20);
  });

  it('the view carries nothing of another shop but its name, its processes and its record', () => {
    const text = JSON.stringify(buildView(toAward(start())));
    for (const hidden of ['committed', 'otherWork', 'pending', 'reliability', 'capacityPerTurn', 'basePricePerPart', 'knowsAt', 'rngState', 'priceRise']) expect(text, hidden).not.toContain(hidden);
  });
});

describe('bidding', () => {
  it('a bid is kept sealed until bids close, and a second bid replaces the first', () => {
    let s = bid(start(), 'r-1', 130, 28);
    expect(buildView(s).bids).toEqual([{ request: 'r-1', pricePerPart: 130, promiseDay: 28, turn: 1 }]);
    expect(s.flow.events.at(-1)).toBe('Bid on r-1: 20 Widget parts for Buyer B1 at $130 each, promised day 28. The award is made at the end of week 2.');
    s = bid(week(s), 'r-1', 120, 27);
    expect(buildView(s).bids).toEqual([{ request: 'r-1', pricePerPart: 120, promiseDay: 27, turn: 2 }]);
    expect(s.flow.events.at(-1)).toMatch(/^Changed the bid on r-1/);
    expect(s.jobs).toEqual([]);
  });

  it('priceBid prices a bid before it is sent, exactly as the award will', () => {
    const s = start();
    const before = hashState(s);
    expect(priceBid(s, 'r-1', 126, 30)).toEqual({ bid: 2_520, daysLate: 2, delayCost: 100, deliveryScore: 0.8, riskMarkup: 252, evaluated: 2_872 });
    expect(hashState(s)).toBe(before);
    expect(buildView(toAward(bid(s, 'r-1', 126, 30))).awards![0]!.mine).toEqual(priceBid(s, 'r-1', 126, 30));
    expect(priceBid(s, 'r-9', 126, 30)).toBeNull();
    expect(priceBid(createGame(cashShop(1), 1, cashRules()), 'r-1', 126, 30)).toBeNull();
    expect(priceBid(start(boardRules({ buyers: [buyerOf({ knowsAt: 0.9 })] })), 'r-1', 126, 30)).toBeNull();
  });

  it('refuses a bid while the clock runs, on a request that is not open, at no price, or for a day gone by', () => {
    const s = start();
    refused(go(s), { type: 'bid', request: 'r-1', pricePerPart: 100, promiseDay: 20 }, /only allowed in the week review/);
    refused(s, { type: 'bid', request: 'r-9', pricePerPart: 100, promiseDay: 20 }, /No open request r-9/);
    refused(s, { type: 'bid', request: 'r-1', pricePerPart: 0, promiseDay: 20 }, /price per part must be above zero/);
    refused(s, { type: 'bid', request: 'r-1', pricePerPart: 100, promiseDay: 2.5 }, /whole day/);
    refused(week(s), { type: 'bid', request: 'r-1', pricePerPart: 100, promiseDay: 3 }, /day 7 or later/);
    // Once awarded, the request is closed.
    refused(toAward(s), { type: 'bid', request: 'r-1', pricePerPart: 100, promiseDay: 20 }, /No open request r-1/);
  });
});

describe('awards', () => {
  // At the award the other shop is half full: $125 a part, $2,500, promised day 20, record 0.80.
  // Risk markup $250, no delay: evaluated $2,750.
  const theirs = { bid: 2_500, daysLate: 0, delayCost: 0, deliveryScore: 0.8, riskMarkup: 250, evaluated: 2_750 };

  it('the lower evaluated price wins: a win becomes a job, and the notice shows both bids in the rule\u2019s three parts', () => {
    const s = toAward(bid(start(), 'r-1', 120, 28));
    expect(s.jobs).toEqual([{ id: 'r-1', offer: 'r-1', customer: 'B1', family: 'widget', quantity: 20, pricePerPart: 120, needDay: 28, promiseDay: 28, status: 'won' }]);
    expect(buildView(s).awards).toEqual([{
      request: 'r-1', customer: 'B1', family: 'widget', quantity: 20, needDay: 28, turn: 3, winner: 'player', job: 'r-1',
      winning: { bid: 2_400, daysLate: 0, delayCost: 0, deliveryScore: 0.8, riskMarkup: 240, evaluated: 2_640 },
      mine: { bid: 2_400, daysLate: 0, delayCost: 0, deliveryScore: 0.8, riskMarkup: 240, evaluated: 2_640 },
    }]);
    expect(said(s, /^Board, r-1/)).toEqual(['Board, r-1: the shop won 20 Widget parts for Buyer B1 at $120 each, promised day 28. Evaluated $2,640; the next bid was $2,750.']);
    expect(buildView(s).board!.map(r => r.id)).toEqual(['r-2']);
    expect(buildView(s).bids).toEqual([]);
  });

  it('a dearer bid loses, and the notice says to whom and by how much', () => {
    const s = toAward(bid(start(), 'r-1', 126, 28));
    expect(s.jobs).toEqual([]);
    expect(buildView(s).awards![0]).toMatchObject({ winner: 'R1', winning: theirs, mine: { bid: 2_520, riskMarkup: 252, evaluated: 2_772 } });
    expect(buildView(s).awards![0]!.job).toBeUndefined();
    expect(said(s, /^Board, r-1/)).toEqual(["Board, r-1: Other shop won 20 Widget parts for Buyer B1. Evaluated $2,750 against the shop's $2,772."]);
  });

  it('a cheaper bid promised late loses to the cost of the days', () => {
    // $110 a part, twelve days past the need date at $50 a day: 2,200 + 600 + 220.
    const s = toAward(bid(start(), 'r-1', 110, 40));
    expect(buildView(s).awards![0]).toMatchObject({ winner: 'R1', mine: { bid: 2_200, daysLate: 12, delayCost: 600, riskMarkup: 220, evaluated: 3_020 } });
  });

  it('the shop\u2019s record prices its bid: the same bid wins with a clean record and loses with a poor one', () => {
    const clean = bid(start(), 'r-1', 130, 28);
    clean.office.board!.shopDeliveries = Array(10).fill(true);
    expect(buildView(clean).deliveryScore).toBe(1);
    expect(buildView(toAward(clean)).awards![0]).toMatchObject({ winner: 'player', mine: { bid: 2_600, deliveryScore: 1, riskMarkup: 0, evaluated: 2_600 } });
    const poor = bid(start(), 'r-1', 110, 28);
    poor.office.board!.shopDeliveries = Array(10).fill(false);
    expect(buildView(poor).deliveryScore).toBe(0);
    expect(buildView(toAward(poor)).awards![0]).toMatchObject({ winner: 'R1', mine: { bid: 2_200, deliveryScore: 0, riskMarkup: 1_100, evaluated: 3_300 } });
  });

  it('the shop did not bid: the other shop wins and the notice has no bid of the shop\u2019s', () => {
    const s = toAward(start());
    expect(buildView(s).awards![0]).toMatchObject({ winner: 'R1', winning: theirs });
    expect(buildView(s).awards![0]!.mine).toBeUndefined();
    expect(said(s, /^Board, r-1/)).toEqual(['Board, r-1: Other shop won 20 Widget parts for Buyer B1. Evaluated $2,750; the shop did not bid.']);
  });

  it('keeps only the newest awards', () => {
    const s = week(start(), 12);
    const awards = buildView(s).awards!;
    expect(awards).toHaveLength(3);
    expect(awards.map(a => a.turn)).toEqual([...awards.map(a => a.turn)].sort((a, b) => b - a));
  });
});

describe('the other shops (design 5.3)', () => {
  const awardWith = (rival: Parameters<typeof rivalOf>[0], mine?: [number, number]): SimState => {
    let s = start(boardRules({ rivals: [rivalOf(rival)] }));
    if (mine) s = bid(s, 'r-1', mine[0], mine[1]);
    return toAward(s);
  };

  it('a fuller shop bids dearer and promises later: u / (1 - u)', () => {
    // 80% full: $140 a part, and a wait of 4 x 4 = 16 days on top of 2 days of work: day 32, four past the need date.
    const busy = buildView(awardWith({ otherWork: [0.8, 0.8] })).awards![0]!.winning!;
    expect(busy).toEqual({ bid: 2_800, daysLate: 4, delayCost: 200, deliveryScore: 0.8, riskMarkup: 280, evaluated: 3_280 });
    // 20% full: $110 a part, a wait of one day: day 17.
    const quiet = buildView(awardWith({ otherWork: [0.2, 0.2] })).awards![0]!.winning!;
    expect(quiet).toEqual({ bid: 2_200, daysLate: 0, delayCost: 0, deliveryScore: 0.8, riskMarkup: 220, evaluated: 2_420 });
  });

  it('above 95% load it does not bid, and a shop that makes other parts never does', () => {
    const full = awardWith({ otherWork: [0.96, 0.96] }, [500, 28]);
    expect(buildView(full).awards![0]).toMatchObject({ winner: 'player', mine: { bid: 10_000 } });
    expect(said(full, /^Board, r-1/)[0]).toMatch(/nobody else bid\.$/);
    const other = awardWith({ families: ['gear'], hoursPerPart: { gear: 1 }, basePricePerPart: { gear: 1 } });
    expect(buildView(other).awards![0]).toMatchObject({ winner: null });
    expect(buildView(other).awards![0]!.winning).toBeUndefined();
    expect(said(other, /^Board, r-1/)).toEqual(['Board, r-1: nobody bid on 20 Widget parts for Buyer B1.']);
  });

  it('work it wins fills it for the next request', () => {
    // It wins r-1 at half load. Still carrying part of that work at the next award, it bids dearer.
    const s = week(start(), 4);
    const [second, first] = buildView(s).awards!;
    expect(first!.winning!.bid).toBe(2_500);
    expect(second!.winning!.bid).toBeGreaterThanOrEqual(first!.winning!.bid);
  });

  it('its record moves when its jobs ship: on time, or late', () => {
    const good = week(awardWith({}), 2);
    expect(buildView(good).rivals![0]!.deliveryScore).toBe(0.82);
    expect(said(week(awardWith({}), 1), /Other shop: delivery record/)).toEqual(['Other shop: delivery record 0.80 to 0.82.']);
    const late = week(awardWith({ reliability: 0.000001 }), 2);
    expect(buildView(late).rivals![0]!.deliveryScore).toBe(0.72);
  });
});

describe('found: a buyer becomes a client (design 5.7)', () => {
  /** Win r-1, release it at once and run: 20 widgets ship on Wednesday of week 3, day 16, promised day 28. */
  const delivered = (promise = 28): SimState => {
    let s = toAward(bid(start(), 'r-1', 120, promise));
    s = applyMove(s, { type: 'release', job: 'r-1', lotSize: 20 });
    return week(s);
  };

  it('a board job delivered on time and in full, with no defect reported, makes the buyer a client', () => {
    let s = delivered();
    expect(s.jobs[0]).toMatchObject({ status: 'shipped', shippedDay: 16, shippedQuantity: 20 });
    // Not yet, on day 21: the buyer has until day 26 to report a defect.
    expect(buildView(s).customers[0]!.buyer).toBe(true);
    expect(buildView(s).deliveryScore).toBe(0.82);
    s = week(s);
    expect(said(s, /is now a client/)).toEqual(['Day 27: Buyer B1 is now a client. r-1 shipped on time, in full, and it has reported no defects. It will send its orders to the shop directly.']);
    expect(buildView(s).customers[0]).toEqual({ id: 'B1', name: 'Buyer B1', business: 'Buys widgets', deliveryScore: 0.82 });
    // It leaves the board, and its orders come to the shop as offers.
    expect(buildView(s).board).toEqual([]);
    // Earned applies from its first order: a record of 0.82 makes it 20 x 1.05.
    expect(s.offers.map(o => [o.customer, o.family, o.quantity])).toEqual([['B1', 'widget', 21]]);
    s = week(s, 4);
    expect(buildView(s).board).toEqual([]);
    expect(s.office.board!.requests).toEqual([]);
  });

  it('a late delivery does not: the buyer stays on the board', () => {
    let s = toAward(bid(start(), 'r-1', 120, 15));
    s = week(applyMove(s, { type: 'release', job: 'r-1', lotSize: 20 }), 3);
    expect(s.jobs[0]).toMatchObject({ status: 'shipped', shippedDay: 16, promiseDay: 15 });
    expect(buildView(s).customers[0]!.buyer).toBe(true);
    expect(buildView(s).deliveryScore).toBe(0.72);
    expect(said(s, /is now a client/)).toEqual([]);
    expect(buildView(s).board!.length).toBeGreaterThan(0);
  });
});

describe('sold: the owner\u2019s hours (design 5.7)', () => {
  it('selling takes hours from the owner\u2019s station and raises reach; a week without it loses some', () => {
    let s = applyMove(start(), { type: 'set-selling', hours: 10 });
    expect(buildView(s).selling).toEqual({ hoursPerWeek: 10, station: 'bench', maxHours: 40, reach: 0.5 });
    expect(s.flow.events.at(-1)).toBe('The owner will sell 10 h a week and work 30 h at Bench.');
    expect(weeklyCapacity(s, s.stations[0]!)).toBe(30);
    s = week(s);
    // The bench had 30 h that week: six a day in place of eight.
    expect(s.flow.lastAvailable.bench).toBe(30);
    // 0.5 + 10 h x 0.01 x the half of the buyers still out of reach.
    expect(buildView(s).selling!.reach).toBe(0.55);
    expect(said(s, /^Reach/)).toEqual(['Reach 0.50 to 0.55 after 10 h of selling.']);
    s = week(applyMove(s, { type: 'set-selling', hours: 0 }));
    expect(s.flow.lastAvailable.bench).toBe(40);
    expect(buildView(s).selling!.reach).toBe(0.5);
    expect(said(s, /^Reach/)).toEqual(['Reach 0.55 to 0.50 after a week with no selling.']);
  });

  it('reach decides whose requests the shop sees', () => {
    const rules = boardRules({ buyers: [buyerOf(), buyerOf({ customer: 'B2', knowsAt: 0.54 })] });
    let s = start(rules);
    expect(buildView(s).board!.map(r => r.customer)).toEqual(['B1']);
    s = week(applyMove(s, { type: 'set-selling', hours: 10 }));
    expect(buildView(s).board!.map(r => r.customer)).toEqual(['B1', 'B2']);
    expect(buildView(s).customers.map(c => c.id)).toEqual(['B1', 'B2']);
    // A request is never shown and awarded in the same review: B2's is still open for a bid.
    expect(buildView(s).board!.find(r => r.customer === 'B2')!.closingTurn).toBeGreaterThan(s.turn);
    // A week with no selling loses what selling won: B2's next request goes unseen, B1's does not.
    s = week(applyMove(s, { type: 'set-selling', hours: 0 }), 2);
    expect(buildView(s).selling!.reach).toBe(0.5);
    expect(s.office.board!.requests.filter(r => !r.seen).map(r => r.customer)).toEqual(['B2']);
    expect(buildView(s).board!.every(r => r.customer === 'B1' || r.id === 'r-2')).toBe(true);
    // Reach never falls below where the shop started.
    expect(buildView(week(start(rules), 5)).selling!.reach).toBe(0.5);
  });

  it('a request the shop could not see while it was open is never shown and awarded in one review', () => {
    // B2's first request is awarded at the end of week 2. Reach crosses B2's line at that same review.
    let s = week(start(boardRules({ buyers: [buyerOf(), buyerOf({ customer: 'B2', knowsAt: 0.54 })] })));
    s = week(applyMove(s, { type: 'set-selling', hours: 10 }));
    expect(buildView(s).selling!.reach).toBe(0.55);
    expect(buildView(s).awards!.map(a => a.customer)).toEqual(['B1']);
    expect(said(s, /^Board, /).filter(e => e.includes('Buyer B2'))).toEqual([]);
    // Its next request is seen, with its bids still open.
    expect(buildView(s).board!.filter(r => r.customer === 'B2').every(r => r.closingTurn > s.turn)).toBe(true);
    expect(buildView(s).board!.some(r => r.customer === 'B2')).toBe(true);
  });

  it('refuses more hours than the owner has, part hours, and any change while the clock runs', () => {
    const s = start();
    refused(s, { type: 'set-selling', hours: 41 }, /The owner has 40 h a week at Bench/);
    refused(s, { type: 'set-selling', hours: -1 }, /whole number, zero or more/);
    refused(s, { type: 'set-selling', hours: 2.5 }, /whole number/);
    refused(go(s), { type: 'set-selling', hours: 5 }, /only allowed in the week review/);
  });
});

describe('earned: a client\u2019s orders move with its record (design 5.7)', () => {
  const profile = { customer: 'C1', family: 'widget', firstOfferTurn: 0, everyTurns: 2, quantity: 20, quantityRange: [20, 20] as [number, number], needAfterDays: 30, openTurns: 1, maxPricePerPart: 100, priceSensitivity: 0, escapeCostsNextOrder: false };
  /** Six weeks of a client's offers with its record held at `score`: [week posted, quantity]. */
  const orders = (score: number): [number, number][] => {
    let s = createGame({ ...boardShop(), customers: [{ id: 'C1', name: 'Client', deliveryScore: 0.8 }] }, 1, boardRules({ profiles: [profile], buyers: [] }));
    const seen: [number, number][] = [];
    const note = (): void => { for (const o of s.offers) if (!seen.some(x => x[0] === Number(o.id.slice(2)))) seen.push([Number(o.id.slice(2)), o.quantity]); };
    const weeks: number[] = [];
    let count = 0;
    for (let w = 0; w < 7; w++) {
      if (s.offers.length > count || s.office.nextOffer > count) { for (let i = count; i < s.office.nextOffer; i++) weeks.push(s.turn); count = s.office.nextOffer; }
      note();
      s.customers[0]!.deliveryScore = score;
      s = week(s);
    }
    return seen.map((x, i) => [weeks[i]!, x[1]]);
  };

  it('at the record it started with, it orders as its profile says', () => {
    expect(orders(0.8)).toEqual([[1, 20], [3, 20], [5, 20], [7, 20]]);
  });

  it('with a strong record it orders a week sooner and half again as much', () => {
    expect(orders(1)).toEqual([[1, 20], [3, 30], [4, 30], [5, 30], [6, 30], [7, 30]]);
  });

  it('with a poor record it orders a week later and half as much', () => {
    expect(orders(0.6)).toEqual([[1, 20], [3, 10], [6, 10]]);
  });
});

describe('the shop\u2019s own record', () => {
  it('starts at 0.80 and is the share of its last ten jobs, for any customer, that were good', () => {
    const s = start();
    expect(buildView(s).deliveryScore).toBe(0.8);
    s.office.board!.shopDeliveries = [true, false, true, true];
    expect(buildView(s).deliveryScore).toBe(0.78);
    s.office.board!.shopDeliveries = Array(12).fill(false).concat(Array(10).fill(true));
    expect(buildView(s).deliveryScore).toBe(1);
  });
});

describe('replay with the board', () => {
  function play(seed: number, chunk: number): SimState {
    let s = createGame(optionA, seed);
    s = applyMove(s, { type: 'set-selling', hours: 6 });
    for (let w = 0; w < 9; w++) {
      const v = buildView(s);
      for (const r of v.board!) if (!v.bids!.some(b => b.request === r.id)) s = bid(s, r.id, r.family === 'portblock' ? 150 : 500, r.needDay);
      for (const j of s.jobs.filter(x => x.status === 'short')) s = applyMove(s, { type: 'ship-short', job: j.id });
      s = go(s);
      while (s.phase === 'running') s = step(s, chunk);
    }
    return s;
  }

  it('the real starting shop has a board: one buyer in reach at the start, three other shops', () => {
    const v = buildView(createGame(optionA, 1));
    expect(v.rivals!.map(r => r.name)).toEqual(['Print bureau', 'East side machine shop', 'Upriver job shop']);
    expect(v.selling).toEqual({ hoursPerWeek: 0, station: 'inspection', maxHours: 15, reach: 0.25 });
    expect(v.customers.some(c => c.buyer)).toBe(false);
    const later = buildView(week(createGame(optionA, 1), 2));
    expect(later.board!.map(r => r.customer)).toEqual(['flowcontrol']);
    expect(later.customers.filter(c => c.buyer).map(c => c.name)).toEqual(['Pellisade Controls']);
  });

  it('the same seed and moves give the same board at any clock speed, and replay reproduces it', () => {
    const a = play(3, 168), b = play(3, 9);
    expect(hashState(b)).toBe(hashState(a));
    expect(buildView(b).awards).toEqual(buildView(a).awards);
    expect(buildView(a).awards!.length).toBeGreaterThan(0);
    const again = replay(optionA, 3, a.moveLog, a.tick);
    expect(hashState(again)).toBe(hashState(a));
    expect(buildView(play(4, 168)).awards).not.toEqual(buildView(a).awards);
  });
});
