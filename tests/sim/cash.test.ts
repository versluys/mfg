// Cash and customers (issue #6; design 4, truth 7): shipping, net-30 receipts, weekly costs and wages,
// scripted offers, quoting and the delivery record. Owned by the Sim agent.
// Numbers here are test values chosen to make each rule visible, except where a test says it runs
// Option A, the real starting shop.
import { describe, expect, it } from 'vitest';
import { optionA, optionACustomerProfiles, optionAWages } from '../../src/data/index';
import type { StartingShop } from '../../src/shared/game';
import { MoveError, applyMove, buildView, createGame, deliveryScore, hashState, replay, runToReview, step, type SimState } from '../../src/sim/index';
import { cashRules, cashShop, widgetProfile } from './fixture';

const kinds = (s: SimState, turn: number) => s.ledger.filter(e => e.turn === turn).map(e => [e.kind, e.amount]);
const run = (s: SimState): SimState => runToReview(applyMove(s, { type: 'end-turn' }));
const release = (s: SimState, job: string, lotSize = 40): SimState => applyMove(s, { type: 'release', job, lotSize });

describe('shipping (truth 1: nothing ships with a step missing)', () => {
  it('a job ships whole, in the hour its last lot finishes, and its lots leave the floor', () => {
    let s = release(createGame(cashShop(1), 1, cashRules()), 'J1', 20);
    s = applyMove(s, { type: 'end-turn' });
    // Two lots of 20 at 1 h a part: the first is done Wednesday 12:00 (tick 60), the second Friday 16:00 (tick 112).
    s = step(s, 61);
    expect(s.lots.map(l => l.step)).toEqual([1, 0]);
    expect(s.jobs[0]!.status).toBe('released');
    expect(s.receivables).toEqual([]);
    s = step(s, 50);
    expect(s.tick).toBe(111);
    expect(s.jobs[0]!.status).toBe('released');
    s = step(s, 1);
    expect(s.jobs[0]).toMatchObject({ status: 'shipped', shippedDay: 4 });
    expect(s.lots).toEqual([]);
    expect(s.flow.events.some(e => e.startsWith('Shipped J1 on day 4'))).toBe(true);
  });

  it('shipping bills the customer on net-30: parts shipped x price, due 30 days after the ship day', () => {
    const s = run(release(createGame(cashShop(1), 1, cashRules()), 'J1'));
    expect(s.receivables).toEqual([{ job: 'J1', amount: 4_000, dueDay: 34 }]);
    expect(buildView(s).receivables).toEqual([{ job: 'J1', amount: 4_000, dueDay: 34 }]);
  });

  it('shipping brings no cash by itself', () => {
    const s = run(release(createGame(cashShop(1), 1, cashRules()), 'J1'));
    expect(s.ledger.some(e => e.kind === 'receipt')).toBe(false);
    expect(s.cash).toBe(5_000 - 800 - 1_500);
  });
});

describe('receipts (net-30)', () => {
  it('the customer pays at the start of the due day, not before: cash in, ledger receipt, job paid', () => {
    let s = run(release(createGame(cashShop(1), 1, cashRules()), 'J1'));
    while (s.day < 33 || s.phase === 'week-review') s = s.phase === 'week-review' ? applyMove(s, { type: 'end-turn' }) : step(s, 1);
    s = step(s, 22);
    expect(s.tick).toBe(33 * 24 + 22);
    expect(s.jobs[0]!.status).toBe('shipped');
    const before = s.cash;
    s = step(s, 2);
    expect(s.day).toBe(34);
    expect(s.cash).toBe(before + 4_000);
    expect(s.jobs[0]!.status).toBe('paid');
    expect(s.receivables).toEqual([]);
    expect(s.ledger.filter(e => e.kind === 'receipt')).toEqual([{ turn: 5, kind: 'receipt', amount: 4_000, job: 'J1' }]);
  });
});

describe('weekly costs and wages', () => {
  it('station costs, overhead and wages go out at every week boundary', () => {
    let s = run(createGame(cashShop(0), 1, cashRules()));
    expect(kinds(s, 1)).toEqual([['station', -200], ['station', -300], ['labor', -1_000]]);
    expect(s.cash).toBe(5_000 - 1_500);
    s = run(s);
    expect(kinds(s, 2)).toEqual([['station', -200], ['station', -300], ['labor', -1_000]]);
    expect(s.cash).toBe(5_000 - 3_000);
  });

  it('a shop started without scenario data pays no wages', () => {
    const s = run(createGame(cashShop(0), 1));
    expect(s.ledger.some(e => e.kind === 'labor')).toBe(false);
    expect(s.cash).toBe(5_000 - 500);
  });

  it('material is paid when a job is released', () => {
    const s = release(createGame(cashShop(1), 1, cashRules()), 'J1');
    expect(s.cash).toBe(5_000 - 800);
    expect(s.ledger).toEqual([{ turn: 1, kind: 'material', amount: -800, job: 'J1' }]);
  });

  it('hiring costs cash now: the first week is paid at once, later weeks with everyone else', () => {
    let s = applyMove(createGame(cashShop(0), 1, cashRules()), { type: 'hire-operator', station: 'bench' });
    expect(s.crew.bench).toBe(2);
    expect(s.cash).toBe(5_000 - 1_000);
    expect(s.ledger.at(-1)).toMatchObject({ turn: 1, kind: 'hire', amount: -1_000 });
    s = run(s);
    // Week 1's end pays only the person who was already there; the new one was paid at hiring.
    expect(kinds(s, 1)).toEqual([['hire', -1_000], ['station', -200], ['station', -300], ['labor', -1_000]]);
    s = run(s);
    expect(kinds(s, 2)).toEqual([['station', -200], ['station', -300], ['labor', -2_000]]);
  });

  it('buying a station costs cash now, and a person for it is hired at the wage for its process', () => {
    let s = createGame(cashShop(0), 1, cashRules());
    s = applyMove(s, { type: 'buy-station', station: s.stations[0]! });
    expect(s.cash).toBe(5_000 - 2_000);
    expect(s.ledger.at(-1)).toMatchObject({ kind: 'purchase', amount: -2_000 });
    s = applyMove(s, { type: 'hire-operator', station: 'bench-2' });
    expect(s.cash).toBe(5_000 - 2_000 - 1_000);
    s = run(s);
    // Two benches at $200 a week each from the week they are bought.
    expect(s.cash).toBe(5_000 - 2_000 - 1_000 - 400 - 300 - 1_000);
  });

  it('refuses a hire the scenario has no wage for, rather than inventing one', () => {
    const start = cashShop(0);
    start.stations.push({ ...start.stations[0]!, id: 'mill', name: 'Mill', process: 'mill' });
    const s = createGame(start, 1, cashRules());
    expect(() => applyMove(s, { type: 'hire-operator', station: 'mill' })).toThrow(/nobody to hire/);
    expect(s.crew.mill).toBe(0);
  });
});

describe('truth 7: a shop with positive margin on every job still runs out of cash', () => {
  // One job a week for 8 weeks. Each job clears $1,700 after its material and the week's costs, but the
  // customer pays 30 days after shipping, so four weeks of costs go out before the first dollar comes in.
  const WEEKS = 8;
  let s = createGame(cashShop(WEEKS), 7, cashRules());
  let firstDayBelowZero: number | null = null;
  let onPaperThen = 0;
  let firstReceiptDay: number | null = null;
  const cashByWeek: number[] = [];
  const note = (): void => {
    if (firstDayBelowZero === null && s.cash <= 0) {
      firstDayBelowZero = s.day;
      // What the shop has earned so far: cash plus what customers owe it, against what it started with.
      onPaperThen = s.cash + s.receivables.reduce((n, r) => n + r.amount, 0) - 5_000;
    }
    if (firstReceiptDay === null && s.ledger.some(e => e.kind === 'receipt')) firstReceiptDay = s.day;
  };
  for (let w = 1; w <= WEEKS; w++) {
    s = release(s, `J${w}`);
    note();
    s = applyMove(s, { type: 'end-turn' });
    while (s.phase === 'running') {
      s = step(s, 24);
      note();
    }
    cashByWeek.push(s.cash);
  }

  it('every job is invoiced for more than its material plus the whole week of station, overhead and labor costs', () => {
    for (let w = 1; w <= WEEKS; w++) {
      const job = s.jobs.find(j => j.id === `J${w}`)!;
      const costs = -s.ledger.filter(e => e.turn === w && e.kind !== 'receipt').reduce((n, e) => n + e.amount, 0);
      expect(job.shippedDay, `J${w} shipped`).toBeDefined();
      expect(job.quantity * job.pricePerPart - costs, `J${w} margin`).toBe(1_700);
    }
  });

  it('cash reaches zero in week 3, three weeks before the first customer pays', () => {
    expect(firstDayBelowZero).toBe(14);
    expect(firstReceiptDay).toBe(34);
    expect(cashByWeek.slice(0, 4)).toEqual([2_700, 400, -1_900, -4_200]);
  });

  it('at that moment the shop is ahead on paper: customers owe it more than it has spent', () => {
    expect(onPaperThen).toBe(3_400 - 800);
  });

  it('the money does arrive: after 8 weeks the shop has made $13,600 and most of it is still owed', () => {
    const owed = s.receivables.reduce((n, r) => n + r.amount, 0);
    expect(s.cash).toBe(2_600);
    expect(owed).toBe(16_000);
    expect(s.cash + owed - 5_000).toBe(8 * 1_700);
  });
});

describe('scripted offers', () => {
  const rules = () => cashRules([widgetProfile()]);

  it('a customer whose first offer is due at the start is on the board before the clock runs', () => {
    const s = createGame(cashShop(0), 1, rules());
    expect(s.offers).toHaveLength(1);
    expect(s.offers[0]).toMatchObject({ id: 'j-1', customer: 'C1', family: 'widget', needDay: 14, maxPricePerPart: 100, expiresTurn: 2 });
    expect(s.offers[0]!.quantity).toBeGreaterThanOrEqual(20);
    expect(s.offers[0]!.quantity).toBeLessThanOrEqual(60);
  });

  it('posts on the profile cadence and closes an offer after its open weeks', () => {
    let s = createGame(cashShop(0), 1, rules());
    const seen: string[][] = [s.offers.map(o => o.id)];
    for (let w = 0; w < 4; w++) {
      s = run(s);
      seen.push(s.offers.map(o => o.id));
    }
    // Posted at the start and every second week; each stays through two reviews.
    expect(seen).toEqual([['j-1'], ['j-1'], ['j-2'], ['j-2'], ['j-3']]);
    expect(s.offers[0]).toMatchObject({ needDay: 28 + 14, expiresTurn: 6 });
  });

  it('draws quantities from the seed: the same seed gives the same offers, and seeds differ', () => {
    const offers = (seed: number): number[] => {
      let s = createGame(cashShop(0), seed, rules());
      const q = [s.offers[0]!.quantity];
      for (let w = 0; w < 8; w++) {
        s = run(s);
        if (w % 2 === 1) q.push(s.offers[0]!.quantity);
      }
      return q;
    };
    expect(offers(3)).toEqual(offers(3));
    const all = [1, 2, 3, 4, 5, 6].map(offers);
    expect(new Set(all.map(q => q.join(','))).size).toBeGreaterThan(1);
    for (const q of all.flat()) expect(q >= 20 && q <= 60 && Number.isInteger(q)).toBe(true);
  });

  it('the player never sees the maximum price or the customer profiles', () => {
    const v = buildView(createGame(cashShop(0), 1, rules())) as unknown as Record<string, unknown>;
    expect(v.offers).toHaveLength(1);
    expect((v.offers as object[])[0]).not.toHaveProperty('maxPricePerPart');
    expect(v).not.toHaveProperty('office');
    expect(JSON.stringify(v)).not.toContain('maxPricePerPart');
    expect(JSON.stringify(v)).not.toContain('priceSensitivity');
  });
});

describe('quoting', () => {
  const open = (): SimState => createGame(cashShop(0), 1, cashRules([widgetProfile()]));

  it('accepts a price at the maximum with a promise on the need day; the job is won and can be released', () => {
    let s = applyMove(open(), { type: 'quote', offer: 'j-1', pricePerPart: 100, promiseDay: 14 });
    expect(s.offers).toEqual([]);
    expect(s.jobs).toHaveLength(1);
    expect(s.jobs[0]).toMatchObject({ id: 'j-1', offer: 'j-1', customer: 'C1', pricePerPart: 100, needDay: 14, promiseDay: 14, status: 'won' });
    s = release(s, 'j-1');
    expect(s.jobs[0]!.status).toBe('released');
  });

  it('turns down a price above the maximum, and the offer is gone: one quote per offer', () => {
    const s = applyMove(open(), { type: 'quote', offer: 'j-1', pricePerPart: 100.01, promiseDay: 10 });
    expect(s.jobs[0]!.status).toBe('lost');
    expect(s.offers).toEqual([]);
    expect(() => applyMove(s, { type: 'quote', offer: 'j-1', pricePerPart: 50, promiseDay: 10 })).toThrow(/No open offer/);
    expect(() => applyMove(s, { type: 'release', job: 'j-1', lotSize: 10 })).toThrow(/only a won job/);
    expect(s.flow.events.at(-1)).toMatch(/turned down .* more than it will pay/);
    expect(s.flow.events.at(-1)).not.toMatch(/100[^.]|maximum/);
  });

  it('turns down a promise after the need day, whatever the price', () => {
    const s = applyMove(open(), { type: 'quote', offer: 'j-1', pricePerPart: 1, promiseDay: 15 });
    expect(s.jobs[0]!.status).toBe('lost');
    expect(s.flow.events.at(-1)).toMatch(/after its need day 14/);
  });

  it('rejects a quote that is not a quote: unknown offer, no price, a promise in the past, a running clock', () => {
    const s = open();
    expect(() => applyMove(s, { type: 'quote', offer: 'nope', pricePerPart: 10, promiseDay: 5 })).toThrow(MoveError);
    expect(() => applyMove(s, { type: 'quote', offer: 'j-1', pricePerPart: 0, promiseDay: 5 })).toThrow(/above zero/);
    expect(() => applyMove(s, { type: 'quote', offer: 'j-1', pricePerPart: 10, promiseDay: -1 })).toThrow(/promise day/);
    const running = applyMove(s, { type: 'end-turn' });
    expect(() => applyMove(running, { type: 'quote', offer: 'j-1', pricePerPart: 10, promiseDay: 5 })).toThrow(/week review/);
    expect(s.offers).toHaveLength(1);
  });
});

describe('the delivery record', () => {
  it('is the share of the last 10 deliveries on time, with missing ones counted at the starting record', () => {
    expect(deliveryScore(0.8, [])).toBe(0.8);
    expect(deliveryScore(0.8, [false])).toBe(0.72);
    expect(deliveryScore(0.8, [true])).toBe(0.82);
    expect(deliveryScore(0.8, Array(10).fill(true))).toBe(1);
    expect(deliveryScore(0.8, [...Array(5).fill(false), ...Array(10).fill(true)])).toBe(1);
    expect(deliveryScore(0.8, [true, true, false, false, false, false, false, false, false, false])).toBe(0.2);
  });

  it('a late delivery lowers the record and the next price that customer accepts', () => {
    // J1 was promised for day 2 and ships on day 4. The record goes 0.80 to 0.72; at sensitivity 0.5
    // the maximum drops by half of the 0.08 lost: $100 to $96.
    const start = cashShop(1, [{ promiseDay: 2 }]);
    let s = release(createGame(start, 1, cashRules([widgetProfile()])), 'J1');
    expect(s.offers[0]!.maxPricePerPart).toBe(100);
    s = run(s);
    expect(s.jobs[0]).toMatchObject({ status: 'shipped', shippedDay: 4 });
    expect(s.customers[0]!.deliveryScore).toBe(0.72);
    expect(buildView(s).customers[0]!.deliveryScore).toBe(0.72);
    expect(s.offers[0]!.maxPricePerPart).toBe(96);
    expect(applyMove(s, { type: 'quote', offer: 'j-1', pricePerPart: 97, promiseDay: 14 }).jobs.at(-1)!.status).toBe('lost');
    expect(applyMove(s, { type: 'quote', offer: 'j-1', pricePerPart: 96, promiseDay: 14 }).jobs.at(-1)!.status).toBe('won');
  });

  it('an on-time delivery raises the record; the maximum price does not go above where it started', () => {
    const start = cashShop(1, [{ promiseDay: 4 }]);
    const s = run(release(createGame(start, 1, cashRules([widgetProfile()])), 'J1'));
    expect(s.customers[0]!.deliveryScore).toBe(0.82);
    expect(s.offers[0]!.maxPricePerPart).toBe(100);
  });
});

describe('replay with cash and customers', () => {
  /** Eight weeks: quote every offer at $90 for its need day, release what is won, hire in week 3. */
  function play(seed: number, chunk: number): SimState {
    let s = createGame(cashShop(2), seed, cashRules([widgetProfile()]));
    while (s.turn <= 8) {
      if (s.phase === 'week-review') {
        for (const o of s.offers) s = applyMove(s, { type: 'quote', offer: o.id, pricePerPart: 90, promiseDay: o.needDay });
        for (const j of s.jobs.filter(x => x.status === 'won')) s = release(s, j.id, 20);
        if (s.turn === 3) s = applyMove(s, { type: 'hire-operator', station: 'bench' });
        s = applyMove(s, { type: 'end-turn' });
      } else s = step(s, chunk);
    }
    return s;
  }

  it('same seed and moves give the same ledger and state at any clock speed', () => {
    const a = play(11, 168), b = play(11, 7);
    expect(b.ledger).toEqual(a.ledger);
    expect(hashState(b)).toBe(hashState(a));
    expect(a.ledger.some(e => e.kind === 'receipt')).toBe(true);
    expect(a.ledger.some(e => e.kind === 'hire')).toBe(true);
  });

  it('replay(start, seed, moveLog) reproduces the ledger exactly', () => {
    const live = play(11, 13);
    const again = replay(cashShop(2), 11, live.moveLog, live.tick, cashRules([widgetProfile()]));
    expect(again.ledger).toEqual(live.ledger);
    expect(hashState(again)).toBe(hashState(live));
  });
});

describe('Option A, the real starting shop', () => {
  it('createGame(optionA, seed) loads its wages, offers and payment terms from src/data', () => {
    const s = createGame(optionA, 1);
    expect(s.office.rules.customerProfiles).toEqual(optionACustomerProfiles);
    expect(s.office.rules.paymentTermsDays).toBe(30);
    // Hydraulic and industrial post at the start; process posts one week in.
    expect(s.offers.map(o => [o.customer, o.family])).toEqual([['hydraulic', 'manifold'], ['industrial', 'bracket']]);
    const plates = Object.fromEntries(optionA.families.map(f => [f.id, f.partsPerPlate!]));
    for (const o of s.offers) expect(o.quantity % plates[o.family]!).toBe(0);
    const next = run(s);
    // The billet client's first request comes with the second week.
    expect(next.offers.map(o => o.customer)).toEqual(['hydraulic', 'industrial', 'process', 'fluidpower']);
  });

  it('pays the technician and the machinist every week, and the owner nothing', () => {
    const s = run(createGame(optionA, 1));
    const labor = s.ledger.filter(e => e.kind === 'labor').map(e => e.amount);
    expect(labor).toEqual([-optionAWages.bench!, -optionAWages.mill!]);
    const fixed = optionA.stations.reduce((n, st) => n + st.costPerTurn, 0) + optionA.overheadPerTurn;
    expect(s.cash).toBe(optionA.cash - fixed - optionAWages.bench! - optionAWages.mill!);
  });

  it('a hired inspector is paid the inspector wage, not the owner\u2019s zero, with the second shift premium', () => {
    // Inspection takes one person per shift and the owner has the day shift, so the hire works the
    // second shift: $1,600 plus 20% (issue #54).
    let s = applyMove(createGame(optionA, 1), { type: 'hire-operator', station: 'inspection' });
    expect(s.ledger.at(-1)).toMatchObject({ kind: 'hire', amount: -1_920 });
    s = run(run(s));
    expect(s.ledger.filter(e => e.turn === 2 && e.kind === 'labor').map(e => e.amount)).toEqual([-1_500, -1_700, -1_920]);
  });

  it('a copy of the start with other jobs gets no scenario data unless it is passed in', () => {
    const copy: StartingShop = { ...optionA, jobs: [] };
    expect(createGame(copy, 1).offers).toEqual([]);
    expect(createGame(copy, 1, createGame(optionA, 1).office.rules).offers).toHaveLength(2);
  });

  it('the opening book, released whole in week 1, ships and is paid: replay gives the same ledger', () => {
    let s = createGame(optionA, 5);
    for (const j of s.jobs) s = applyMove(s, { type: 'release', job: j.id, lotSize: 12, platesPerLot: 1 });
    for (let w = 0; w < 12; w++) {
      // Scrap leaves jobs short (issue #5); here each is shipped as it is at the next review.
      for (const j of s.jobs.filter(x => x.status === 'short')) s = applyMove(s, { type: 'ship-short', job: j.id });
      s = run(s);
    }
    const shipped = s.jobs.filter(j => j.shippedDay !== undefined);
    expect(shipped.length).toBe(5);
    const paid = s.jobs.filter(j => j.status === 'paid');
    expect(paid.length).toBeGreaterThan(0);
    // Each customer paid for the parts that shipped, less the ones it reported defective before paying.
    expect(s.ledger.filter(e => e.kind === 'receipt').reduce((n, e) => n + e.amount, 0)).toBe(
      paid.reduce((n, j) => n + ((j.shippedQuantity ?? 0) - (j.escapesReported ?? 0)) * j.pricePerPart, 0),
    );
    // Every dollar that moved is in the ledger.
    expect(s.cash).toBe(optionA.cash + s.ledger.reduce((n, e) => n + e.amount, 0));
    const again = replay(optionA, 5, s.moveLog, s.tick);
    expect(again.ledger).toEqual(s.ledger);
    expect(hashState(again)).toBe(hashState(s));
  });
});
