// The live factory floor, drawn like a transit map on a blueprint. Each part family is one colored line
// running through the stations in route order; a step that goes back to an earlier station (a plate
// returning to the bench after the furnace) runs on a return line under the stations. Parts waiting
// are dots in their family's color, stacked in front of each station. A dimension line beside each
// queue measures the hours waiting against a tick at one week of that station's hours. SVG redrawn
// every animation frame; no game rules here.
// The route runs left to right on desktop and phone landscape, top to bottom on phone portrait.
import type { Lot, Station, ShopView } from '../shared/game';
import { h, num, pct, s } from './dom';
import { familyColor, jobColor, shortName } from './palette';
import { weeklyHours } from './quote-math';

/** Desktop floor size before it is measured. */
export const FLOOR_W = 1000;
const PITCH = 8;
const DOT_R = 2.9;
const TRANSIT_MS = 700;
/** The dimension line's full length stands for two weeks of the station's hours. */
const DIM_WEEKS = 2;
/** Space between the parallel family lines. */
const LINE_GAP = 5;

/**
 * How the floor is drawn. Horizontal: the route runs left to right with queues stacked above each
 * station (desktop and phone landscape). Vertical: the route runs top to bottom, one station per
 * row with its queue to the right (phone portrait).
 */
export interface FloorMode { vertical: boolean; width: number; compact?: boolean }

type Pt = [number, number];

interface Geo {
  W: number; H: number;
  /** Horizontal: top of the queue area, top and height of the station boxes. */
  queueTop: number; boxY: number; boxH: number;
  /** The route line's fixed coordinate: y when horizontal, x when vertical. */
  rail: number;
  /** The return line's fixed coordinate, on the far side of the stations from the queues. */
  lane: number;
  start: Pt;
  ship: Pt;
}

// Vertical layout constants (phone portrait).
const V_TOP = 44, V_ROW = 118, V_BOX_X = 26, V_BOX_W = 150, V_BOX_H = 84, V_RAIL = 44, V_LANE = 12, V_QX = V_BOX_X + V_BOX_W + 12;

/** Processes in route order, merged across part families. */
export function processOrder(view: ShopView): string[] {
  const order: string[] = [];
  for (const f of view.families) for (const st of f.route) if (!order.includes(st.process)) order.push(st.process);
  for (const st of view.stations) if (!order.includes(st.process)) order.push(st.process);
  return order;
}

interface Box { st: Station; x: number; y: number; w: number; h: number; cx: number; cy: number }
interface Transit { lot: Lot; color: string; path: Pt[]; start: number }

/** Crew and weekly hours for inside a station box; the short form fits a narrow box. */
function crewLabel(st: Station, n: number, short: boolean): string {
  const hrs = st.needsOperator ? st.hoursPerTurn * n : st.hoursPerTurn;
  if (st.needsOperator && n === 0) return 'no crew, 0 h/wk';
  if (short) return `${hrs} h/wk${st.needsOperator ? `, ${n} ${n === 1 ? 'person' : 'people'}` : ''}`;
  return `${st.needsOperator ? (n === 1 ? '1 person' : `${n} people`) : 'unattended'}, ${hrs} h/wk`;
}

function wrap(text: string, max: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of text.split(' ')) {
    if ((cur + ' ' + w).trim().length > max && cur) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

/** A point a share k (0 to 1) of the way along a polyline. */
function along(path: Pt[], k: number): Pt {
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Pt, b = path[i] as Pt;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push(d);
    total += d;
  }
  let want = total * k;
  for (let i = 1; i < path.length; i++) {
    const d = segs[i - 1] ?? 0;
    const a = path[i - 1] as Pt, b = path[i] as Pt;
    if (want <= d || i === path.length - 1) {
      const t = d > 0 ? Math.min(1, want / d) : 1;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    want -= d;
  }
  return path[path.length - 1] ?? [0, 0];
}

/** Architectural tick: a short 45 degree slash marking the end of a dimension line. */
function slash(x: number, y: number, cls: string): SVGElement {
  return s('line', { x1: x - 3.5, y1: y + 3.5, x2: x + 3.5, y2: y - 3.5, class: cls });
}

export class Floor {
  readonly el: SVGElement;
  /** Key to the family colors and the marks, shown above the floor. */
  readonly legend: HTMLElement;
  private staticLayer = s('g');
  private dynamic = s('g');
  private layoutKey = '';
  private legendKey = '';
  private boxes: Box[] = [];
  private g: Geo = horizontalGeo(FLOOR_W, false);
  private vertical = false;
  private lastStation = new Map<string, string | null>();
  private transits: Transit[] = [];
  private boxEls = new Map<string, SVGElement>();
  private primed = false;

  constructor(private onSelect: (id: string) => void) {
    this.el = s('svg', { viewBox: `0 0 ${FLOOR_W} 440`, width: FLOOR_W, height: 440, class: 'floor', role: 'img', 'aria-label': 'Factory floor' });
    this.el.append(this.staticLayer, this.dynamic);
    this.legend = h('div', { class: 'legend' });
  }

  private drawLegend(view: ShopView): void {
    const key = view.families.map(f => f.id).join('|');
    if (key === this.legendKey) return;
    this.legendKey = key;
    this.legend.replaceChildren(
      ...view.families.map(f => h('span', { class: 'lg', title: f.name },
        h('i', { class: 'lgline', style: `background:${familyColor(view, f.id)}` }), shortName(f.name))),
      h('span', { class: 'lg', title: 'Each dot is one part waiting at that station, in its family\u2019s color. Solid dots are the lot first in line.' },
        h('i', { class: 'lgdot' }), 'one part waiting'),
      h('span', { class: 'lg', title: 'The line beside each queue measures the hours of work waiting there. The tick marks one week of that station\u2019s hours; past it the line turns red.' },
        h('i', { class: 'lgdim' }), 'hours waiting, tick at 1 week'));
  }

  private layout(view: ShopView, mode: FloorMode): void {
    const width = Math.round(mode.width);
    const key = view.stations.map(st => st.id).join('|') + `|${mode.vertical}|${width}|${mode.compact ?? false}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.vertical = mode.vertical;
    // Lots in flight were drawn in the old geometry; drop them rather than jump.
    this.transits = [];
    const procs = processOrder(view);
    this.boxes = [];
    /** Center of each process's stations along the route. */
    const procPos = new Map<string, number>();
    if (mode.vertical) {
      let row = 0;
      for (const p of procs) {
        const first = row;
        for (const st of view.stations.filter(x => x.process === p)) {
          const y = V_TOP + 30 + row * V_ROW;
          this.boxes.push({ st, x: V_BOX_X, y, w: V_BOX_W, h: V_BOX_H, cx: V_BOX_X + V_BOX_W / 2, cy: y + V_BOX_H / 2 });
          row++;
        }
        if (row > first) procPos.set(p, V_TOP + 30 + ((first + row - 1) / 2) * V_ROW + V_BOX_H / 2);
      }
      const H = V_TOP + 30 + row * V_ROW + 40;
      this.g = { W: width, H, queueTop: 0, boxY: 0, boxH: V_BOX_H, rail: V_RAIL, lane: V_LANE, start: [V_RAIL, V_TOP], ship: [V_RAIL, H - 24] };
    } else {
      this.g = horizontalGeo(width, mode.compact ?? false);
      const left = 64, shipW = 74;
      const colW = (this.g.W - left - shipW) / Math.max(1, procs.length);
      procs.forEach((p, i) => {
        const group = view.stations.filter(st => st.process === p);
        const sub = colW / Math.max(1, group.length);
        group.forEach((st, k) => {
          const x = left + i * colW + k * sub + 7;
          const w = sub - 14;
          this.boxes.push({ st, x, y: this.g.boxY, w, h: this.g.boxH, cx: x + w / 2, cy: this.g.boxY + this.g.boxH / 2 });
        });
        if (group.length) procPos.set(p, left + i * colW + colW / 2);
      });
      this.g.ship = [this.g.W - shipW / 2, this.g.rail];
    }
    const g = this.g;
    this.el.setAttribute('viewBox', `0 0 ${g.W} ${g.H}`);
    this.el.setAttribute('width', String(g.W));
    this.el.setAttribute('height', String(g.H));
    this.el.classList.toggle('vertical', mode.vertical);

    this.staticLayer.replaceChildren();
    this.boxEls.clear();
    const v = mode.vertical;

    // One line per family through its route. Forward steps run along the route line, offset so the
    // families run side by side; a step back to an earlier station runs on the return line.
    const n = view.families.length;
    const lines = s('g', { class: 'lines' });
    const startPos = v ? g.start[1] : g.start[0];
    const shipPos = v ? g.ship[1] : g.ship[0];
    view.families.forEach((f, fi) => {
      const o = (fi - (n - 1) / 2) * LINE_GAP;
      const color = familyColor(view, f.id);
      const seq: number[] = [startPos];
      for (const stp of f.route) {
        const p = procPos.get(stp.process);
        if (p !== undefined && p !== seq[seq.length - 1]) seq.push(p);
      }
      seq.push(shipPos);
      const half = v ? V_BOX_H / 2 : (this.boxes[0]?.w ?? 100) / 2;
      for (let i = 1; i < seq.length; i++) {
        const a = seq[i - 1] as number, b = seq[i] as number;
        let d: string;
        if (b > a) {
          d = v ? `M${g.rail + o},${a} V${b}` : `M${a},${g.rail + o} H${b}`;
        } else {
          // Return: leave near the far edge of the later station, run back on the lane, come up into the earlier one.
          const out = a - half * 0.8 + o, into = b + half * 0.8 - o, lane = g.lane + (v ? o : -o), c = 7;
          d = v
            ? `M${g.rail},${out} H${lane + c} L${lane},${out - c} V${into + c} L${lane + c},${into} H${g.rail}`
            : `M${out},${g.rail} V${lane - c} L${out - c},${lane} H${into + c} L${into},${lane - c} V${g.rail}`;
        }
        lines.append(s('path', { d, class: 'fline', stroke: color }));
      }
    });
    this.staticLayer.append(lines);

    // Release and ship ends.
    this.staticLayer.append(
      s('circle', { cx: g.start[0], cy: g.start[1], r: 7, class: 'node' }),
      v ? s('text', { x: g.start[0] + 14, y: g.start[1] + 4, class: 'small' }, 'Released')
        : s('text', { x: g.start[0], y: g.start[1] + 24, 'text-anchor': 'middle', class: 'small' }, 'Released'),
      s('circle', { cx: g.ship[0], cy: g.ship[1], r: 13, class: 'node ship' }),
      v ? s('text', { x: g.ship[0] + 20, y: g.ship[1] + 4, class: 'label' }, 'Ship')
        : s('text', { x: g.ship[0], y: g.ship[1] + 32, 'text-anchor': 'middle', class: 'label' }, 'Ship'),
    );

    for (const b of this.boxes) {
      const g2 = s('g', { tabindex: 0, role: 'button', class: 'station', 'aria-label': `${b.st.name}: select to see its queue`, 'data-id': b.st.id });
      const title = s('title', {}, `${b.st.name}. ${b.st.needsOperator ? `${b.st.hoursPerTurn} h a week per person, on one shift` : `${b.st.hoursPerTurn} h a week, unattended`}. Click, tap or press Enter to inspect.`);
      const rect = s('rect', { x: b.x, y: b.y, width: b.w, height: b.h, class: 'box' });
      g2.append(title, rect);
      // A name too long for the box ends in an ellipsis; the full name is in the title and the panel.
      const lines2 = wrap(shortName(b.st.name), Math.max(8, Math.floor((b.w - 12) / 6.6)));
      if (lines2.length > 2) lines2[1] = `${lines2[1] ?? ''}\u2026`;
      lines2.slice(0, 2).forEach((line, i) => {
        g2.append(s('text', { x: b.cx, y: b.y + 18 + i * 14, 'text-anchor': 'middle', class: 'label' }, line));
      });
      g2.addEventListener('click', () => this.onSelect(b.st.id));
      g2.addEventListener('keydown', e => {
        const k = (e as KeyboardEvent).key;
        if (k === 'Enter' || k === ' ') { e.preventDefault(); e.stopPropagation(); this.onSelect(b.st.id); }
      });
      this.boxEls.set(b.st.id, rect);
      this.staticLayer.append(g2);
    }
  }

  /** Where a lot waits for a station: in front of its queue. */
  private anchor(stationId: string | null | undefined): Pt {
    const b = this.boxes.find(x => x.st.id === stationId);
    if (!b) return this.g.start;
    return this.vertical ? [V_QX + 10, b.cy] : [b.cx, b.y - 14];
  }

  private path(from: Pt, to: Pt): Pt[] {
    const g = this.g;
    if (this.vertical) {
      const back = to[1] < from[1] - 1;
      const x = back ? g.lane : g.rail;
      return [from, [x, from[1]], [x, to[1]], to];
    }
    const back = to[0] < from[0] - 1;
    const y = back ? g.lane : g.rail;
    return [from, [from[0], y], [to[0], y], to];
  }

  update(view: ShopView, selected: string | null, now: number, mode: FloorMode = { vertical: false, width: FLOOR_W }): void {
    this.drawLegend(view);
    this.layout(view, mode);
    const g = this.g;
    // Detect lots that moved since the last frame and start a transit for each.
    const present = new Map(view.lots.map(l => [l.id, l]));
    for (const lot of view.lots) {
      const prev = this.lastStation.get(lot.id);
      const color = jobColor(view, lot.job);
      if (prev === undefined) {
        if (this.primed) this.transits.push({ lot, color, path: this.path(g.start, this.anchor(lot.station)), start: now });
      } else if (prev !== lot.station) {
        this.transits.push({ lot, color, path: this.path(this.anchor(prev), this.anchor(lot.station)), start: now });
      }
    }
    for (const [id, st] of this.lastStation) {
      if (!present.has(id)) {
        this.transits.push({ lot: { id, job: '', step: 0, quantity: 0, station: null, knownDefects: 0 }, color: '#5e7184', path: this.path(this.anchor(st), g.ship), start: now });
      }
    }
    this.lastStation = new Map(view.lots.map(l => [l.id, l.station]));
    this.primed = true;
    this.transits = this.transits.filter(t => now - t.start < TRANSIT_MS);
    const inTransit = new Set(this.transits.map(t => t.lot.id));

    const d = this.dynamic;
    d.replaceChildren();
    for (const b of this.boxes) {
      const st = b.st;
      const load = view.loads.find(l => l.station === st.id);
      const q = load?.queueHours ?? 0;
      const fwd = load?.forwardHours;
      const back = fwd !== undefined ? Math.max(0, fwd - q) : 0;
      const cap = weeklyHours(view, st);
      const weeks = cap > 0 ? q / cap : q > 0 ? Infinity : 0;
      const fwdWeeks = cap > 0 ? (q + back) / cap : 0;
      const over = weeks > 1;
      const isBn = view.bottleneck === st.id;
      const rect = this.boxEls.get(st.id);
      rect?.setAttribute('class', `box${isBn ? ' bottleneck' : ''}${selected === st.id ? ' selected' : ''}`);
      const dimTitle = `${num(q)} h waiting now${back > 0.05 ? ` and ${num(back)} h coming back later` : ''}, against ${cap} h a week at this station. The tick marks one week.`;
      const lots = view.lots.filter(l => l.station === st.id && !inTransit.has(l.id));
      const parts = lots.reduce((a, l) => a + l.quantity, 0);
      const u = load?.utilization ?? 0;
      const crewCls = `small${st.needsOperator && cap === 0 ? ' over' : ''}`;
      const valueText = cap > 0 ? `${num(q)} h` : q > 0 ? `${num(q)} h, no crew` : '0 h';
      const weeksText = cap > 0 ? `${num(weeks, 2)} wk` : '';
      const dimCls = over ? 'dim over' : 'dim';

      let dots: { x0: number; y0: number; cols: number; rows: number; dx: number; dy: number };
      if (this.vertical) {
        const qw = g.W - V_QX - 10;
        const y = b.y + b.h - 4;
        const len = Math.min(qw, (Math.min(weeks, 99) / DIM_WEEKS) * qw);
        const flen = Math.min(qw, (fwdWeeks / DIM_WEEKS) * qw);
        const tickX = V_QX + qw / DIM_WEEKS;
        d.append(s('g', {}, s('title', {}, dimTitle),
          s('line', { x1: V_QX, y1: y, x2: V_QX + qw, y2: y, class: 'dimtrack' }),
          s('line', { x1: tickX, y1: y - 5, x2: tickX, y2: y + 5, class: 'dimtick' }),
          s('text', { x: tickX, y: y + 15, 'text-anchor': 'middle', class: 'tiny' }, '1 wk'),
          back > 0.05 && flen > len ? s('line', { x1: V_QX + len, y1: y, x2: V_QX + flen, y2: y, class: 'dim back' }) : null,
          len > 0 ? s('line', { x1: V_QX, y1: y, x2: V_QX + len, y2: y, class: dimCls }) : null,
          slash(V_QX, y, dimCls), len > 0 ? slash(V_QX + len, y, dimCls) : null,
          s('text', { x: V_QX, y: y - 7, class: `num${over ? ' over' : ''}` }, [valueText, q > 0 ? weeksText : '', back > 0.05 ? `+${num(back)} h back` : ''].filter(Boolean).join(', '))));
        if (weeks > DIM_WEEKS) d.append(s('path', { d: `M${V_QX + qw},${y - 4} l6,4 l-6,4 z`, class: 'arrow over' }));
        dots = { x0: V_QX + 3, y0: b.y + 4, cols: Math.floor(qw / PITCH), rows: Math.floor((b.h - 26) / PITCH), dx: PITCH, dy: PITCH };
        const ux = b.x + 10, uw = b.w - 20;
        d.append(
          s('text', { x: b.cx, y: b.y + 48, 'text-anchor': 'middle', class: crewCls }, crewLabel(st, view.crew[st.id] ?? 0, b.w < 150)),
          s('g', {}, s('title', {}, `Last week: busy ${pct(u)} of the hours it had`),
            s('line', { x1: ux, y1: b.y + 60, x2: ux + uw, y2: b.y + 60, class: 'utiltrack' }),
            s('line', { x1: ux, y1: b.y + 60, x2: ux + uw * Math.min(1, u), y2: b.y + 60, class: 'util' }),
            s('text', { x: b.cx, y: b.y + 75, 'text-anchor': 'middle', class: 'small' }, `busy ${pct(u)} last week`)),
        );
        if (isBn) d.append(bnTag(V_QX, b.y - 9));
      } else {
        // Horizontal: dimension line up the right side of the queue, base at the station.
        const base = g.boxY - 8, top = g.queueTop + 12, span = base - top;
        const x = b.x + b.w - 6;
        const len = Math.min(span, (Math.min(weeks, 99) / DIM_WEEKS) * span);
        const flen = Math.min(span, (fwdWeeks / DIM_WEEKS) * span);
        const tickY = base - span / DIM_WEEKS;
        d.append(s('g', {}, s('title', {}, dimTitle),
          s('line', { x1: x, y1: base, x2: x, y2: top, class: 'dimtrack' }),
          s('line', { x1: x - 5, y1: tickY, x2: x + 5, y2: tickY, class: 'dimtick' }),
          s('text', { x: x + 2, y: tickY - 4, 'text-anchor': 'end', class: 'tiny' }, '1 wk'),
          back > 0.05 && flen > len ? s('line', { x1: x, y1: base - len, x2: x, y2: base - flen, class: 'dim back' }) : null,
          len > 0 ? s('line', { x1: x, y1: base, x2: x, y2: base - len, class: dimCls }) : null,
          slash(x, base, dimCls), len > 0 ? slash(x, base - len, dimCls) : null));
        if (weeks > DIM_WEEKS) d.append(s('path', { d: `M${x - 4},${top} l4,-6 l4,6 z`, class: 'arrow over' }));
        // Value at the station's side, so it sits in the same place for every station.
        d.append(s('g', {}, s('title', {}, dimTitle),
          s('text', { x: b.x, y: g.queueTop - 16, class: `num${over ? ' over' : ''}` }, valueText),
          q > 0 || back > 0.05 ? s('text', { x: b.x, y: g.queueTop - 2, class: `small${over ? ' over' : ''}` },
            [q > 0 ? weeksText : '', back > 0.05 ? `+${num(back)} h coming back` : ''].filter(Boolean).join(', ')) : null));
        dots = { x0: b.x + 4, y0: base - 4, cols: Math.max(3, Math.floor((b.w - 34) / PITCH)), rows: Math.floor((span - 4) / PITCH), dx: PITCH, dy: -PITCH };
        d.append(
          s('text', { x: b.cx, y: b.y + b.h - 9, 'text-anchor': 'middle', class: crewCls }, crewLabel(st, view.crew[st.id] ?? 0, b.w < 150)),
          s('g', {}, s('title', {}, `Last week: busy ${pct(u)} of the hours it had`),
            s('line', { x1: b.x, y1: b.y + b.h + 10, x2: b.x + b.w, y2: b.y + b.h + 10, class: 'utiltrack' }),
            s('line', { x1: b.x, y1: b.y + b.h + 10, x2: b.x + b.w * Math.min(1, u), y2: b.y + b.h + 10, class: 'util' }),
            s('text', { x: b.cx, y: b.y + b.h + 25, 'text-anchor': 'middle', class: 'small' }, b.w >= 150 ? `busy ${pct(u)} last wk` : `busy ${pct(u)}`)),
        );
        if (isBn) d.append(bnTag(b.x, g.queueTop - 34));
      }

      // Parts as dots, first in line nearest the station.
      const maxDots = dots.cols * dots.rows;
      let k = 0;
      lots.forEach((lot, li) => {
        const color = jobColor(view, lot.job);
        for (let p = 0; p < lot.quantity; p++) {
          if (k >= maxDots) return;
          const cx = dots.x0 + (k % dots.cols) * dots.dx, cy = dots.y0 + Math.floor(k / dots.cols) * dots.dy;
          d.append(s('circle', { cx, cy, r: DOT_R, fill: color, opacity: li === 0 ? 1 : 0.42 }));
          k++;
        }
      });
      if (parts > maxDots) {
        const ty = this.vertical ? b.y + b.h - 18 : g.queueTop + 10;
        d.append(s('text', { x: dots.x0 - 2, y: ty, class: 'small' }, `+${parts - maxDots} more`));
      }
    }

    // Lots on the move, along their family's line; back to an earlier station on the return line.
    for (const t of this.transits) {
      const k = Math.min(1, (now - t.start) / TRANSIT_MS);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const [x, y] = along(t.path, e);
      d.append(s('circle', { cx: x, cy: y, r: 8, fill: t.color, class: 'mover' }));
      if (t.lot.quantity > 0) d.append(s('text', { x, y: y + 3.2, 'text-anchor': 'middle', class: 'movertext' }, String(t.lot.quantity)));
    }
  }
}

function bnTag(x: number, y: number): SVGElement {
  return s('g', { class: 'bn' },
    s('title', {}, 'Bottleneck: the station with the most work waiting now plus work coming back from lots already released, measured against its weekly hours.'),
    s('path', { d: `M${x},${y - 4} l8,0 l-4,7 z`, class: 'bnmark' }),
    s('text', { x: x + 12, y: y + 3, class: 'bntext' }, 'Bottleneck'));
}

/** Horizontal geometry. Compact (phone landscape) is shorter so the floor fits the screen height. */
function horizontalGeo(width: number, compact: boolean): Geo {
  const queueTop = compact ? 44 : 62, boxY = compact ? 162 : 326, boxH = compact ? 62 : 62;
  const rail = boxY + boxH / 2;
  const lane = boxY + boxH + (compact ? 46 : 58);
  const H = lane + (compact ? 16 : 26);
  return { W: width, H, queueTop, boxY, boxH, rail, lane, start: [30, rail], ship: [width - 37, rail] };
}
