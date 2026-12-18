// The shop's own quote log and its list of unpaid invoices (issue #48). Display arithmetic and
// bookkeeping only, from what the ShopView shows: jobs, receivables and the sim's account of the
// week. No game rules. The customer's maximum price is never in the view, so it cannot appear here.
import type { Job, ShopView } from '../shared/game';

/** The customer's answer to one quote, kept by the UI because the sim's account is cleared when the clock resumes. */
export interface QuoteAnswer {
  /** The week review the quote was sent in. */
  turn: number;
  /** The sim's own sentence about the answer. */
  text: string;
}

export interface QuoteRow {
  job: Job;
  customer: string;
  won: boolean;
  /** For a lost quote: the reason the customer gave, in the sim's words where they were caught. */
  why: string;
  turn: number;
}

const answerFor = (events: string[], id: string): string | undefined =>
  events.find(e => e.includes(`the quote for ${id}:`) || e.includes(`the quote for ${id} (`));

/**
 * Catch the answer to every quote sent in this review from the sim's account, before the clock
 * resumes and the account is cleared. Called on every draw of the review; a quote is noted once.
 */
export function noteAnswers(view: ShopView, answers: Record<string, QuoteAnswer>): void {
  for (const j of view.jobs) {
    if (answers[j.id]) continue;
    const text = answerFor(view.lastTurnEvents, j.id);
    if (text) answers[j.id] = { turn: view.turn, text };
  }
}

/**
 * The quotes the shop has sent, newest first, or only those sent in one review. A lost quote shows
 * what the customer said. If that sentence was not caught, the row falls back to what the shop can
 * work out itself: a promise after the need day loses on the date, otherwise the price was too high.
 */
export function quoteRows(view: ShopView, answers: Record<string, QuoteAnswer>, turn?: number): QuoteRow[] {
  const rows: QuoteRow[] = [];
  for (const job of view.jobs) {
    const a = answers[job.id];
    if (!a || (turn !== undefined && a.turn !== turn)) continue;
    const won = job.status !== 'lost';
    const said = a.text.includes('): ') ? a.text.slice(a.text.indexOf('): ') + 3).replace(/\.$/, '') : '';
    const own = job.promiseDay > (job.needDay ?? Infinity) ? `the promise is after its need day ${job.needDay}` : 'the price is more than it will pay';
    rows.push({ job, customer: view.customers.find(c => c.id === job.customer)?.name ?? job.customer, won, why: won ? '' : said || own, turn: a.turn });
  }
  return rows.reverse();
}

export interface OwedRow {
  job: string;
  customer: string;
  amount: number;
  shippedDay: number | undefined;
  dueDay: number;
  /** Days from today until it is due. */
  inDays: number;
}

/** What customers owe the shop, soonest first: one row per unpaid invoice. */
export function owedRows(view: ShopView): OwedRow[] {
  return view.receivables
    .map(r => {
      const job = view.jobs.find(j => j.id === r.job);
      return {
        job: r.job,
        customer: view.customers.find(c => c.id === job?.customer)?.name ?? job?.customer ?? '',
        amount: r.amount,
        shippedDay: job?.shippedDay,
        dueDay: r.dueDay,
        inDays: r.dueDay - view.day,
      };
    })
    .sort((a, b) => a.dueDay - b.dueDay);
}
