// The load board (issue #47): the week as a strip with the day shift light and off shift dark, and one
// lane per station on one scale. A lane's length is the work in front of that station in weeks of
// its own hours: solid for what is waiting now, split by lot, hatched for what released lots will
// bring back. That is the figure the sim ranks the bottleneck on, so the longest lane is the
// bottleneck. Rows are kept across updates so keyboard focus stays put while the clock runs.
import type { ShopView, Station } from '../shared/game';
import { SHIFT_DAYS, SHIFT_HOURS, SHIFT_START_HOUR } from '../sim';
import { floorLight, type FloorLight } from './load';
import { h, num } from './dom';
import { laneModel, stationLabel, weeksText, type LaneModel } from './load';
import { jobColor } from './palette';
import { BN_TIP } from './panels';

/** A lane's full length stands for this many weeks of the station's hours. */
export const LANE_WEEKS = 2.5;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const share = (weeks: number) => `${Math.max(0, Math.min(100, (weeks / LANE_WEEKS) * 100)).toFixed(2)}%`;

export function laneTitle(m: LaneModel): string {
  if (m.cap <= 0) return m.queue + m.back > 0 ? `${num(m.queue + m.back)} h of work and no crew to do it.` : 'No work waiting.';
  return `${num(m.queue)} h waiting now${m.back > 0.05 ? ` and ${num(m.back)} h coming back from lots already released` : ''}, against ${m.cap} h a week at this station. The ticks mark one and two weeks.`;
}

/** The marks inside a lane: one block per lot waiting now, a hatched block for work coming back, ticks at one and two weeks. */
export function laneMarks(view: ShopView, m: LaneModel): HTMLElement[] {
  const out: HTMLElement[] = [];
  let at = 0;
  if (m.cap > 0) {
    for (const b of m.blocks) {
      const w = b.hours / m.cap;
      if (w <= 0) continue;
      if (at >= LANE_WEEKS) break;
      out.push(h('i', { class: 'lb', style: `left:${share(at)};width:max(2px, ${share(Math.min(w, LANE_WEEKS - at))});background:${jobColor(view, b.job)}` }));
      at += w;
    }
    if (m.back > 0.05 && at < LANE_WEEKS) out.push(h('i', { class: 'lhatch', style: `left:${share(at)};width:${share(Math.min(m.back / m.cap, LANE_WEEKS - at))}` }));
    if ((m.queue + m.back) / m.cap > LANE_WEEKS) out.push(h('i', { class: 'lmore' }));
  } else if (m.queue + m.back > 0) {
    out.push(h('i', { class: 'lhatch nocrew', style: 'left:0;width:100%' }));
  }
  out.push(h('i', { class: 'ltick', style: `left:${share(1)}` }), h('i', { class: 'ltick t2', style: `left:${share(2)}` }));
  return out;
}

export function laneKey(m: LaneModel): string {
  return `${m.cap}|${m.queue.toFixed(1)}|${m.back.toFixed(1)}|${m.blocks.map(b => `${b.lot}:${b.hours.toFixed(1)}`).join(',')}`;
}

/** The scale above a set of lanes. */
export function laneScale(): HTMLElement {
  return h('div', { class: 'lscale num', 'aria-hidden': 'true' },
    h('span', { style: 'left:0' }, '0'),
    h('span', { style: `left:${share(1)}` }, '1 wk'),
    h('span', { style: `left:${share(2)}` }, '2 wk'));
}

interface Row { btn: HTMLButtonElement; lane: HTMLElement; fig: HTMLElement; key: string }

export class LoadBoard {
  readonly el: HTMLElement;
  private now = h('i', { class: 'wknow' });
  private rowsBox = h('div', { class: 'lrows' });
  private rows = new Map<string, Row>();
  private stationsKey = '';
  private cells = DAYS.map(() => h('i', { class: 'wkd' }));
  private weekKey = '';

  constructor(private onSelect: (id: string) => void) {
    const cells = this.cells;
    this.el = h('section', { class: 'panel loadboard', 'aria-label': 'Load board' },
      h('h2', {}, 'Load board'),
      h('div', { class: 'week', title: `This week. Light: the day shift, weekdays ${SHIFT_START_HOUR}:00 to ${SHIFT_START_HOUR + SHIFT_HOURS}:00, ${SHIFT_DAYS * SHIFT_HOURS} of the week\u2019s 168 hours. Half light: a second shift or weekend overtime, when someone is in. Dark: off shift, when only a machine that runs unattended works. The marker is now.` },
        h('div', { class: 'wkcells' }, cells, this.now),
        h('div', { class: 'wkdays num', 'aria-hidden': 'true' }, DAYS.map(d => h('span', {}, d)))),
      h('div', { class: 'lhead', title: 'Work in front of each station, in weeks of its own hours. Solid: waiting now, one block per lot. Hatched: coming back from lots already released.' },
        h('span', { class: 'small muted' }, 'work ahead'), laneScale(), h('span', {})),
      this.rowsBox);
  }

  /**
   * The week strip: for each hour of the week, light on the day shift, half light when someone is in
   * on a second shift or overtime, dark when nobody is. Asked of the sim's calendar, hour by hour.
   */
  private drawWeek(view: ShopView): void {
    const key = view.stations.map(st => `${st.id}:${view.crew[st.id] ?? 0}:${view.overtime?.[st.id] ?? 0}`).join('|');
    if (key === this.weekKey) return;
    this.weekKey = key;
    this.cells.forEach((cell, day) => {
      const blocks: HTMLElement[] = [];
      let from = 0;
      let kind: FloorLight = 'dark';
      const close = (to: number): void => {
        if (kind !== 'dark' && to > from) blocks.push(h('i', { class: kind === 'dim' ? 'wks dim' : 'wks', style: `left:${((from / 24) * 100).toFixed(2)}%;width:${(((to - from) / 24) * 100).toFixed(2)}%` }));
      };
      for (let hour = 0; hour < 24; hour++) {
        const k = floorLight(view, day * 24 + hour);
        if (k !== kind) { close(hour); from = hour; kind = k; }
      }
      close(24);
      cell.replaceChildren(...blocks);
    });
  }

  update(view: ShopView, selected: string | null): void {
    this.drawWeek(view);
    this.now.style.left = `${(((view.tick % 168) + 168) % 168 / 168 * 100).toFixed(2)}%`;
    const stations = view.stations.filter(st => st.kind !== 'outside');
    const sk = stations.map(st => st.id).join('|');
    if (sk !== this.stationsKey) {
      this.stationsKey = sk;
      this.rows.clear();
      this.rowsBox.replaceChildren(...stations.map(st => this.makeRow(st)));
    }
    for (const st of stations) {
      const row = this.rows.get(st.id);
      if (!row) continue;
      const m = laneModel(view, st);
      const isBn = view.bottleneck === st.id;
      const key = `${laneKey(m)}|${isBn}|${selected === st.id}`;
      if (key === row.key) continue;
      row.key = key;
      const wk = weeksText(m.weeks);
      row.btn.className = `lrow${selected === st.id ? ' sel' : ''}${isBn ? ' bn' : ''}`;
      row.btn.setAttribute('aria-label', `${st.name}: ${m.weeks === null ? 'work waiting and no crew' : `${num(m.weeks)} weeks of work ahead`}${isBn ? ', the bottleneck' : ''}. Open its queue.`);
      row.btn.title = `${laneTitle(m)}${isBn ? ` ${BN_TIP}` : ''}`;
      row.lane.replaceChildren(...laneMarks(view, m));
      row.fig.textContent = wk;
      row.fig.className = `num lfig${m.weeks === null || m.weeks > 1 ? ' over' : ''}`;
    }
  }

  private makeRow(st: Station): HTMLElement {
    const lane = h('span', { class: 'lane' });
    const fig = h('span', { class: 'num lfig' });
    const btn = h('button', { type: 'button', class: 'lrow', onclick: () => this.onSelect(st.id) },
      h('b', {}, stationLabel(st, true)), lane, fig);
    this.rows.set(st.id, { btn, lane, fig, key: '' });
    return btn;
  }
}
