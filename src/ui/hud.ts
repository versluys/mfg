// The station panel (issue #47): opens beside a station when it is selected on the floor or on the
// load board. It shows that station's lane (work waiting now and coming back, against its weekly
// hours) and its queue, with the reorder buttons and, at an inspection station, the sampling slider.
// The lane and the figures are updated in place and the queue rows are rebuilt only when the lots
// there change, so a button keeps its focus while the clock runs. Every change goes out as a move.
import type { ShopMove, ShopView } from '../shared/game';
import { h, num, pct } from './dom';
import { crewText, laneModel, lotHours, stationLabel, stationState, weeksText } from './load';
import { overtimeKey, overtimeSwitch } from './overtime';
import { laneKey, laneMarks, laneScale, laneTitle } from './loadboard';
import { jobColor, partsNoun } from './palette';
import { BN_TIP } from './panels';

type Submit = (m: ShopMove) => void;

export class StationHud {
  readonly el: HTMLElement;
  private title = h('strong', { class: 'hudname' });
  private pill = h('span', { class: 'pill', title: BN_TIP }, 'Bottleneck');
  private sub = h('p', { class: 'small muted hudsub' });
  private lane = h('div', { class: 'lane' });
  private say = h('p', { class: 'hudsay' });
  private queue = h('div', { class: 'hudqueue' });
  private extra = h('div', {});
  private ot = h('div', {});
  private otKey = '';
  private id: string | null = null;
  private headKey = '';
  private laneK = '';
  private rowsKey = '';

  constructor(private submit: Submit, onClose: () => void) {
    this.el = h('section', { class: 'hud', role: 'dialog', 'aria-label': 'Station' },
      h('div', { class: 'hudhead' }, this.title, this.pill,
        h('button', { type: 'button', class: 'mini wide hudclose', title: 'Close (Esc)', 'aria-label': 'Close the station panel', onclick: onClose }, 'Close')),
      this.sub,
      h('div', { class: 'hudlane' }, laneScale(), this.lane),
      this.say, this.queue, this.extra, this.ot);
    // A click inside the panel is not a click on the floor behind it.
    this.el.addEventListener('click', e => e.stopPropagation());
  }

  /** Bring the panel up to date for a station. Returns true when its height may have changed, so the floor can place it again. */
  update(view: ShopView, id: string): boolean {
    const st = view.stations.find(x => x.id === id);
    if (!st) return false;
    let resized = false;
    if (id !== this.id) { this.id = id; this.headKey = ''; this.laneK = ''; this.rowsKey = ''; this.otKey = '~'; resized = true; }
    // The overtime switch works while the clock runs, so it lives here as well as in the week review.
    const ok = overtimeKey(view, id);
    if (ok !== this.otKey) {
      this.otKey = ok;
      const box = overtimeSwitch(view, st, this.submit);
      this.ot.replaceChildren(...(box ? [box] : []));
      resized = true;
    }
    const m = laneModel(view, st);
    const state = stationState(view, st);
    const isBn = view.bottleneck === id;
    const crew = view.crew[id] ?? 0;

    const hk = `${st.name}|${isBn}|${state.text}|${crew}|${m.cap}|${crewText(view, st)}`;
    if (hk !== this.headKey) {
      this.headKey = hk;
      this.title.textContent = stationLabel(st, true);
      this.title.title = st.name;
      this.el.setAttribute('aria-label', st.name);
      this.pill.hidden = !isBn;
      this.el.classList.toggle('isbn', isBn);
      const who = st.needsOperator ? `${crewText(view, st)}, ${m.cap} h a week` : `unattended, ${m.cap} h a week`;
      const text = `${stationLabel(st)}: ${state.text}`;
      this.sub.textContent = text;
      this.sub.title = `${st.name}. ${who}.`;
      resized = true;
    }

    const lk = laneKey(m);
    if (lk !== this.laneK) {
      this.laneK = lk;
      this.lane.replaceChildren(...laneMarks(view, m));
      this.lane.title = laneTitle(m);
      const over = m.weeks === null || m.weeks > 1;
      this.say.replaceChildren(m.queue + m.back < 0.05 ? h('span', { class: 'muted' }, 'No work waiting.') : h('span', {},
        h('b', { class: 'num' }, `${num(m.queue)} h`), ' now',
        m.back > 0.05 ? [' + ', h('b', { class: 'num' }, `${num(m.back)} h`), ' coming back'] : null,
        ' = ', h('b', { class: `num${over ? ' over' : ''}` }, m.weeks === null ? 'no crew' : `${num(m.weeks, 2)} wk`)));
      this.say.title = laneTitle(m);
    }

    const here = view.lots.filter(l => l.station === id);
    const lots = [...here.filter(l => l.inWork), ...here.filter(l => !l.inWork)];
    const waiting = lots.filter(l => !l.inWork).map(l => l.id);
    const rk = `${lots.map(l => `${l.id}${l.inWork ? '*' : ''}:${l.step}`).join(',')}|${view.day}|${st.kind}`;
    if (rk !== this.rowsKey) {
      this.rowsKey = rk;
      resized = true;
      // The sim takes a new order for the lots that are waiting only; a lot in work stays where it is.
      const move = (from: number, to: number) => {
        const ids = [...waiting];
        const [x] = ids.splice(from, 1);
        if (x === undefined) return;
        ids.splice(to, 0, x);
        this.submit({ type: 'reorder-queue', station: id, lots: ids });
      };
      const rows = lots.map(lot => {
        const job = view.jobs.find(j => j.id === lot.job);
        const fam = view.families.find(f => f.id === job?.family);
        const step = fam?.route[lot.step];
        const i = waiting.indexOf(lot.id);
        const what = `${step?.label ?? step?.process ?? ''}, ${num(lotHours(view, st, lot))} h`;
        return h('div', { class: `hudrow${lot.inWork ? ' inwork' : ''}`, title: `${lot.job}: ${lot.quantity} ${partsNoun(fam, lot.quantity)} at ${what}${job ? `, promised day ${job.promiseDay}` : ''}` },
          h('span', { class: 'hudwhat' },
            h('span', { class: 'nowrap' }, h('span', { class: 'swatch', style: `background:${jobColor(view, lot.job)}` }), ` ${lot.job} `, h('b', { class: 'num' }, String(lot.quantity)), job ? h('span', { class: 'small muted' }, ` day ${job.promiseDay}`) : null),
            h('span', { class: 'small muted hudstep' }, what)),
          lot.inWork
            ? h('span', { class: 'small muted nowrap' }, 'in work')
            : h('span', { class: 'btns' },
              h('button', { type: 'button', class: 'mini', disabled: i <= 0, title: `Move ${lot.id} up the queue`, 'aria-label': `Move ${lot.id} up`, onclick: () => move(i, i - 1) }, '\u25B2'),
              h('button', { type: 'button', class: 'mini', disabled: i === waiting.length - 1, title: `Move ${lot.id} down the queue`, 'aria-label': `Move ${lot.id} down`, onclick: () => move(i, i + 1) }, '\u25BC')));
      });
      this.queue.replaceChildren(...rows);

      if (st.kind === 'inspection') {
        const share = view.inspectionSampling[id] ?? 1;
        const out = h('output', {}, pct(share));
        const input = h('input', {
          type: 'range', min: 0, max: 100, step: 5, value: Math.round(share * 100), 'aria-label': 'Share of parts inspected',
          oninput: (e: Event) => {
            const v = Number((e.target as HTMLInputElement).value) / 100;
            out.textContent = pct(v);
            this.submit({ type: 'set-sampling', station: id, share: v });
          },
        });
        this.extra.replaceChildren(h('label', { class: 'slider' }, 'Share of parts inspected ', input, ' ', out));
      } else this.extra.replaceChildren();
    }
    return resized;
  }
}
