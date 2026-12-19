// The job tracker's arithmetic (issue #55; Eric, Dec 18): where each lot of each job stands along its
// route from released to shipped, and the record of what has shipped. Read from the ShopView only.
// No game rules, no DOM.
import type { Job, ShopView, Station } from '../shared/game';
import { familyColor, partsNoun } from './palette';

export interface Stop {
  index: number;
  /** Short name of the step, for under the bar. */
  label: string;
  /** The step as the route names it, with the station that does it. */
  full: string;
  /** The station to open for this step: where this job's lots are for it, else the first that does the process. */
  station: Station | null;
  /** True when a station that does this step is the shop's bottleneck. */
  bottleneck: boolean;
  /** Place along the bar, 0 at Released and 1 at Shipped. */
  x: number;
  /** Names alternate between two lines so neighbors never run into each other. True for the lower line.
   *  The last stop is always on the upper line, beside "Shipped" on the lower. */
  low: boolean;
}

export type ChipState = 'waiting' | 'work' | 'out' | 'done';

export interface Chip {
  lot: string;
  quantity: number;
  /** Step the lot is waiting for or in; the route length once it has finished every step. */
  step: number;
  state: ChipState;
  /** Place along the bar: on a stop in work or out, just before it while waiting, just before Shipped when done. */
  x: number;
  /** Row above the bar. Row 0 sits on the bar and is kept for lots in work or out, on their stop.
   *  Lots that are waiting float from row 1 up, so a waiting lot never covers the one in work beside it. */
  level: number;
  /** What the chip says in words. */
  text: string;
  /** Parts back at an earlier step to fix a defect inspection found. */
  rework: boolean;
  /** A make-up lot, released to replace scrap. */
  makeup: boolean;
}

export interface TrackRow {
  job: Job;
  color: string;
  parts: string;
  stops: Stop[];
  chips: Chip[];
  /** Days from today to the promise day; negative when it has passed. */
  daysLeft: number;
  released: boolean;
  /** True when "Released" goes on the lower line of names: the line the first stop is not on. */
  startLow: boolean;
  /** True when every lot is through and scrap has left the job short: it waits for the player. */
  short: boolean;
}

/** A step's name cut to its first phrase: "stress relief on plate" gives "stress relief". */
export function shortStep(label: string): string {
  const cut = label.split(/ on | and |[:(,]/)[0]?.trim() ?? label;
  return cut.length > 0 ? cut : label;
}

/** How far before a stop a waiting lot sits, as a share of the gap between stops. */
const BEFORE = 0.46;

/** Jobs still in the shop, in the Jobs panel's order: won and not yet released, released and not yet
 *  shipped, or short at the dock. */
export function trackRows(view: ShopView): TrackRow[] {
  return view.jobs.filter(j => j.status === 'won' || j.status === 'released' || j.status === 'short').map(job => {
    const fam = view.families.find(f => f.id === job.family);
    const route = fam?.route ?? [];
    const n = route.length;
    const gap = 1 / (n + 1);
    const lots = view.lots.filter(l => l.job === job.id);
    const stops: Stop[] = route.map((step, index) => {
      const doing = view.stations.filter(st => st.process === step.process);
      const here = lots.find(l => l.step === index && l.station !== null);
      const station = doing.find(st => st.id === here?.station) ?? doing[0] ?? null;
      const name = step.label ?? step.process;
      return {
        index,
        label: shortStep(name),
        full: `Step ${index + 1} of ${n}: ${name}${station ? `, at ${station.name}` : ''}`,
        station,
        bottleneck: view.bottleneck !== null && doing.some(st => st.id === view.bottleneck),
        x: (index + 1) * gap,
        low: (n - 1 - index) % 2 === 1,
      };
    });
    const taken = new Map<string, number>();
    const chips: Chip[] = lots.map(l => {
      const done = l.step >= n;
      const state: ChipState = done ? 'done' : l.station === null ? 'out' : l.inWork ? 'work' : 'waiting';
      const stopX = (Math.min(l.step, n - 1) + 1) * gap;
      const x = done ? 1 - BEFORE * gap : state === 'waiting' ? stopX - BEFORE * gap : stopX;
      const key = x.toFixed(4);
      const level = taken.get(key) ?? (state === 'work' || state === 'out' ? 0 : 1);
      taken.set(key, level + 1);
      const what = stops[l.step]?.label ?? '';
      const kind = l.rework ? ' for rework' : l.makeup ? ' (make-up lot)' : '';
      const text = done ? (job.status === 'short' ? `${l.quantity} good, at the dock` : `${l.quantity} through every step, waiting for the rest of the job`)
        : state === 'out' ? `${l.quantity} out at ${what}${kind}`
        : state === 'work' ? `${l.quantity} in work at ${what}${kind}`
        : `${l.quantity} waiting for ${what}${kind}`;
      return { lot: l.id, quantity: l.quantity, step: l.step, state, x, level, text, rework: l.rework === true, makeup: l.makeup === true };
    });
    return { job, color: familyColor(view, job.family), parts: `${job.quantity} ${partsNoun(fam, job.quantity)}`, stops, chips, daysLeft: job.promiseDay - view.day, released: job.status !== 'won', startLow: !(stops[0]?.low ?? true), short: job.status === 'short' };
  });
}

export interface RecordRow {
  job: Job;
  color: string;
  customer: string;
  parts: string;
  shippedDay: number;
  /** Ship day minus promise day: negative is ahead of the promise, positive is after it. */
  againstPromise: number;
  /** Parts scrapped on this job, or null while the sim reports no scrap. */
  scrapped: number | null;
  /** Parts released for the job, make-up parts included. */
  started: number;
  /** Parts that shipped, and parts the customer ordered. They differ when the job shipped short. */
  shipped: number;
  ordered: number;
  /** Parts sent back for rework along the way. */
  reworked: number;
  /** Shipped parts the customer has reported defective so far. */
  escapes: number;
  paid: boolean;
  /** Invoice amount: what is owed, or what was paid. */
  amount: number | null;
  /** Day payment is due, while it is still owed. */
  dueDay: number | null;
}

/** The record of jobs that have shipped, newest first. */
export function recordRows(view: ShopView): RecordRow[] {
  return view.jobs
    .filter((j): j is Job & { shippedDay: number } => (j.status === 'shipped' || j.status === 'paid') && j.shippedDay !== undefined)
    .map(job => {
      const fam = view.families.find(f => f.id === job.family);
      const owed = view.receivables.find(r => r.job === job.id);
      const receipt = view.ledger.find(e => e.kind === 'receipt' && e.job === job.id);
      return {
        job,
        color: familyColor(view, job.family),
        customer: view.customers.find(c => c.id === job.customer)?.name ?? job.customer,
        parts: `${job.quantity} ${partsNoun(fam, job.quantity)}`,
        shippedDay: job.shippedDay,
        againstPromise: job.shippedDay - job.promiseDay,
        scrapped: job.scrappedParts ?? null,
        started: job.quantity + (job.remadeParts ?? 0),
        shipped: job.shippedQuantity ?? job.quantity,
        ordered: job.quantity,
        reworked: job.reworkedParts ?? 0,
        escapes: job.escapesReported ?? 0,
        paid: job.status === 'paid',
        amount: owed?.amount ?? receipt?.amount ?? null,
        dueDay: owed?.dueDay ?? null,
      };
    })
    .sort((a, b) => b.shippedDay - a.shippedDay);
}

export interface RecordTotals {
  shipped: number;
  /** Shipped on or before the promise day. */
  onTime: number;
  late: number;
  /** Parts scrapped across the record, or null while the sim reports no scrap. */
  scrapped: number | null;
  started: number;
  /** Jobs that shipped with fewer parts than ordered. */
  shortJobs: number;
  /** Shipped parts customers have reported defective. */
  escapes: number;
}

export function recordTotals(rows: RecordRow[]): RecordTotals {
  const known = rows.filter(r => r.scrapped !== null);
  return {
    shipped: rows.length,
    onTime: rows.filter(r => r.againstPromise <= 0).length,
    late: rows.filter(r => r.againstPromise > 0).length,
    scrapped: known.length ? known.reduce((a, r) => a + (r.scrapped ?? 0), 0) : null,
    started: known.reduce((a, r) => a + r.started, 0),
    shortJobs: rows.filter(r => r.shipped < r.ordered).length,
    escapes: rows.reduce((a, r) => a + r.escapes, 0),
  };
}

/** "3 days ahead", "on the day", "2 days after": a ship day against its promise. */
export function againstText(d: number): string {
  if (d === 0) return 'on the day';
  const n = Math.abs(d);
  return `${n} day${n === 1 ? '' : 's'} ${d < 0 ? 'ahead' : 'after'}`;
}

/** Changes whenever the tracker has something new to draw. */
export function trackerKey(view: ShopView): string {
  return `${view.day}|${view.bottleneck}|` + view.jobs.map(j => `${j.id}:${j.status}:${j.scrappedParts ?? '-'}:${j.reworkedParts ?? 0}:${j.escapesReported ?? 0}`).join(',') + '|' +
    view.lots.map(l => `${l.id}@${l.station}:${l.step}:${l.inWork ? 1 : 0}:${l.quantity}:${l.rework ? 'r' : ''}`).join(',');
}
