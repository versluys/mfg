// Cash timeline: money out and in by week, and cash at the end of each week. Past weeks come from
// the ledger. Future weeks repeat last week's station and labor costs and add receivables on their
// due day, so the gap between paying now and being paid net-30 is visible. Display arithmetic only.
import type { ShopView } from '../shared/game';
import { annotate, h, s, turnOfDay, usd } from './dom';

export interface CashOverlay {
  label: string;
  /** Money out now (material paid on release). */
  outNow: number;
  inAmount: number;
  inDay: number;
}

interface Week { t: number; out: number; inn: number; cash: number; future: boolean; extraOut: number; extraIn: number }

const RECURRING = new Set(['station', 'labor', 'hire']);

export function cashWeeks(view: ShopView, ahead: number, overlay?: CashOverlay): Week[] {
  const total = view.ledger.reduce((a, e) => a + e.amount, 0);
  let cash = view.cash - total;
  const recurring = view.ledger.filter(e => e.turn === view.turn - 1 && RECURRING.has(e.kind)).reduce((a, e) => a + e.amount, 0);
  const weeks: Week[] = [];
  for (let t = 1; t <= view.turn + ahead; t++) {
    const actual = view.ledger.filter(e => e.turn === t);
    let out = actual.filter(e => e.amount < 0).reduce((a, e) => a + e.amount, 0);
    let inn = actual.filter(e => e.amount > 0).reduce((a, e) => a + e.amount, 0);
    const future = t >= view.turn;
    let extraOut = 0, extraIn = 0;
    if (future) {
      out += recurring;
      inn += view.receivables.filter(r => turnOfDay(r.dueDay) === t).reduce((a, r) => a + r.amount, 0);
      if (overlay) {
        if (t === view.turn) extraOut = -overlay.outNow;
        if (turnOfDay(overlay.inDay) === t) extraIn = overlay.inAmount;
      }
    }
    cash += out + inn + extraOut + extraIn;
    weeks.push({ t, out, inn, cash, future, extraOut, extraIn });
  }
  return weeks;
}

let hatchIds = 0;

export function cashTimeline(view: ShopView, width: number, height: number, overlay?: CashOverlay): HTMLElement {
  const weeks = cashWeeks(view, 9, overlay);
  const top = 30, bottom = height - 22, left = 58, right = width - 16;
  const lo = Math.min(0, ...weeks.map(w => Math.min(w.cash, w.out + w.extraOut)));
  const hi = Math.max(1, ...weeks.map(w => Math.max(w.cash, w.inn + w.extraIn)));
  const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const colW = (right - left) / weeks.length;
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'cash', role: 'img', 'aria-label': 'Cash timeline by week' });
  const hatch = `hatch${++hatchIds}`;
  svg.append(s('defs', {}, s('pattern', { id: hatch, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
    s('line', { x1: 0, y1: 0, x2: 0, y2: 6, class: 'hatchline' }))));

  const step = niceStep((hi - lo) / 4);
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    svg.append(s('line', { x1: left, x2: right, y1: y(v), y2: y(v), class: v === 0 ? 'zero' : 'grid' }),
      s('text', { x: left - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'small' }, usd(v)));
  }
  const todayX = left + (view.turn - 1) * colW;
  // The projected weeks sit under a hatched band; its label lives in the header row above the plot,
  // so the low-point label inside the plot can never cover it.
  svg.append(s('rect', { x: todayX, y: top - 6, width: right - todayX, height: bottom - top + 6, class: 'futurebg', fill: `url(#${hatch})` }),
    s('line', { x1: todayX, x2: todayX, y1: 6, y2: bottom, class: 'today' }),
    s('text', { x: todayX + 6, y: 15, class: 'small' }, 'projected'));
  if (view.turn > 1) svg.append(s('text', { x: todayX - 6, y: 15, 'text-anchor': 'end', class: 'small' }, 'actual'));

  const pts: string[] = [];
  let lowest: Week | null = null;
  for (const w of weeks) {
    const x = left + (w.t - 1) * colW;
    const bw = colW * 0.34;
    const cls = w.future ? ' future' : '';
    svg.append(
      s('rect', { x: x + colW * 0.14, y: y(0), width: bw, height: Math.max(0, y(w.out) - y(0)), class: `out${cls}` },
        s('title', {}, `Week ${w.t}: out ${usd(-w.out)}${w.future ? ' (projected: last week\u2019s station and labor costs, plus anything already paid)' : ''}`)),
      s('rect', { x: x + colW * 0.52, y: y(w.inn), width: bw, height: Math.max(0, y(0) - y(w.inn)), class: `in${cls}` },
        s('title', {}, `Week ${w.t}: in ${usd(w.inn)}${w.future ? ' (receivables on their net-30 due day)' : ''}`)),
    );
    if (w.extraOut) svg.append(s('rect', { x: x + colW * 0.14, y: y(w.out), width: bw, height: y(w.out + w.extraOut) - y(w.out), class: 'ifwon' },
      s('title', {}, `${overlay?.label}: material ${usd(-w.extraOut)} paid on release`)));
    if (w.extraIn) svg.append(s('rect', { x: x + colW * 0.52, y: y(w.inn + w.extraIn), width: bw, height: y(w.inn) - y(w.inn + w.extraIn), class: 'ifwon' },
      s('title', {}, `${overlay?.label}: ${usd(w.extraIn)} paid on day ${overlay?.inDay}`)));
    svg.append(s('text', { x: x + colW / 2, y: height - 6, 'text-anchor': 'middle', class: `small${w.t === view.turn ? ' strong' : ''}` }, `W${w.t}`));
    pts.push(`${x + colW / 2},${y(w.cash)}`);
    if (w.future && (!lowest || w.cash < lowest.cash)) lowest = w;
  }
  svg.append(s('polyline', { points: pts.join(' '), class: 'cashline' }));
  for (const w of weeks) {
    svg.append(s('circle', { cx: left + (w.t - 1) * colW + colW / 2, cy: y(w.cash), r: 3, class: w.cash < 0 ? 'cashdot neg' : 'cashdot' },
      s('title', {}, `Cash at end of week ${w.t}: ${usd(w.cash)}`)));
  }
  if (lowest) {
    const lx = left + (lowest.t - 1) * colW + colW / 2;
    const above = y(lowest.cash) - 9;
    const ly = above < top + 10 ? y(lowest.cash) + 17 : above;
    svg.append(s('text', { x: Math.max(left + 44, Math.min(lx, right - 40)), y: ly, 'text-anchor': 'middle', class: `small strong halo${lowest.cash < 0 ? ' over' : ''}` }, `low ${usd(lowest.cash)}`));
  }

  return h('figure', { class: 'cashfig' }, svg,
    h('figcaption', { class: 'small' },
      h('span', { class: 'key out' }), ' money out  ',
      h('span', { class: 'key in' }), ' money in  ',
      h('span', { class: 'key line' }), annotate(' cash at week end. Hatched weeks are projected: last week\u2019s station and labor costs repeat, receivables arrive on their net-30 due day, no new material.'),
      overlay ? h('span', {}, '  ', h('span', { class: 'key ifwon' }), ` ${overlay.label}.`) : null));
}

function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  const m = raw / p;
  return (m > 5 ? 10 : m > 2 ? 5 : m > 1 ? 2 : 1) * p;
}
