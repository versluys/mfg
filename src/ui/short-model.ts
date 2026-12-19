// The player's choice on scrap (Eric, Dec 18: "I need to have the choice to do either option"): ship a
// short job with the good parts it has, or remake the missing ones. What each choice does is read
// from the view now and the sim's own answer to the move (source.preview), so no rule about invoices,
// the delivery record or material lives here. Runs in node; no DOM.
import type { Job, ShopMove, ShopView } from '../shared/game';
import { usd } from './dom';

export interface Choice {
  move: ShopMove;
  /** What the button says. */
  label: string;
  /** What the move does, a few words each. Facts, never advice. */
  facts: string[];
}

type Preview = (m: ShopMove) => ShopView | string;

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Good parts of a job that are through every step and waiting at the dock. */
export function atDock(view: ShopView, job: Job): number {
  const steps = view.families.find(f => f.id === job.family)?.route.length ?? 0;
  return view.lots.filter(l => l.job === job.id && l.step >= steps).reduce((n, l) => n + l.quantity, 0);
}

/** Shipping a short job as it is, or null when the sim would not ship it. */
export function shipShortChoice(before: ShopView, after: ShopView | string, job: Job): Choice | null {
  if (typeof after === 'string') return null;
  const then = after.jobs.find(j => j.id === job.id);
  if (!then || then.shippedDay === undefined || job.shippedDay !== undefined) return null;
  const shipped = then.shippedQuantity ?? job.quantity;
  const invoice = after.receivables.find(r => r.job === job.id);
  const was = before.customers.find(c => c.id === job.customer);
  const now = after.customers.find(c => c.id === job.customer);
  const facts = [
    `${shipped} of ${job.quantity} ship now`,
    invoice ? `invoice ${usd(invoice.amount)}, due day ${invoice.dueDay}` : 'nothing to invoice',
  ];
  if (was && now && was.deliveryScore !== now.deliveryScore) facts.push(`${now.name} record ${was.deliveryScore.toFixed(2)} to ${now.deliveryScore.toFixed(2)}`);
  return { move: { type: 'ship-short', job: job.id }, label: shipped > 0 ? `Ship ${shipped} short` : 'Close with nothing shipped', facts };
}

/** Remaking a job's missing parts, or null when the sim releases no make-up lot for it. */
export function remakeChoice(before: ShopView, after: ShopView | string, job: Job): Choice | null {
  if (typeof after === 'string') return null;
  const had = new Set(before.lots.map(l => l.id));
  const lot = after.lots.find(l => l.job === job.id && l.makeup === true && !had.has(l.id));
  if (!lot) return null;
  const fam = after.families.find(f => f.id === job.family);
  const first = fam?.route[lot.step];
  const facts = [
    `${plural(lot.quantity, 'new part')}${first ? `, from ${first.label ?? first.process}` : ''}`,
    `material ${usd(before.cash - after.cash)} now`,
  ];
  return { move: { type: 'remake', job: job.id }, label: `Remake ${lot.quantity}`, facts };
}

/**
 * The choices open on a job right now. A short job can be shipped short or remade. A job still on the
 * floor can be remade as soon as it has scrap the sim will replace. The sim is asked only about jobs
 * that could have a choice, since each question costs it a copy of the game.
 */
export function choicesFor(view: ShopView, job: Job, preview: Preview): Choice[] {
  const out: Choice[] = [];
  if (job.status === 'short') {
    const ship = shipShortChoice(view, preview({ type: 'ship-short', job: job.id }), job);
    if (ship) out.push(ship);
  }
  if (job.status === 'short' || (job.status === 'released' && (job.scrappedParts ?? 0) > 0)) {
    const again = remakeChoice(view, preview({ type: 'remake', job: job.id }), job);
    if (again) out.push(again);
  }
  return out;
}

/** Jobs waiting at the dock for the player to choose. */
export function shortJobs(view: ShopView): Job[] {
  return view.jobs.filter(j => j.status === 'short');
}

/** A short job in a sentence: what is at the dock and what was lost. */
export function shortText(view: ShopView, job: Job): string {
  const scrapped = job.scrappedParts ?? 0;
  return `${atDock(view, job)} of ${job.quantity} good at the dock` + (scrapped > 0 ? `, ${scrapped} scrapped` : '') + '.';
}
