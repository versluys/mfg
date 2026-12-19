// The dashboard (issue #39): cash in and out this game week and cash now, scrap, the bottleneck, and
// days to the customer's need day for every open job. A box beside the floor on desktop, a compact
// strip under the header on a phone. Plain numbers read from the view; no advice, no game rules.
import type { Job, ShopView } from '../shared/game';
import { h, num, pct, stacked, usd } from './dom';
import { familyColor, partsNoun, shortName } from './palette';
import { weeklyHours } from './quote-math';

/** Money in and out since the start of the current game week, from the ledger. */
export function weekCash(view: ShopView): { inn: number; out: number } {
  let inn = 0, out = 0;
  for (const e of view.ledger) {
    if (e.turn !== view.turn) continue;
    if (e.amount > 0) inn += e.amount; else out -= e.amount;
  }
  return { inn, out };
}

/** Jobs still to ship, closest to their need day first. */
export function openJobs(view: ShopView): Job[] {
  return view.jobs
    .filter(j => j.status === 'won' || j.status === 'released' || j.status === 'short')
    .sort((a, b) => (a.needDay ?? a.promiseDay) - (b.needDay ?? b.promiseDay));
}

/** Need day minus today. Negative once the need day has passed. */
export function daysToNeed(view: ShopView, job: Job): number | null {
  return job.needDay === undefined ? null : job.needDay - view.day;
}

function needText(d: number | null): string {
  if (d === null) return 'need day not set';
  if (d === 0) return 'needed today';
  return d > 0 ? `need in ${d} d` : `${-d} d past need`;
}

/** The bottleneck and how many weeks of its hours are ahead of it (waiting, plus coming back when known). */
export function bottleneckInfo(view: ShopView): { name: string; weeks: number | null } | null {
  const st = view.stations.find(x => x.id === view.bottleneck);
  if (!st) return null;
  const load = view.loads.find(l => l.station === st.id);
  const cap = weeklyHours(view, st);
  const hours = load?.forwardHours ?? load?.queueHours ?? 0;
  return { name: shortName(st.name), weeks: cap > 0 ? hours / cap : null };
}

/** Scrapped parts per job at the start of the current week, kept by the UI to show this week's scrap. */
export class ScrapWeek {
  private turn = -1;
  private base = new Map<string, number>();
  observe(view: ShopView): void {
    if (view.turn === this.turn) return;
    this.turn = view.turn;
    this.base = new Map(view.jobs.map(j => [j.id, j.scrappedParts ?? 0]));
  }
  thisWeek(view: ShopView): number {
    return view.jobs.reduce((a, j) => a + Math.max(0, (j.scrappedParts ?? 0) - (this.base.get(j.id) ?? 0)), 0);
  }
}

const RELEASED = new Set(['released', 'short', 'shipped', 'paid']);

/** True once the sim reports scrap: a job carries a count, or the shop has a yield record. */
function hasScrapData(view: ShopView): boolean {
  return view.yield !== undefined || view.jobs.some(j => j.scrappedParts !== undefined);
}

function jobScrap(job: Job, known: boolean): string {
  if (!RELEASED.has(job.status)) return 'not released';
  // With a yield record, a job with no count has had no scrap found; without one, nothing is known.
  if (job.scrappedParts === undefined && !known) return 'no data yet';
  const started = job.quantity + (job.remadeParts ?? 0);
  const n = job.scrappedParts ?? 0;
  return `${n} of ${started}, ${pct(started ? n / started : 0)}`;
}

export function dashboardKey(view: ShopView): string {
  const bn = bottleneckInfo(view);
  return `${view.turn}|${view.day}|${view.cash}|${view.bottleneck}|${bn?.weeks?.toFixed(1)}|${view.ledger.length}|` +
    view.jobs.map(j => `${j.id}:${j.status}:${j.scrappedParts ?? '-'}`).join(',');
}

export function dashboard(view: ShopView, scrap: ScrapWeek): HTMLElement {
  const wk = weekCash(view);
  const bn = bottleneckInfo(view);
  const owed = view.receivables.reduce((a, r) => a + r.amount, 0);
  const released = view.jobs.filter(j => RELEASED.has(j.status));
  const relParts = released.reduce((a, j) => a + j.quantity + (j.remadeParts ?? 0), 0);
  const scrapped = released.reduce((a, j) => a + (j.scrappedParts ?? 0), 0);

  const jobs = openJobs(view);
  const rows = jobs.map(j => {
    const fam = view.families.find(f => f.id === j.family);
    const d = daysToNeed(view, j);
    return h('tr', {},
      h('td', { class: 'nowrap' }, h('span', { class: 'swatch', style: `background:${familyColor(view, j.family)}` }), ` ${j.id}`),
      h('td', {}, `${j.quantity} ${partsNoun(fam, j.quantity)}`),
      h('td', { class: `num${d !== null && d < 0 ? ' over' : ''}` }, needText(d)),
      h('td', { class: 'num' }, j.needDay !== undefined && j.promiseDay !== j.needDay ? `day ${j.promiseDay}` : ''),
      // Per-job scrap shows once the sim reports it; until then the shop line says there is no data.
      hasScrapData(view) ? h('td', { class: 'num' }, jobScrap(j, view.yield !== undefined)) : null);
  });

  return h('section', { class: 'panel dashbox', 'aria-label': 'Dashboard' },
    h('div', { class: 'dashcash' },
      h('div', {},
        h('h2', {}, `Week ${view.turn} so far`),
        h('dl', { class: 'facts tight' },
          h('dt', {}, 'Cash in'), h('dd', { class: 'num' }, usd(wk.inn)),
          h('dt', {}, 'Cash out'), h('dd', { class: 'num' }, usd(wk.out)))),
      h('div', { class: 'cashnow' },
        h('h2', {}, 'Cash now'),
        h('div', { class: `big num${view.cash < 0 ? ' over' : ''}` }, usd(view.cash)),
        h('div', { class: 'small muted', title: 'Delivered and invoiced, paid net-30: 30 days after delivery' }, `owed to shop ${usd(owed)}`))),
    h('dl', { class: 'facts' },
      h('dt', { title: 'Bottleneck: the station with the most work waiting now plus work coming back from lots already released, measured against its weekly hours.' }, 'Bottleneck'),
      h('dd', { class: bn ? 'over' : '' }, bn ? `${bn.name}${bn.weeks !== null ? `, ${num(bn.weeks, 1)} wk of its hours ahead` : ', no crew'}` : 'none, no work waiting'),
      h('dt', { title: 'Scrapped parts divided by parts released' }, 'Scrap'),
      h('dd', {}, hasScrapData(view)
        ? `${scrap.thisWeek(view)} parts this week; ${scrapped} of ${relParts} released, ${relParts ? pct(scrapped / relParts) : '0%'}`
        : 'no scrap data yet')),
    rows.length
      ? stacked(h('table', { class: 'tbl dashjobs' },
        h('thead', {}, h('tr', {},
          h('th', {}, 'Job'), h('th', {}, 'Parts'),
          h('th', { class: 'num', title: 'Customer\u2019s need day minus today' }, 'Need in'),
          h('th', { class: 'num', title: 'The day promised to the customer, shown when it differs from the need day' }, 'Promise'),
          hasScrapData(view) ? h('th', { class: 'num', title: 'Scrapped parts divided by parts released' }, 'Scrap') : null)),
        h('tbody', {}, rows)))
      : h('p', { class: 'muted' }, 'No open jobs.'));
}

/** The phone's always-visible strip: cash now, this week's flows, the bottleneck, the job closest to its need day. */
export function dashStrip(view: ShopView): HTMLElement[] {
  const wk = weekCash(view);
  const bn = bottleneckInfo(view);
  const first = openJobs(view)[0];
  const d = first ? daysToNeed(view, first) : null;
  const short = view.jobs.filter(j => j.status === 'short').length;
  return [
    h('span', { class: 'ds' }, h('b', { class: `num${view.cash < 0 ? ' over' : ''}` }, usd(view.cash)), h('small', {}, ' cash')),
    // A job short at the dock waits for the player; say so where a phone shows it without opening anything.
    short > 0 ? h('span', { class: 'ds over' }, `${short} job${short === 1 ? '' : 's'} short`) : null,
    h('span', { class: 'ds' }, h('small', {}, `wk ${view.turn} in `), h('span', { class: 'num' }, usd(wk.inn)), h('small', {}, ' out '), h('span', { class: 'num' }, usd(wk.out))),
    h('span', { class: `ds${bn ? ' over' : ''}` }, h('small', {}, 'bottleneck '), bn ? `${bn.name}${bn.weeks !== null ? ` ${num(bn.weeks, 1)} wk` : ''}` : 'none'),
    first ? h('span', { class: `ds${d !== null && d < 0 ? ' over' : ''}` }, h('span', { class: 'swatch', style: `background:${familyColor(view, first.family)}` }), ` ${first.id} `, needText(d)) : null,
  ].filter((x): x is HTMLElement => x !== null);
}
