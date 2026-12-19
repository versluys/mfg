// The quote desk on the real sim with Option A (issue #48): sending a quote, the answer, the shop's
// quote log, what is owed, and the cash timeline against the ledger. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK } from '../shared/game';
import { cashWeeks } from './cash-timeline';
import { turnOfDay } from './dom';
import { noteAnswers, owedRows, quoteRows, type QuoteAnswer } from './quotes';
import { createSource, type GameSource } from './source';

/** Run the clock to the next week review. */
function week(g: GameSource): void {
  // A job that scrap has left short is shipped as it is, so the game keeps moving.
  for (const j of g.view().jobs) if (j.status === 'short') expect(g.submit({ type: 'ship-short', job: j.id })).toBeNull();
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  g.step(TICKS_PER_WEEK);
  expect(g.view().phase).toBe('week-review');
}

describe('sending a quote from the desk', () => {
  it('a quote at a price no customer refuses is won and becomes a job the player can release', () => {
    const g = createSource(1);
    const offer = g.view().offers[0]!;
    expect(g.submit({ type: 'quote', offer: offer.id, pricePerPart: 1, promiseDay: offer.needDay })).toBeNull();
    const v = g.view();
    expect(v.offers.some(o => o.id === offer.id)).toBe(false);
    expect(v.jobs.find(j => j.id === offer.id)).toMatchObject({ status: 'won', pricePerPart: 1, promiseDay: offer.needDay });
    expect(g.submit({ type: 'release', job: offer.id, lotSize: offer.quantity, platesPerLot: 1 })).toBeNull();
    expect(g.view().jobs.find(j => j.id === offer.id)!.status).toBe('released');
  });

  it('a quote is refused while the clock runs, with the sim\u2019s reason', () => {
    const g = createSource(1);
    const offer = g.view().offers[0]!;
    g.submit({ type: 'end-turn' });
    expect(g.submit({ type: 'quote', offer: offer.id, pricePerPart: 1, promiseDay: offer.needDay })).toMatch(/week review/);
  });
});

describe('the quote log', () => {
  function sendTwo(): { g: GameSource; answers: Record<string, QuoteAnswer>; ids: string[] } {
    const g = createSource(1);
    const answers: Record<string, QuoteAnswer> = {};
    const [a, b] = g.view().offers;
    // One far too dear, one promised a day after it is needed.
    g.submit({ type: 'quote', offer: a!.id, pricePerPart: 1_000_000, promiseDay: a!.needDay });
    noteAnswers(g.view(), answers);
    g.submit({ type: 'quote', offer: b!.id, pricePerPart: 1, promiseDay: b!.needDay + 1 });
    noteAnswers(g.view(), answers);
    return { g, answers, ids: [a!.id, b!.id] };
  }

  it('shows each answer at once, in the same review', () => {
    const { g, answers, ids } = sendTwo();
    const rows = quoteRows(g.view(), answers, g.view().turn);
    expect(rows.map(r => r.job.id)).toEqual([ids[1], ids[0]]);
    expect(rows.map(r => r.won)).toEqual([false, false]);
    expect(rows[1]!.why).toBe('the price is more than it will pay');
    expect(rows[0]!.why).toMatch(/after its need day/);
    // The customer's name as the view gives it, whatever the scenario calls the company.
    expect(rows[1]!.customer).toBe(g.view().customers.find(c => c.id === rows[1]!.job.customer)!.name);
  });

  it('leaves the opening book out: only quotes the shop sent are in the log', () => {
    const { g, answers } = sendTwo();
    expect(g.view().jobs.length).toBeGreaterThan(2);
    expect(quoteRows(g.view(), answers)).toHaveLength(2);
  });

  it('the next review still shows which quotes were won and lost, after the sim\u2019s account is cleared', () => {
    const { g, answers, ids } = sendTwo();
    week(g);
    const v = g.view();
    expect(v.lastTurnEvents.some(e => e.includes('the quote for'))).toBe(false);
    noteAnswers(v, answers);
    const last = quoteRows(v, answers, v.turn - 1);
    expect(last.map(r => [r.job.id, r.won])).toEqual([[ids[1], false], [ids[0], false]]);
    expect(quoteRows(v, answers, v.turn)).toEqual([]);
    // A new offer came with the new week; win it and the log has both weeks, newest first.
    const fresh = v.offers.find(o => !ids.includes(o.id))!;
    g.submit({ type: 'quote', offer: fresh.id, pricePerPart: 1, promiseDay: fresh.needDay });
    noteAnswers(g.view(), answers);
    const all = quoteRows(g.view(), answers);
    expect(all.map(r => [r.job.id, r.won, r.turn])).toEqual([[fresh.id, true, 2], [ids[1], false, 1], [ids[0], false, 1]]);
    expect(all[0]!.why).toBe('');
  });

  it('a lost quote shows only what the shop could know: no maximum price anywhere', () => {
    const { g, answers } = sendTwo();
    const text = JSON.stringify({ rows: quoteRows(g.view(), answers), answers, view: g.view() });
    expect(text).not.toContain('maxPricePerPart');
    // Option A's hidden maximums for the two opening offers are $650 and $380 a part.
    for (const a of Object.values(answers)) expect(a.text).not.toMatch(/\$(650|380)\b/);
  });

  it('falls back to what the shop can work out if the customer\u2019s sentence was not caught', () => {
    const { g } = sendTwo();
    const v = g.view();
    const bare = Object.fromEntries(v.jobs.filter(j => j.status === 'lost').map(j => [j.id, { turn: 1, text: '' }]));
    const rows = quoteRows(v, bare);
    expect(rows[0]!.why).toMatch(/after its need day/);
    expect(rows[1]!.why).toBe('the price is more than it will pay');
  });
});

describe('owed to the shop', () => {
  it('lists each unpaid invoice with who owes it, how much and the day it is due, soonest first', () => {
    const g = createSource(1);
    for (const j of g.view().jobs) g.submit({ type: 'release', job: j.id, lotSize: 12, platesPerLot: 1 });
    for (let w = 0; w < 5; w++) week(g);
    const v = g.view();
    const rows = owedRows(v);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.reduce((a, r) => a + r.amount, 0)).toBe(v.receivables.reduce((a, r) => a + r.amount, 0));
    for (const r of rows) {
      const job = v.jobs.find(j => j.id === r.job)!;
      expect(job.status).toBe('shipped');
      expect(r.customer).toBe(v.customers.find(c => c.id === job.customer)!.name);
      // What shipped, less what the customer has reported defective (the same as the order when nothing was lost).
      expect(r.amount).toBe(((job.shippedQuantity ?? job.quantity) - (job.escapesReported ?? 0)) * job.pricePerPart);
      expect(r.dueDay).toBe(job.shippedDay! + 30);
      expect(r.inDays).toBe(r.dueDay - v.day);
    }
    expect(rows.map(r => r.dueDay)).toEqual([...rows.map(r => r.dueDay)].sort((a, b) => a - b));
  });
});

describe('the cash timeline against the sim\u2019s ledger', () => {
  it('projects each invoice in the week it is due, then shows the same money as a receipt, once', () => {
    const g = createSource(1);
    for (const j of g.view().jobs) g.submit({ type: 'release', job: j.id, lotSize: 12, platesPerLot: 1 });
    let checkedProjection = 0, checkedReceipt = 0;
    const endCash: number[] = [];
    for (let w = 1; w <= 12; w++) {
      week(g);
      const v = g.view();
      const weeks = cashWeeks(v, 9);
      const ledgerSum = (turn: number, sign: 1 | -1) => v.ledger.filter(e => e.turn === turn && Math.sign(e.amount) === sign).reduce((a, e) => a + e.amount, 0);
      // Cash at the end of the week just finished: today's cash less anything dated in the new week.
      endCash[w] = v.cash - v.ledger.filter(e => e.turn === v.turn).reduce((a, e) => a + e.amount, 0);
      // Every finished week on the chart is the ledger for that week, and its line is the cash the sim had.
      for (let t = 1; t < v.turn; t++) {
        expect(weeks[t - 1]).toMatchObject({ t, future: false, out: ledgerSum(t, -1), inn: ledgerSum(t, 1) });
        expect(weeks[t - 1]!.cash, `cash at the end of week ${t}, seen in week ${v.turn}`).toBeCloseTo(endCash[t]!, 6);
      }
      // Every unpaid invoice is money in, in the week of its due day.
      for (const r of v.receivables) {
        const wk = weeks.find(x => x.t === turnOfDay(r.dueDay));
        if (!wk) continue;
        expect(wk.future).toBe(true);
        expect(wk.inn).toBeGreaterThanOrEqual(r.amount);
        checkedProjection += 1;
      }
      // A paid invoice is in the ledger in that same week and no longer projected.
      for (const e of v.ledger.filter(x => x.kind === 'receipt')) {
        const job = v.jobs.find(j => j.id === e.job)!;
        expect(job.status).toBe('paid');
        expect(e.turn).toBe(turnOfDay(job.shippedDay! + 30));
        expect(v.receivables.some(r => r.job === e.job)).toBe(false);
        checkedReceipt += 1;
      }
      // Money in across the whole chart is the receipts so far plus what is still owed and due inside it.
      const horizon = v.turn + 9;
      const received = v.ledger.filter(e => e.kind === 'receipt').reduce((a, e) => a + e.amount, 0);
      const owedInside = v.receivables.filter(r => turnOfDay(r.dueDay) <= horizon && turnOfDay(r.dueDay) >= v.turn).reduce((a, r) => a + r.amount, 0);
      expect(weeks.reduce((a, x) => a + x.inn, 0)).toBe(received + owedInside);
    }
    expect(checkedProjection).toBeGreaterThan(5);
    expect(checkedReceipt).toBeGreaterThan(3);
  });
});
