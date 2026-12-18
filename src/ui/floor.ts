// The live factory floor: stations in route order, lots as dots queued in front of each station and
// travelling between them, queue hours against a week of the station's hours, last week's
// utilization, and the bottleneck marked. SVG redrawn every animation frame; no game rules here.
// The route runs left to right on desktop and phone landscape, top to bottom on phone portrait.
import type { Lot, Station, ShopView } from '../shared/game';
import { num, pct, s } from './dom';
import { weeklyHours } from './quote-math';

export const FLOOR_W = 1020;
export const FLOOR_H = 450;
const MARGIN = 34;
const PITCH = 8;
const TRANSIT_MS = 650;
/** The queue bar's full length stands for two weeks of the station's hours. */
const BAR_WEEKS = 2;

/**
 * How the floor is drawn. Horizontal: the route runs left to right with queues stacked above each
 * station (desktop and phone landscape). Vertical: the route runs top to bottom, one station per
 * row with its queue to the left (phone portrait).
 */
export interface FloorMode { vertical: boolean; width: number }

interface Geo {
  W: number; H: number;
  /** Horizontal only: top of the queue area and top of the station boxes. */
  queueTop: number; boxY: number; boxH: number;
  /** The rail's fixed coordinate: y when horizontal, x when vertical. */
  rail: number;
  start: [number, number];
  ship: [number, number];
}

/** Vertical layout constants (phone portrait). */
const V_W = 360, V_TOP = 62, V_ROW = 112, V_BOX_X = 148, V_BOX_H = 90, V_RAIL = 18, V_Q0 = 34, V_Q1 = 138;

const PALETTE = ['#2f6fb0', '#d9822b', '#3a9a5b', '#8c5bb5', '#c2484d', '#2a9aa0', '#a8862c', '#5f6b7a'];

export function jobColor(view: ShopView, job: string): string {
  const i = view.jobs.findIndex(j => j.id === job);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length] ?? '#555';
}

/** Processes in route order, merged across part families. */
export function processOrder(view: ShopView): string[] {
  const order: string[] = [];
  for (const f of view.families) for (const st of f.route) if (!order.includes(st.process)) order.push(st.process);
  for (const st of view.stations) if (!order.includes(st.process)) order.push(st.process);
  return order;
}

interface Box { st: Station; x: number; y: number; w: number; h: number; cx: number }
interface Transit { lot: Lot; color: string; from: [number, number]; to: [number, number]; start: number }

function crewLabel(n: number): string {
  return n === 0 ? 'no crew' : n === 1 ? '1 person' : `${n} people`;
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

export class Floor {
  readonly el: SVGElement;
  private staticLayer = s('g');
  private dynamic = s('g');
  private layoutKey = '';
  private boxes: Box[] = [];
  private g: Geo = horizontalGeo(FLOOR_W, false);
  private vertical = false;
  private lastStation = new Map<string, string | null>();
  private transits: Transit[] = [];
  private boxEls = new Map<string, SVGElement>();
  private primed = false;

  constructor(private onSelect: (id: string) => void) {
    this.el = s('svg', { viewBox: `0 0 ${FLOOR_W} ${FLOOR_H}`, width: FLOOR_W, height: FLOOR_H, class: 'floor', role: 'img', 'aria-label': 'Factory floor' });
    this.el.append(this.staticLayer, this.dynamic);
  }

  private layout(view: ShopView, mode: FloorMode): void {
    const width = mode.vertical ? V_W : Math.round(mode.width);
    const key = view.stations.map(st => st.id).join('|') + `|${mode.vertical}|${width}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.vertical = mode.vertical;
    // Lots in flight were drawn in the old geometry; drop them rather than jump.
    this.transits = [];
    const procs = processOrder(view);
    this.boxes = [];
    if (mode.vertical) {
      let row = 0;
      for (const p of procs) {
        for (const st of view.stations.filter(x => x.process === p)) {
          const y = V_TOP + row * V_ROW;
          this.boxes.push({ st, x: V_BOX_X, y, w: V_W - V_BOX_X - 6, h: V_BOX_H, cx: V_BOX_X + (V_W - V_BOX_X - 6) / 2 });
          row++;
        }
      }
      const H = V_TOP + row * V_ROW + 36;
      this.g = { W: V_W, H, queueTop: 0, boxY: 0, boxH: V_BOX_H, rail: V_RAIL, start: [V_RAIL, V_TOP - 16], ship: [V_RAIL, H - 20] };
    } else {
      this.g = horizontalGeo(width, width < FLOOR_W);
      const cols = procs.length + 1;
      const colW = (this.g.W - 2 * MARGIN) / cols;
      procs.forEach((p, i) => {
        const group = view.stations.filter(st => st.process === p);
        const sub = colW / Math.max(1, group.length);
        group.forEach((st, k) => {
          const x = MARGIN + i * colW + k * sub + 5;
          const w = sub - 10;
          this.boxes.push({ st, x, y: this.g.boxY, w, h: this.g.boxH, cx: x + w / 2 });
        });
      });
      this.g.ship = [MARGIN + procs.length * colW + colW / 2, this.g.rail];
    }
    const g = this.g;
    this.el.setAttribute('viewBox', `0 0 ${g.W} ${g.H}`);
    this.el.setAttribute('width', String(g.W));
    this.el.setAttribute('height', String(g.H));
    this.el.classList.toggle('vertical', mode.vertical);

    this.staticLayer.replaceChildren();
    this.boxEls.clear();
    if (mode.vertical) {
      this.staticLayer.append(
        s('line', { x1: g.rail, y1: g.start[1], x2: g.rail, y2: g.ship[1], class: 'rail' }),
        s('circle', { cx: g.start[0], cy: g.start[1], r: 6, class: 'node' }),
        s('text', { x: g.rail + 12, y: g.start[1] + 4, class: 'small' }, 'Released'),
        s('circle', { cx: g.ship[0], cy: g.ship[1], r: 14, class: 'node ship' }),
        s('text', { x: g.ship[0] + 20, y: g.ship[1] + 4, class: 'small strong' }, 'Ship'),
      );
    } else {
      this.staticLayer.append(
        s('line', { x1: 12, y1: g.rail, x2: g.ship[0], y2: g.rail, class: 'rail' }),
        s('text', { x: 12, y: g.rail + 44, class: 'small' }, 'Released'),
        s('circle', { cx: g.start[0], cy: g.start[1], r: 6, class: 'node' }),
        s('circle', { cx: g.ship[0], cy: g.ship[1], r: 14, class: 'node ship' }),
        s('text', { x: g.ship[0], y: g.ship[1] + 4, 'text-anchor': 'middle', class: 'small strong' }, 'Ship'),
        s('line', { x1: MARGIN, y1: g.boxY - 6, x2: g.W - MARGIN, y2: g.boxY - 6, class: 'floorline' }),
      );
    }
    for (const b of this.boxes) {
      const g2 = s('g', { tabindex: 0, role: 'button', class: 'station', 'aria-label': `${b.st.name}: select to see its queue`, 'data-id': b.st.id });
      const title = s('title', {}, `${b.st.name}. ${b.st.needsOperator ? `${b.st.hoursPerTurn} h a week per person, on one shift` : `${b.st.hoursPerTurn} h a week, unattended`}. Click, tap or press Enter to inspect.`);
      const rect = s('rect', { x: b.x, y: b.y, width: b.w, height: b.h, rx: 6, class: 'box' });
      g2.append(title, rect);
      const maxLines = mode.vertical ? 2 : 3;
      // A name too long for the box ends in an ellipsis; the full name is in the title and the panel.
      const lines = wrap(b.st.name, Math.max(8, Math.floor(b.w / 6.4)));
      if (lines.length > maxLines) lines[maxLines - 1] = `${lines[maxLines - 1] ?? ''}\u2026`;
      lines.slice(0, maxLines).forEach((line, i) => {
        g2.append(s('text', { x: b.cx, y: b.y + 14 + i * 12, 'text-anchor': 'middle', class: 'label' }, line));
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

  private anchor(stationId: string | null | undefined): [number, number] {
    const b = this.boxes.find(x => x.st.id === stationId);
    if (!b) return this.g.start;
    return this.vertical ? [(V_Q0 + V_Q1) / 2, b.y + b.h / 2] : [b.cx, b.y - 14];
  }

  update(view: ShopView, selected: string | null, now: number, mode: FloorMode = { vertical: false, width: FLOOR_W }): void {
    this.layout(view, mode);
    const g = this.g;
    // Detect lots that moved since the last frame and start a transit for each.
    const present = new Map(view.lots.map(l => [l.id, l]));
    for (const lot of view.lots) {
      const prev = this.lastStation.get(lot.id);
      if (prev === undefined) {
        if (this.primed) this.transits.push({ lot, color: jobColor(view, lot.job), from: g.start, to: this.anchor(lot.station), start: now });
      } else if (prev !== lot.station) {
        this.transits.push({ lot, color: jobColor(view, lot.job), from: this.anchor(prev), to: this.anchor(lot.station), start: now });
      }
    }
    for (const [id, st] of this.lastStation) {
      if (!present.has(id)) {
        this.transits.push({ lot: { id, job: '', step: 0, quantity: 0, station: null, knownDefects: 0 }, color: '#888', from: this.anchor(st), to: g.ship, start: now });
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
      const cap = weeklyHours(view, st);
      const weeks = cap > 0 ? q / cap : q > 0 ? Infinity : 0;
      const isBn = view.bottleneck === st.id;
      const rect = this.boxEls.get(st.id);
      rect?.setAttribute('class', `box${isBn ? ' bottleneck' : ''}${selected === st.id ? ' selected' : ''}`);
      const barTitle = `${num(q)} h waiting = ${num(weeks, 2)} weeks of this station's ${cap} h a week`;
      const lots = view.lots.filter(l => l.station === st.id && !inTransit.has(l.id));
      const parts = lots.reduce((a, l) => a + l.quantity, 0);
      const u = load?.utilization ?? 0;
      const queueText = cap > 0 ? `${num(q)} h = ${num(weeks)} wk` : `${num(q)} h, no crew`;
      const crewText = st.needsOperator ? crewLabel(view.crew[st.id] ?? 0) : 'unattended';
      const crewCls = `small${st.needsOperator && cap === 0 ? ' over' : ''}`;

      if (this.vertical) {
        // Queue to the left of the box: dots fill from the box side, bar underneath grows rightward.
        const qw = V_Q1 - V_Q0, barY = b.y + b.h - 8, barLen = Math.min(qw, (weeks / BAR_WEEKS) * qw);
        const weekX = V_Q0 + qw / BAR_WEEKS;
        d.append(
          s('rect', { x: V_Q0, y: barY, width: qw, height: 7, class: 'barbg' }),
          s('rect', { x: V_Q0, y: barY, width: barLen, height: 7, class: weeks > 1 ? 'bar over' : 'bar' }, s('title', {}, barTitle)),
          s('line', { x1: weekX, x2: weekX, y1: barY - 3, y2: barY + 10, class: 'weekline' }),
        );
        if (weeks > BAR_WEEKS) d.append(s('text', { x: V_Q1 + 3, y: barY + 7, class: 'small over' }, '+'));
        const cols = Math.floor(qw / PITCH), rows = Math.floor((b.h - 20) / PITCH);
        const maxDots = cols * rows;
        let n = 0;
        lots.forEach((lot, li) => {
          const color = jobColor(view, lot.job);
          for (let k = 0; k < lot.quantity; k++) {
            if (n >= maxDots) return;
            const cx = V_Q1 - 4 - (n % cols) * PITCH, cy = b.y + 6 + Math.floor(n / cols) * PITCH;
            d.append(s('circle', { cx, cy, r: 2.9, fill: color, opacity: li === 0 ? 1 : 0.5 }));
            n++;
          }
        });
        if (parts > maxDots) d.append(s('text', { x: V_Q0, y: b.y - 3, class: 'small' }, `+${parts - maxDots} more`));
        const ux = b.x + 8, uw = b.w - 16;
        d.append(
          s('text', { x: b.cx, y: b.y + 44, 'text-anchor': 'middle', class: `small${weeks > 1 ? ' over' : ''}` }, queueText),
          s('rect', { x: ux, y: b.y + 51, width: uw, height: 6, class: 'barbg' }),
          s('rect', { x: ux, y: b.y + 51, width: uw * Math.min(1, u), height: 6, class: 'util' }, s('title', {}, `Last week: busy ${pct(u)} of the hours it had`)),
          s('text', { x: b.cx, y: b.y + 70, 'text-anchor': 'middle', class: 'small' }, `busy last wk ${pct(u)}`),
          s('text', { x: b.cx, y: b.y + 84, 'text-anchor': 'middle', class: crewCls }, crewText),
        );
        if (isBn) {
          d.append(s('g', {},
            s('title', {}, 'Bottleneck: the station with the largest queue relative to its weekly hours.'),
            s('rect', { x: b.x + b.w - 80, y: b.y - 10, width: 76, height: 18, rx: 9, class: 'bntag' }),
            s('text', { x: b.x + b.w - 42, y: b.y + 3, 'text-anchor': 'middle', class: 'bntext' }, 'Bottleneck')));
        }
        continue;
      }

      // Horizontal. Queue bar: hours waiting, scaled so the dashed line is one week of this station's hours.
      const barMax = g.boxY - 12 - g.queueTop;
      const barX = b.x + b.w - 7;
      const barH = Math.min(barMax, (weeks / BAR_WEEKS) * barMax);
      const weekY = g.boxY - 12 - barMax / BAR_WEEKS;
      d.append(
        s('rect', { x: barX, y: g.queueTop, width: 7, height: barMax, class: 'barbg' }),
        s('rect', { x: barX, y: g.boxY - 12 - barH, width: 7, height: barH, class: weeks > 1 ? 'bar over' : 'bar' }, s('title', {}, barTitle)),
        s('line', { x1: barX - 3, x2: barX + 10, y1: weekY, y2: weekY, class: 'weekline' }),
      );
      if (weeks > BAR_WEEKS) d.append(s('text', { x: barX + 3.5, y: g.queueTop - 4, 'text-anchor': 'middle', class: 'small over' }, '+'));

      // Parts as dots, first in line at the bottom.
      const cols = Math.max(3, Math.floor((b.w - 14) / PITCH));
      const maxDots = cols * Math.floor(barMax / PITCH);
      let n = 0;
      lots.forEach((lot, li) => {
        const color = jobColor(view, lot.job);
        for (let k = 0; k < lot.quantity; k++) {
          if (n >= maxDots) return;
          const cx = b.x + 4 + (n % cols) * PITCH, cy = g.boxY - 16 - Math.floor(n / cols) * PITCH;
          d.append(s('circle', { cx, cy, r: 2.9, fill: color, opacity: li === 0 ? 1 : 0.5 }));
          n++;
        }
      });
      if (parts > maxDots) d.append(s('text', { x: b.x + 2, y: g.queueTop - 4, class: 'small' }, `+${parts - maxDots} more`));

      // Numbers inside the box, utilization under it.
      d.append(s('text', { x: b.cx, y: g.boxY + g.boxH - 8, 'text-anchor': 'middle', class: `small${weeks > 1 ? ' over' : ''}` }, queueText));
      d.append(
        s('rect', { x: b.x, y: g.boxY + g.boxH + 8, width: b.w, height: 7, class: 'barbg' }),
        s('rect', { x: b.x, y: g.boxY + g.boxH + 8, width: b.w * Math.min(1, u), height: 7, class: 'util' },
          s('title', {}, `Last week: busy ${pct(u)} of the hours it had`)),
        s('text', { x: b.cx, y: g.boxY + g.boxH + 28, 'text-anchor': 'middle', class: 'small' }, `busy last wk ${pct(u)}`),
        s('text', { x: b.cx, y: g.boxY + g.boxH + 42, 'text-anchor': 'middle', class: crewCls }, crewText),
      );
      if (isBn) {
        d.append(s('g', {},
          s('title', {}, 'Bottleneck: the station with the largest queue relative to its weekly hours.'),
          s('rect', { x: b.cx - 38, y: g.queueTop - 34, width: 76, height: 18, rx: 9, class: 'bntag' }),
          s('text', { x: b.cx, y: g.queueTop - 21, 'text-anchor': 'middle', class: 'bntext' }, 'Bottleneck')));
      }
    }

    // Lots on the move: out to the rail, along it, then into the next queue.
    for (const t of this.transits) {
      const k = Math.min(1, (now - t.start) / TRANSIT_MS);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const v = this.vertical;
      const [fa, fc] = v ? [t.from[1], t.from[0]] : t.from;
      const [ta, tc] = v ? [t.to[1], t.to[0]] : t.to;
      const along = fa + (ta - fa) * e;
      const across = k < 0.2 ? fc + (g.rail - fc) * (k / 0.2) : k > 0.8 ? g.rail + (tc - g.rail) * ((k - 0.8) / 0.2) : g.rail;
      const x = this.vertical ? across : along, y = this.vertical ? along : across;
      d.append(s('circle', { cx: x, cy: y, r: 7, fill: t.color, class: 'mover' }));
      if (t.lot.quantity > 0) d.append(s('text', { x, y: y + 3, 'text-anchor': 'middle', class: 'movertext' }, String(t.lot.quantity)));
    }

    // Legend.
    if (this.vertical) {
      d.append(
        s('text', { x: 8, y: 14, class: 'small' }, 'Dots: parts waiting, one per part, colored by job;'),
        s('text', { x: 8, y: 27, class: 'small' }, 'solid = first in line. Bar: hours waiting; dashed'),
        s('text', { x: 8, y: 40, class: 'small' }, 'mark = one week of that station\u2019s hours.'));
    } else {
      d.append(s('text', { x: MARGIN, y: 22, class: 'small' },
        'Dots: parts waiting, one per part, colored by job; solid = first in line. Bar: hours waiting; dashed mark = one week of that station\u2019s hours.'));
    }
  }
}

/** Horizontal geometry. Compact (phone landscape) is shorter so the floor fits the screen height. */
function horizontalGeo(width: number, compact: boolean): Geo {
  const queueTop = compact ? 64 : 92, boxY = compact ? 214 : 300, boxH = 62;
  const H = compact ? boxY + boxH + 52 : FLOOR_H;
  const rail = boxY + boxH / 2;
  return { W: width, H, queueTop, boxY, boxH, rail, start: [16, rail], ship: [width - MARGIN, rail] };
}
