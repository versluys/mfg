// The live factory floor: stations in route order, lots as dots queued in front of each station and
// travelling between them, queue hours against a week of the station's hours, last week's
// utilization, and the bottleneck marked. SVG redrawn every animation frame; no game rules here.
import type { Lot, Station, ShopView } from '../shared/game';
import { num, pct, s } from './dom';
import { weeklyHours } from './quote-math';

export const FLOOR_W = 1020;
export const FLOOR_H = 450;
const MARGIN = 34;
const QUEUE_TOP = 92;
const BOX_Y = 300;
const BOX_H = 62;
const PITCH = 8;
const TRANSIT_MS = 650;
/** The queue bar's full height stands for two weeks of the station's hours. */
const BAR_WEEKS = 2;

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

interface Box { st: Station; x: number; w: number; cx: number }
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
  private shipX = 0;
  private lastStation = new Map<string, string | null>();
  private transits: Transit[] = [];
  private boxEls = new Map<string, SVGElement>();
  private primed = false;

  constructor(private onSelect: (id: string) => void) {
    this.el = s('svg', { viewBox: `0 0 ${FLOOR_W} ${FLOOR_H}`, width: FLOOR_W, height: FLOOR_H, class: 'floor', role: 'img', 'aria-label': 'Factory floor' });
    this.el.append(this.staticLayer, this.dynamic);
  }

  private layout(view: ShopView): void {
    const key = view.stations.map(st => st.id).join('|');
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    const procs = processOrder(view);
    const cols = procs.length + 1;
    const colW = (FLOOR_W - 2 * MARGIN) / cols;
    this.boxes = [];
    procs.forEach((p, i) => {
      const group = view.stations.filter(st => st.process === p);
      const sub = colW / Math.max(1, group.length);
      group.forEach((st, k) => {
        const x = MARGIN + i * colW + k * sub + 5;
        const w = sub - 10;
        this.boxes.push({ st, x, w, cx: x + w / 2 });
      });
    });
    this.shipX = MARGIN + procs.length * colW + colW / 2;

    this.staticLayer.replaceChildren();
    this.boxEls.clear();
    const lineY = BOX_Y + BOX_H / 2;
    this.staticLayer.append(
      s('line', { x1: 12, y1: lineY, x2: this.shipX, y2: lineY, class: 'rail' }),
      s('text', { x: 12, y: lineY + 44, class: 'small' }, 'Released'),
      s('circle', { cx: 16, cy: lineY, r: 6, class: 'node' }),
      s('circle', { cx: this.shipX, cy: lineY, r: 14, class: 'node ship' }),
      s('text', { x: this.shipX, y: lineY + 4, 'text-anchor': 'middle', class: 'small strong' }, 'Ship'),
      s('line', { x1: MARGIN, y1: BOX_Y - 6, x2: FLOOR_W - MARGIN, y2: BOX_Y - 6, class: 'floorline' }),
    );
    for (const b of this.boxes) {
      const g = s('g', { tabindex: 0, role: 'button', class: 'station', 'aria-label': `${b.st.name}: select to see its queue`, 'data-id': b.st.id });
      const title = s('title', {}, `${b.st.name}. ${b.st.needsOperator ? `${b.st.hoursPerTurn} h a week per person, on one shift` : `${b.st.hoursPerTurn} h a week, unattended`}. Click or press Enter to inspect.`);
      const rect = s('rect', { x: b.x, y: BOX_Y, width: b.w, height: BOX_H, rx: 6, class: 'box' });
      g.append(title, rect);
      wrap(b.st.name, Math.max(8, Math.floor(b.w / 6.4))).slice(0, 3).forEach((line, i) => {
        g.append(s('text', { x: b.cx, y: BOX_Y + 14 + i * 12, 'text-anchor': 'middle', class: 'label' }, line));
      });
      g.addEventListener('click', () => this.onSelect(b.st.id));
      g.addEventListener('keydown', e => {
        const k = (e as KeyboardEvent).key;
        if (k === 'Enter' || k === ' ') { e.preventDefault(); e.stopPropagation(); this.onSelect(b.st.id); }
      });
      this.boxEls.set(b.st.id, rect);
      this.staticLayer.append(g);
    }
  }

  private anchor(stationId: string | null | undefined): [number, number] {
    const b = this.boxes.find(x => x.st.id === stationId);
    return b ? [b.cx, BOX_Y - 14] : [16, BOX_Y + BOX_H / 2];
  }

  update(view: ShopView, selected: string | null, now: number): void {
    this.layout(view);
    // Detect lots that moved since the last frame and start a transit for each.
    const present = new Map(view.lots.map(l => [l.id, l]));
    for (const lot of view.lots) {
      const prev = this.lastStation.get(lot.id);
      if (prev === undefined) {
        if (this.primed) this.transits.push({ lot, color: jobColor(view, lot.job), from: [16, BOX_Y + BOX_H / 2], to: this.anchor(lot.station), start: now });
      } else if (prev !== lot.station) {
        this.transits.push({ lot, color: jobColor(view, lot.job), from: this.anchor(prev), to: this.anchor(lot.station), start: now });
      }
    }
    for (const [id, st] of this.lastStation) {
      if (!present.has(id)) {
        this.transits.push({ lot: { id, job: '', step: 0, quantity: 0, station: null, knownDefects: 0 }, color: '#888', from: this.anchor(st), to: [this.shipX, BOX_Y + BOX_H / 2], start: now });
      }
    }
    this.lastStation = new Map(view.lots.map(l => [l.id, l.station]));
    this.primed = true;
    this.transits = this.transits.filter(t => now - t.start < TRANSIT_MS);
    const inTransit = new Set(this.transits.map(t => t.lot.id));

    const d = this.dynamic;
    d.replaceChildren();
    const barMax = BOX_Y - 12 - QUEUE_TOP;
    for (const b of this.boxes) {
      const st = b.st;
      const load = view.loads.find(l => l.station === st.id);
      const q = load?.queueHours ?? 0;
      const cap = weeklyHours(view, st);
      const weeks = cap > 0 ? q / cap : q > 0 ? Infinity : 0;
      const isBn = view.bottleneck === st.id;
      const rect = this.boxEls.get(st.id);
      rect?.setAttribute('class', `box${isBn ? ' bottleneck' : ''}${selected === st.id ? ' selected' : ''}`);

      // Queue bar: hours waiting, scaled so the dashed line is one week of this station's hours.
      const barX = b.x + b.w - 7;
      const barH = Math.min(barMax, (weeks / BAR_WEEKS) * barMax);
      const weekY = BOX_Y - 12 - barMax / BAR_WEEKS;
      d.append(
        s('rect', { x: barX, y: QUEUE_TOP, width: 7, height: barMax, class: 'barbg' }),
        s('rect', { x: barX, y: BOX_Y - 12 - barH, width: 7, height: barH, class: weeks > 1 ? 'bar over' : 'bar' },
          s('title', {}, `${num(q)} h waiting = ${num(weeks, 2)} weeks of this station's ${cap} h a week`)),
        s('line', { x1: barX - 3, x2: barX + 10, y1: weekY, y2: weekY, class: 'weekline' }),
      );
      if (weeks > BAR_WEEKS) d.append(s('text', { x: barX + 3.5, y: QUEUE_TOP - 4, 'text-anchor': 'middle', class: 'small over' }, '+'));

      // Parts as dots, first in line at the bottom.
      const cols = Math.max(3, Math.floor((b.w - 14) / PITCH));
      const maxDots = cols * Math.floor(barMax / PITCH);
      let n = 0;
      const lots = view.lots.filter(l => l.station === st.id && !inTransit.has(l.id));
      lots.forEach((lot, li) => {
        const color = jobColor(view, lot.job);
        for (let k = 0; k < lot.quantity; k++) {
          if (n >= maxDots) return;
          const cx = b.x + 4 + (n % cols) * PITCH, cy = BOX_Y - 16 - Math.floor(n / cols) * PITCH;
          d.append(s('circle', { cx, cy, r: 2.9, fill: color, opacity: li === 0 ? 1 : 0.5 }));
          n++;
        }
      });
      const parts = lots.reduce((a, l) => a + l.quantity, 0);
      if (parts > maxDots) d.append(s('text', { x: b.x + 2, y: QUEUE_TOP - 4, class: 'small' }, `+${parts - maxDots} more`));

      // Numbers inside the box, utilization under it.
      d.append(s('text', { x: b.cx, y: BOX_Y + BOX_H - 8, 'text-anchor': 'middle', class: `small${weeks > 1 ? ' over' : ''}` },
        cap > 0 ? `${num(q)} h = ${num(weeks)} wk` : `${num(q)} h, no crew`));
      const u = load?.utilization ?? 0;
      d.append(
        s('rect', { x: b.x, y: BOX_Y + BOX_H + 8, width: b.w, height: 7, class: 'barbg' }),
        s('rect', { x: b.x, y: BOX_Y + BOX_H + 8, width: b.w * Math.min(1, u), height: 7, class: 'util' },
          s('title', {}, `Last week: busy ${pct(u)} of the hours it had`)),
        s('text', { x: b.cx, y: BOX_Y + BOX_H + 28, 'text-anchor': 'middle', class: 'small' }, `busy last wk ${pct(u)}`),
        s('text', { x: b.cx, y: BOX_Y + BOX_H + 42, 'text-anchor': 'middle', class: `small${st.needsOperator && cap === 0 ? ' over' : ''}` },
          st.needsOperator ? crewLabel(view.crew[st.id] ?? 0) : 'unattended'),
      );
      if (isBn) {
        d.append(s('g', {},
          s('title', {}, 'Bottleneck: the station with the largest queue relative to its weekly hours.'),
          s('rect', { x: b.cx - 38, y: QUEUE_TOP - 34, width: 76, height: 18, rx: 9, class: 'bntag' }),
          s('text', { x: b.cx, y: QUEUE_TOP - 21, 'text-anchor': 'middle', class: 'bntext' }, 'Bottleneck')));
      }
    }

    // Lots on the move.
    for (const t of this.transits) {
      const k = Math.min(1, (now - t.start) / TRANSIT_MS);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const midY = BOX_Y + BOX_H / 2;
      // Travel down to the rail, along it, then up into the next queue.
      const x = t.from[0] + (t.to[0] - t.from[0]) * e;
      const y = k < 0.2 ? t.from[1] + (midY - t.from[1]) * (k / 0.2) : k > 0.8 ? midY + (t.to[1] - midY) * ((k - 0.8) / 0.2) : midY;
      d.append(s('circle', { cx: x, cy: y, r: 7, fill: t.color, class: 'mover' }));
      if (t.lot.quantity > 0) d.append(s('text', { x, y: y + 3, 'text-anchor': 'middle', class: 'movertext' }, String(t.lot.quantity)));
    }

    // Legend.
    d.append(s('text', { x: MARGIN, y: 22, class: 'small' },
      'Dots: parts waiting, one per part, colored by job; solid = first in line. Bar: hours waiting; dashed mark = one week of that station\u2019s hours.'));
  }
}
