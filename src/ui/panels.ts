// Side panels on the live screen: the station inspector (queue order, inspection sampling) and the
// job list (where each job's lots are, promise dates, release). Every change goes out as a move.
import type { JobProjection, ShopMove, ShopView } from '../shared/game';
import { annotate, h, num, pct, stacked, usd } from './dom';
import { jobColor, partsNoun, shortName } from './palette';
import { crewText } from './load';
import { overtimeKey, overtimeSwitch } from './overtime';
import { rateOf, weeklyHours } from './quote-math';
import { choiceBox } from './short';
import { shortText } from './short-model';
import { outlookOf } from './watch-model';

type Submit = (m: ShopMove) => void;
type Preview = (m: ShopMove) => ShopView | string;

/** True when the game has no jobs and no offers at all, so there is nothing to release or quote. */
export function emptyBook(view: ShopView): boolean {
  return view.jobs.length === 0 && view.offers.length === 0;
}

/** What the bottleneck mark means, everywhere it appears. */
export const BN_TIP = 'Bottleneck: the station with the most work waiting now plus work coming back from lots already released, measured against its weekly hours.';

export const EMPTY_BOOK = 'No jobs and no offers. The starting shop\u2019s opening book is empty in this build, so there is nothing to release or quote and the shop will sit idle while the clock runs.';

export function inspectorKey(view: ShopView, id: string | null): string {
  const lots = view.lots.filter(l => l.station === id).map(l => l.id).join(',');
  const st = view.stations.find(x => x.id === id);
  const crew = view.crew[id ?? ''] ?? 0;
  const load = view.loads.find(l => l.station === id);
  const q = load?.queueHours ?? 0;
  return `${id}|${(load?.forwardHours ?? -1).toFixed(1)}|${pct(load?.utilization ?? 0)}|${lots}|${view.turn}|${view.bottleneck}|${st?.hoursPerTurn}|${crew}|${q.toFixed(1)}|${view.inspectionSampling[id ?? ''] ?? ''}|${overtimeKey(view, id)}`;
}

export function inspector(view: ShopView, id: string | null, submit: Submit): HTMLElement {
  const st = view.stations.find(x => x.id === id);
  if (!st) return h('section', { class: 'panel' }, h('h2', {}, 'Station'), h('p', { class: 'muted' }, 'Select a station on the floor.'));
  const load = view.loads.find(l => l.station === st.id);
  const q = load?.queueHours ?? 0;
  const lots = view.lots.filter(l => l.station === st.id);
  const cap = weeklyHours(view, st);
  const rate = rateOf(view, st);
  const wages = view.labor?.find(l => l.station === st.id)?.wagesPerTurn ?? 0;

  // The sim takes a new order for the lots that are waiting only; a lot in work stays where it is.
  const waiting = lots.filter(l => !l.inWork).map(l => l.id);
  const move = (from: number, to: number) => {
    const ids = [...waiting];
    const [x] = ids.splice(from, 1);
    if (x === undefined) return;
    ids.splice(to, 0, x);
    submit({ type: 'reorder-queue', station: st.id, lots: ids });
  };

  const rows = lots.map(lot => {
    const i = waiting.indexOf(lot.id);
    const job = view.jobs.find(j => j.id === lot.job);
    const fam = view.families.find(f => f.id === job?.family);
    const step = fam?.route[lot.step];
    const hours = step ? st.setupHours + lot.quantity * step.hoursPerPart : 0;
    return h('tr', {},
      h('td', { class: 'nowrap' }, h('span', { class: 'swatch', style: `background:${jobColor(view, lot.job)}` }), ` ${lot.job}`),
      h('td', {}, `${lot.quantity} ${partsNoun(fam, lot.quantity)}`),
      h('td', { class: 'num' }, st.cycleHours ? '' : num(hours)),
      h('td', { class: 'num' }, job ? `day ${job.promiseDay}` : ''),
      lot.inWork
        ? h('td', { class: 'small muted nowrap' }, 'in work')
        : h('td', { class: 'btns' },
          h('button', { type: 'button', class: 'mini', disabled: i <= 0, title: `Move ${lot.id} up the queue`, 'aria-label': `Move ${lot.id} up`, onclick: () => move(i, i - 1) }, '\u25B2'),
          h('button', { type: 'button', class: 'mini', disabled: i === waiting.length - 1, title: `Move ${lot.id} down the queue`, 'aria-label': `Move ${lot.id} down`, onclick: () => move(i, i + 1) }, '\u25BC')));
  });

  const fwd = load?.forwardHours;
  const back = fwd !== undefined ? Math.max(0, fwd - q) : null;
  const wk = (hrs: number) => (cap > 0 ? ` = ${num(hrs / cap, 2)} weeks of its hours` : '');
  const isBn = view.bottleneck === st.id;
  const section = h('section', { class: `panel${isBn ? ' isbn' : ''}` },
    h('h2', {}, annotate(shortName(st.name)), isBn ? h('span', { class: 'pill', title: BN_TIP }, 'Bottleneck') : null),
    st.name !== shortName(st.name) ? h('p', { class: 'small muted sub' }, annotate(st.name)) : null,
    h('dl', { class: 'facts' },
      h('dt', {}, 'Waiting now'), h('dd', { class: cap > 0 && q > cap ? 'over' : '' }, `${num(q)} h in ${lots.length} lot${lots.length === 1 ? '' : 's'}${wk(q)}`),
      back !== null ? [h('dt', { title: 'Work that lots already released will bring back to this station later, for example a plate returning to the bench after the furnace' }, 'Coming back'), h('dd', {}, `${num(back)} h${wk(back)}`)] : null,
      h('dt', {}, 'Hours a week'), h('dd', {}, cap > 0 ? (st.crewFrom !== undefined ? `up to ${cap} h, shared` : `${cap} h`) : 'none, no crew'),
      h('dt', {}, 'Crew'), h('dd', {}, !st.needsOperator ? 'runs unattended' : st.crewFrom !== undefined ? crewText(view, st) : `${crewText(view, st)}, ${st.hoursPerTurn} h a week each`),
      h('dt', {}, 'Last week'), h('dd', {}, `busy ${pct(load?.utilization ?? 0)} of the hours it had`),
      h('dt', {}, 'Setup'), h('dd', {}, `${st.setupHours} h on a change of ${st.setupOn === 'material' ? 'material' : 'part family'}`),
      st.cycleHours ? [h('dt', {}, 'Batch'), h('dd', {}, `${st.batchSize} parts per ${st.cycleHours} h cycle`)] : null,
      h('dt', {}, 'Cost'), h('dd', {}, `${usd(st.costPerTurn)} a week for the station${wages > 0 ? `, ${usd(wages)} in wages` : ''} = ${usd(rate)} per available hour`)),
    lots.length
      ? h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Job'), h('th', {}, 'Lot'), h('th', { class: 'num' }, 'Hours'), h('th', { class: 'num' }, 'Promise'), h('th', {}, 'Order'))),
        h('tbody', {}, rows))
      : h('p', { class: 'muted' }, 'Queue empty.'),
    lots.length ? h('p', { class: 'small muted' }, 'Top row is first in line.') : null);

  if (st.kind === 'inspection') {
    const share = view.inspectionSampling[st.id] ?? 1;
    const out = h('output', {}, pct(share));
    const input = h('input', {
      type: 'range', min: 0, max: 100, step: 5, value: Math.round(share * 100), 'aria-label': 'Share of parts inspected',
      oninput: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value) / 100;
        out.textContent = pct(v);
        submit({ type: 'set-sampling', station: st.id, share: v });
      },
    });
    section.append(h('label', { class: 'slider' }, 'Share of parts inspected ', input, ' ', out));
  }
  const ot = overtimeSwitch(view, st, submit);
  if (ot) section.append(ot);
  return section;
}

/** What the arrow under a job's promise means. */
const PROJECTION_TIP = 'The day the sim projects this job to ship, with the shop as it is set up now and nothing more scrapped.';

export function jobsKey(view: ShopView, projections: JobProjection[] = []): string {
  return projections.map(p => `${p.job}>${p.shipDay}`).join(',') + '|' + view.jobs.map(j => `${j.id}:${j.status}:${j.scrappedParts ?? 0}:${j.remadeParts ?? 0}`).join(',') + '|' + view.lots.map(l => `${l.id}@${l.station}`).join(',') + `|${view.day}`;
}

export function jobsPanel(view: ShopView, submit: Submit, preview: Preview, projections: JobProjection[] = []): HTMLElement {
  const open = view.jobs.filter(j => j.status !== 'paid' && j.status !== 'lost' && j.status !== 'quoted');
  const rows = open.map(job => {
    const fam = view.families.find(f => f.id === job.family);
    const lots = view.lots.filter(l => l.job === job.id);
    let where: Node | string = '';
    if (job.status === 'shipped') {
      const owed = view.receivables.find(r => r.job === job.id);
      const cust = view.customers.find(c => c.id === job.customer)?.name ?? job.customer;
      where = `shipped day ${job.shippedDay}` + (owed ? `. ${cust} owes ${usd(owed.amount)}, due day ${owed.dueDay}` : '');
    }
    else if (job.status === 'won') where = releaseBox(view, job.id, submit);
    else if (job.status === 'short') {
      // Scrap left it short: it waits for the player (Eric, Dec 18).
      where = h('div', {}, h('span', { class: 'over' }, 'Short. '), shortText(view, job), choiceBox(view, job, submit, preview));
    }
    else {
      const steps = fam?.route.length ?? 0;
      // Lots at the same place and step are counted together.
      const groups = new Map<string, { parts: number; lots: number; text: string }>();
      for (const l of lots) {
        const st = view.stations.find(x => x.id === l.station);
        const key = `${l.station}|${l.step}`;
        const text = l.step >= steps ? `through all ${steps} steps, not shipped` : `at ${st ? shortName(st.name) : 'an outside process'}, step ${l.step + 1} of ${steps}`;
        const g = groups.get(key) ?? { parts: 0, lots: 0, text };
        g.parts += l.quantity; g.lots += 1;
        groups.set(key, g);
      }
      const text = [...groups.values()].map(g => `${g.parts} ${g.text}${g.lots > 1 ? ` (${g.lots} lots)` : ''}`).join('; ');
      const scrapped = job.scrappedParts ?? 0;
      // Scrap found so far, and the choice to remake it before the rest is done.
      const box = scrapped > 0 ? choiceBox(view, job, submit, preview) : null;
      where = scrapped > 0 ? h('div', {}, `${text}. ${scrapped} scrapped so far.`, box) : text;
    }
    const left = job.promiseDay - view.day;
    const short = job.status === 'short';
    const due = job.status === 'shipped' ? '' : left > 0 ? `${left} d left` : left === 0 ? 'due today' : `${-left} d past`;
    // Where the sim projects the job against its promise (issue #97).
    const look = outlookOf(view, projections, job.id);
    return h('tr', { class: short ? 'shortjob' : '' },
      h('td', { class: 'nowrap' }, h('span', { class: 'swatch', style: `background:${jobColor(view, job.id)}` }), ` ${job.id}`),
      h('td', {}, `${job.quantity} ${partsNoun(fam, job.quantity)}`),
      h('td', { class: 'num' }, `day ${job.promiseDay}`, h('br'), h('span', { class: left < 0 && job.status !== 'shipped' ? 'small over' : 'small muted' }, due),
        look ? [h('br'), h('span', { class: look.daysLate > 0 ? 'small over outlook' : 'small muted outlook', title: PROJECTION_TIP }, `\u2192 ${look.text}`)] : null),
      h('td', { class: 'where' }, where));
  });
  return h('section', { class: 'panel' },
    h('h2', {}, 'Jobs'),
    rows.length
      ? stacked(h('table', { class: 'tbl stack cards' }, h('thead', {}, h('tr', {}, h('th', {}, 'Job'), h('th', {}, 'Parts'), h('th', { class: 'num' }, 'Promise'), h('th', {}, 'Where'))), h('tbody', {}, rows)))
      : h('p', { class: emptyBook(view) ? 'emptybook' : 'muted' }, emptyBook(view) ? EMPTY_BOOK : 'No open jobs.'));
}

/**
 * Release box (issue #38). A family printed on build plates releases in whole plates per lot, default
 * 1, with the parts count beside it. The move carries platesPerLot and the equivalent lotSize, so it
 * works whether or not the sim reads plates yet. Families with no plate keep a parts box.
 */
/** What the player typed in each release box, kept across redraws while the clock runs. */
const chosen = new Map<string, number>();

export function releaseBox(view: ShopView, jobId: string, submit: Submit): HTMLElement {
  const job = view.jobs.find(j => j.id === jobId);
  if (!job) return h('span');
  const fam = view.families.find(f => f.id === job.family);
  const material = (fam?.materialCostPerPart ?? 0) * job.quantity;
  const ppp = fam?.partsPerPlate;
  const btn = h('button', { type: 'button', class: 'mini wide release', title: `Release ${job.id}: material ${usd(material)} is paid on release` }, 'Release');
  if (ppp && ppp > 0) {
    const maxPlates = Math.max(1, Math.ceil(job.quantity / ppp));
    const input = h('input', { type: 'number', min: 1, max: maxPlates, step: 1, value: chosen.get(job.id) ?? 1, class: 'lotsize', inputmode: 'numeric', 'aria-label': `Build plates per lot for ${job.id}` });
    const out = h('output', { class: 'small' });
    const plates = () => Math.min(maxPlates, Math.max(1, Math.floor(Number(input.value) || 1)));
    const show = () => {
      const p = plates(), size = p * ppp, lots = Math.ceil(job.quantity / size);
      out.textContent = `${p} plate${p === 1 ? '' : 's'} = ${Math.min(size, job.quantity)} ${partsNoun(fam, Math.min(size, job.quantity))}, ${lots} lot${lots === 1 ? '' : 's'}`;
    };
    input.addEventListener('input', () => { chosen.set(job.id, plates()); show(); });
    show();
    btn.addEventListener('click', () => { const p = plates(); submit({ type: 'release', job: job.id, lotSize: p * ppp, platesPerLot: p }); });
    return h('div', { class: 'relbox' },
      h('label', {}, h('span', { class: 'small muted' }, 'Plates per lot'), input), btn, out);
  }
  const input = h('input', { type: 'number', min: 1, max: job.quantity, step: 1, value: chosen.get(job.id) ?? job.quantity, class: 'lotsize', inputmode: 'numeric', 'aria-label': `Parts per lot for ${job.id}` });
  input.addEventListener('input', () => { const n = Math.floor(Number(input.value)); if (n >= 1) chosen.set(job.id, n); });
  btn.addEventListener('click', () => submit({ type: 'release', job: job.id, lotSize: Math.max(1, Math.floor(Number(input.value) || job.quantity)) }));
  return h('div', { class: 'relbox' }, h('label', {}, h('span', { class: 'small muted' }, 'Parts per lot'), input), btn);
}
