// Side panels on the live screen: the station inspector (queue order, inspection sampling) and the
// job list (where each job's lots are, promise dates, release). Every change goes out as a move.
import type { ShopMove, ShopView } from '../shared/game';
import { annotate, h, num, pct, usd } from './dom';
import { jobColor } from './floor';
import { rateOf, weeklyHours } from './quote-math';

type Submit = (m: ShopMove) => void;

/** True when the game has no jobs and no offers at all, so there is nothing to release or quote. */
export function emptyBook(view: ShopView): boolean {
  return view.jobs.length === 0 && view.offers.length === 0;
}

export const EMPTY_BOOK = 'No jobs and no offers. The starting shop\u2019s opening book is empty in this build, so there is nothing to release or quote and the shop will sit idle while the clock runs.';

export function inspectorKey(view: ShopView, id: string | null): string {
  const lots = view.lots.filter(l => l.station === id).map(l => l.id).join(',');
  const st = view.stations.find(x => x.id === id);
  const crew = view.crew[id ?? ''] ?? 0;
  const q = view.loads.find(l => l.station === id)?.queueHours ?? 0;
  return `${id}|${lots}|${view.turn}|${view.bottleneck}|${st?.hoursPerTurn}|${crew}|${q.toFixed(1)}|${view.inspectionSampling[id ?? ''] ?? ''}`;
}

export function inspector(view: ShopView, id: string | null, submit: Submit): HTMLElement {
  const st = view.stations.find(x => x.id === id);
  if (!st) return h('section', { class: 'panel' }, h('h2', {}, 'Station'), h('p', { class: 'muted' }, 'Select a station on the floor.'));
  const load = view.loads.find(l => l.station === st.id);
  const q = load?.queueHours ?? 0;
  const lots = view.lots.filter(l => l.station === st.id);
  const cap = weeklyHours(view, st);
  const rate = rateOf(view, st);
  const crew = view.crew[st.id] ?? 0;

  const move = (from: number, to: number) => {
    const ids = lots.map(l => l.id);
    const [x] = ids.splice(from, 1);
    if (x === undefined) return;
    ids.splice(to, 0, x);
    submit({ type: 'reorder-queue', station: st.id, lots: ids });
  };

  const rows = lots.map((lot, i) => {
    const job = view.jobs.find(j => j.id === lot.job);
    const fam = view.families.find(f => f.id === job?.family);
    const step = fam?.route[lot.step];
    const hours = step ? st.setupHours + lot.quantity * step.hoursPerPart : 0;
    return h('tr', {},
      h('td', { class: 'nowrap' }, h('span', { class: 'swatch', style: `background:${jobColor(view, lot.job)}` }), ` ${lot.job}`),
      h('td', {}, `${lot.quantity} ${fam?.name.toLowerCase() ?? ''}`),
      h('td', { class: 'num' }, st.cycleHours ? '' : num(hours)),
      h('td', { class: 'num' }, job ? `day ${job.promiseDay}` : ''),
      h('td', { class: 'btns' },
        h('button', { type: 'button', class: 'mini', disabled: i === 0, title: `Move ${lot.id} up the queue`, 'aria-label': `Move ${lot.id} up`, onclick: () => move(i, i - 1) }, '\u25B2'),
        h('button', { type: 'button', class: 'mini', disabled: i === lots.length - 1, title: `Move ${lot.id} down the queue`, 'aria-label': `Move ${lot.id} down`, onclick: () => move(i, i + 1) }, '\u25BC')));
  });

  const section = h('section', { class: 'panel' },
    h('h2', {}, annotate(st.name), view.bottleneck === st.id ? h('span', { class: 'pill', title: 'Largest queue relative to its weekly hours' }, 'Bottleneck') : null),
    h('dl', { class: 'facts' },
      h('dt', {}, 'Crew'), h('dd', {}, st.needsOperator ? `${crew} ${crew === 1 ? 'person' : 'people'}, ${st.hoursPerTurn} h a week each on one shift` : 'runs unattended'),
      h('dt', {}, 'Hours a week'), h('dd', {}, `${cap} h`),
      h('dt', {}, 'Setup'), h('dd', {}, `${st.setupHours} h on a change of ${st.setupOn === 'material' ? 'material' : 'part family'}`),
      st.cycleHours ? [h('dt', {}, 'Batch'), h('dd', {}, `${st.batchSize} parts per ${st.cycleHours} h cycle`)] : null,
      h('dt', {}, 'Cost'), h('dd', {}, `${usd(st.costPerTurn)} a week = ${usd(rate)} per available hour`),
      h('dt', {}, 'Queue'), h('dd', {}, `${num(q)} h in ${lots.length} lot${lots.length === 1 ? '' : 's'} ${cap > 0 ? ` = ${num(q / cap, 2)} weeks of its hours` : ''}`),
      h('dt', {}, 'Last week'), h('dd', {}, `busy ${pct(load?.utilization ?? 0)} of the hours it had`)),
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
  return section;
}

export function jobsKey(view: ShopView): string {
  return view.jobs.map(j => `${j.id}:${j.status}`).join(',') + '|' + view.lots.map(l => `${l.id}@${l.station}`).join(',') + `|${view.day}`;
}

export function jobsPanel(view: ShopView, submit: Submit): HTMLElement {
  const open = view.jobs.filter(j => j.status !== 'paid' && j.status !== 'lost' && j.status !== 'quoted');
  const rows = open.map(job => {
    const fam = view.families.find(f => f.id === job.family);
    const lots = view.lots.filter(l => l.job === job.id);
    let where: Node | string = '';
    if (job.status === 'shipped') where = `shipped day ${job.shippedDay}`;
    else if (job.status === 'won') {
      const size = h('input', { type: 'number', min: 1, max: job.quantity, value: job.quantity, class: 'lotsize', 'aria-label': `Lot size for ${job.id}`, title: 'Parts per lot' });
      where = h('span', {}, 'not released ',
        size,
        h('button', { type: 'button', class: 'mini wide', title: `Release ${job.id}: material is paid now`, onclick: () => submit({ type: 'release', job: job.id, lotSize: Math.max(1, Number(size.value) || job.quantity) }) }, 'Release'));
    } else {
      const steps = fam?.route.length ?? 0;
      where = lots.map(l => {
        if (l.step >= steps) return `${l.quantity} through all ${steps} steps, not shipped`;
        const st = view.stations.find(x => x.id === l.station);
        return `${l.quantity} at ${st?.name ?? 'an outside process'} (step ${l.step + 1} of ${steps})`;
      }).join('; ');
    }
    const left = job.promiseDay - view.day;
    const due = job.status === 'shipped' ? '' : left > 0 ? `${left} d left` : left === 0 ? 'due today' : `${-left} d past`;
    return h('tr', {},
      h('td', { class: 'nowrap' }, h('span', { class: 'swatch', style: `background:${jobColor(view, job.id)}` }), ` ${job.id}`),
      h('td', {}, `${job.quantity} ${fam?.name.toLowerCase() ?? ''}`),
      h('td', { class: 'num' }, `day ${job.promiseDay}`, h('br'), h('span', { class: left < 0 && job.status !== 'shipped' ? 'small over' : 'small muted' }, due)),
      h('td', { class: 'where' }, where));
  });
  return h('section', { class: 'panel' },
    h('h2', {}, 'Jobs'),
    rows.length
      ? h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, 'Job'), h('th', {}, 'Parts'), h('th', { class: 'num' }, 'Promise'), h('th', {}, 'Where'))), h('tbody', {}, rows))
      : h('p', { class: emptyBook(view) ? 'emptybook' : 'muted' }, emptyBook(view) ? EMPTY_BOOK : 'No open jobs.'));
}
