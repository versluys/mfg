// The live shop floor, seen from a fixed camera (issue #47; Eric, Dec 18: dimetric with perspective).
// Machines stand at fixed places with a taped pad beside each. Work is drawn as build plates, one
// per lot, in the lot's family color with the part count on it: on the pad it is waiting, on the
// machine it is in work, over the line it is on its way to the next station. Each family's route is
// a colored line on the floor. Outside the day shift the floor goes dark and only a station that is
// working stays lit, so the hours the printer runs against a dark bench can be seen.
// Plain SVG through camera.ts; no 3D library and no game rules here.
import type { ShopView, Station } from '../shared/game';
import { DIMETRIC, fitCamera, makeCamera, project, type Camera } from './camera';
import { h, s } from './dom';
import { floorLight, laneModel, stationLabel, stationState, textOn, weeksText, type StationState } from './load';
import { familyColor, jobColor, shortName } from './palette';
import { BN_TIP } from './panels';
import { along, assignSlots, center, DOCK, DOOR, FLOOR, leg, offsetPath, PLATE, plateSpots, travelPath, type Placed, type Pt, type Rect, type Slot } from './shop-layout';

/** The room the floor may take. The drawing is fitted inside it and centered across the width. */
export interface SceneMode { width: number; height: number; compact: boolean }

const TRANSIT_MS = 700;
/** Sideways gap between the family lines on the floor, and half the width of one line, in floor units. */
const LINE_GAP = 0.13, LINE_HALF = 0.045;
/** Width of the station panel, in pixels (styles.css, .hud). On a wide desktop a strip this wide is kept free beside the floor for it. */
const HUD_W = 300;
const WIDE = 900;
/** How high a travelling plate is carried over the line. */
const CARRY = 0.4;
const PLATE_H = 0.12;

type P3 = [number, number, number];
interface Transit { id: string; job: string; quantity: number; path: Pt[]; start: number }
interface Box2 { x0: number; y0: number; x1: number; y1: number }
interface Item { depth: number; el: SVGElement }

function shade(hex: string, f: number): string {
  const v = hex.replace('#', '');
  const c = [0, 2, 4].map(i => Math.max(0, Math.min(255, Math.round(parseInt(v.slice(i, i + 2), 16) * f))));
  return `#${c.map(n => n.toString(16).padStart(2, '0')).join('')}`;
}

function grow(r: Rect, by: number): Rect {
  return { x0: r.x0 - by, y0: r.y0 - by, x1: r.x1 + by, y1: r.y1 + by };
}

const corners = (r: Rect, z = 0): P3[] => [[r.x0, r.y0, z], [r.x1, r.y0, z], [r.x1, r.y1, z], [r.x0, r.y1, z]];

export class Scene {
  readonly el: HTMLElement;
  /** Key to the family colors and to what a plate's place means, shown above the floor. */
  readonly legend: HTMLElement;
  private svg: SVGElement;
  private staticLayer = s('g');
  private dynamic = s('g');
  private hits = s('g');
  private leader = s('line', { class: 'sc-leader', visibility: 'hidden' });
  private tags = h('div', { class: 'sctags' });
  private hudHost = h('div', { class: 'schud' });
  private cam: Camera = makeCamera(DIMETRIC, FLOOR.w / 2, FLOOR.d / 2);
  private W = 0;
  private H = 0;
  private compact = false;
  private strip = 0;
  private dockBox: Box2 | null = null;
  private placed = new Map<string, Placed>();
  private bounds = new Map<string, Box2>();
  private tagEls = new Map<string, HTMLElement>();
  private tagKeys = new Map<string, string>();
  private layoutKey = '';
  private stateKey = '';
  private legendKey = '';
  private lastStation = new Map<string, string | null>();
  private primed = false;
  private transits: Transit[] = [];
  private hudFor: string | null = null;

  constructor(private onSelect: (id: string | null) => void) {
    this.svg = s('svg', { class: 'scsvg', role: 'img', 'aria-label': 'The shop floor' });
    this.svg.append(this.staticLayer, this.dynamic, this.hits, this.leader);
    // A click or tap on the bare floor puts the station panel away.
    this.svg.addEventListener('click', e => { if (!(e.target as Element).closest('.station')) this.onSelect(null); });
    this.el = h('div', { class: 'scene' }, this.svg, this.tags, this.hudHost);
    this.legend = h('div', { class: 'legend' });
  }

  private pt(p: P3): string {
    const q = project(this.cam, p[0], p[1], p[2]);
    return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
  }

  private poly(pts: P3[], cls: string, attrs: Record<string, string | number> = {}): SVGElement {
    return s('polygon', { points: pts.map(p => this.pt(p)).join(' '), class: cls, ...attrs });
  }

  /** The three faces of a box the camera can see: front, right side, top. */
  private box(r: Rect, z0: number, z1: number, front: string, side: string, top: string, fills?: [string, string, string]): SVGElement[] {
    const fill = (i: 0 | 1 | 2): Record<string, string> => (fills ? { fill: fills[i] } : {});
    return [
      this.poly([[r.x0, r.y1, z0], [r.x1, r.y1, z0], [r.x1, r.y1, z1], [r.x0, r.y1, z1]], front, fill(0)),
      this.poly([[r.x1, r.y0, z0], [r.x1, r.y1, z0], [r.x1, r.y1, z1], [r.x1, r.y0, z1]], side, fill(1)),
      this.poly(corners(r, z1), top, fill(2)),
    ];
  }

  private disc(x: number, y: number, radius: number, cls: string): SVGElement {
    const pts: P3[] = [];
    for (let i = 0; i < 20; i++) pts.push([x + radius * Math.cos((i * Math.PI) / 10), y + radius * Math.sin((i * Math.PI) / 10), 0]);
    return this.poly(pts, cls);
  }

  private drawLegend(view: ShopView): void {
    const key = view.families.map(f => f.id).join('|');
    if (key === this.legendKey) return;
    this.legendKey = key;
    this.legend.replaceChildren(
      ...view.families.map(f => h('span', { class: 'lg', title: f.name },
        h('i', { class: 'lgline', style: `background:${familyColor(view, f.id)}` }), shortName(f.name))),
      h('span', { class: 'lg more', title: 'Each plate is one lot in its family\u2019s color. The number on it is the parts in the lot. On the dashed tape beside a station it is waiting, first in line nearest the start of the tape. On the machine it is in work. Over the line it is on its way to the next station.' },
        h('i', { class: 'lgplate' }), 'one lot: on the tape waiting, on the machine in work'),
      h('span', { class: 'lg more', title: 'Outside the day shift (weekdays 08:00 to 16:00) the floor is drawn dark. A station that is working stays lit.' },
        h('i', { class: 'lgnight' }), 'dark floor: off shift'),
      h('span', { class: 'lg more', title: 'When someone is in outside the day shift, on a second shift or on weekend overtime, the floor is dimmed, not dark. A station that is working stays lit.' },
        h('i', { class: 'lgnight lgdim' }), 'dimmed: second shift or overtime'));
  }

  private layout(view: ShopView, mode: SceneMode): void {
    const key = `${view.stations.map(st => `${st.id}:${st.process}`).join('|')}|${view.families.map(f => f.id + ':' + f.route.map(r => r.process).join('>')).join('|')}|${Math.round(mode.width)}|${Math.round(mode.height)}|${mode.compact}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.stateKey = '';
    this.compact = mode.compact;
    // Plates in flight were drawn in the old geometry; drop them rather than jump.
    this.transits = [];
    this.placed = assignSlots(view.stations);

    // On a wide desktop the floor sits to the left and a strip is kept free beside it, where the panel
    // of a station on the right-hand side can open without covering a machine. Otherwise the floor
    // takes the full width and is centered.
    this.strip = !mode.compact && mode.width >= WIDE ? HUD_W + 8 : 0;
    const fit = fitCamera(DIMETRIC, FLOOR, Math.max(240, mode.width - this.strip), Math.max(160, mode.height));
    this.W = Math.max(fit.width + this.strip, Math.round(mode.width));
    this.H = fit.height;
    this.cam = { ...fit.cam, ox: fit.cam.ox + (this.strip ? 0 : (this.W - fit.width) / 2) };
    this.svg.setAttribute('viewBox', `0 0 ${this.W} ${this.H}`);
    this.svg.setAttribute('width', String(this.W));
    this.svg.setAttribute('height', String(this.H));
    this.el.style.width = `${this.W}px`;
    this.el.style.height = `${this.H}px`;
    this.el.classList.toggle('compact', mode.compact);

    const st = this.staticLayer;
    st.replaceChildren();
    const whole: Rect = { x0: 0, y0: 0, x1: FLOOR.w, y1: FLOOR.d };
    st.append(this.poly(corners(whole), 'sc-floor'));
    for (let x = 1; x < FLOOR.w; x++) st.append(s('polyline', { points: `${this.pt([x, 0, 0])} ${this.pt([x, FLOOR.d, 0])}`, class: 'sc-grid' }));
    for (let y = 1; y < FLOOR.d; y++) st.append(s('polyline', { points: `${this.pt([0, y, 0])} ${this.pt([FLOOR.w, y, 0])}`, class: 'sc-grid' }));
    st.append(
      this.poly([[0, 0, 0], [FLOOR.w, 0, 0], [FLOOR.w, 0, FLOOR.wallH], [0, 0, FLOOR.wallH]], 'sc-wall back'),
      this.poly([[0, 0, 0], [0, FLOOR.d, 0], [0, FLOOR.d, FLOOR.wallH], [0, 0, FLOOR.wallH]], 'sc-wall left'),
      this.poly([[0, DOOR.y0, 0], [0, DOOR.y1, 0], [0, DOOR.y1, DOOR.h], [0, DOOR.y0, DOOR.h]], 'sc-door'),
      this.poly(corners(whole), 'sc-edge'));

    // One line per family along the legs of its route, side by side.
    const n = view.families.length;
    const arrows = new Map<string, Pt[]>();
    view.families.forEach((f, fi) => {
      const off = (fi - (n - 1) / 2) * LINE_GAP;
      const seq = ['in'];
      for (const stp of f.route) if (stp.process !== seq[seq.length - 1]) seq.push(stp.process);
      seq.push('dock');
      for (let i = 1; i < seq.length; i++) {
        const l = leg(seq[i - 1] as string, seq[i] as string);
        if (!l) continue;
        arrows.set(`${seq[i - 1]}>${seq[i]}`, l);
        const a = offsetPath(l, off - LINE_HALF), b = offsetPath(l, off + LINE_HALF).reverse();
        st.append(this.poly([...a, ...b].map(p => [p[0], p[1], 0] as P3), 'sc-line', { fill: familyColor(view, f.id) }));
      }
    });
    // An arrowhead where each leg arrives, so the direction of the route can be read with nothing moving.
    for (const l of arrows.values()) {
      const e = l[l.length - 1] as Pt, p = l[l.length - 2] as Pt;
      const d = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1;
      const ux = (e[0] - p[0]) / d, uy = (e[1] - p[1]) / d;
      const back = Math.min(0.34, d * 0.8), half = 0.24;
      st.append(this.poly([[e[0], e[1], 0], [e[0] - ux * back - uy * half, e[1] - uy * back + ux * half, 0], [e[0] - ux * back + uy * half, e[1] - uy * back - ux * half, 0]], 'sc-arrow'));
    }
    for (const p of this.placed.values()) st.append(this.poly(corners(p.slot.pad), 'sc-pad'));
    st.append(this.poly(corners(DOCK), 'sc-dock'));
    const dq = corners(DOCK).map(c => project(this.cam, c[0], c[1], c[2]));
    this.dockBox = { x0: Math.min(...dq.map(q => q.x)), y0: Math.min(...dq.map(q => q.y)), x1: Math.max(...dq.map(q => q.x)), y1: Math.max(...dq.map(q => q.y)) };

    // One target per station over its machine, kept across redraws so keyboard focus is not lost.
    this.hits.replaceChildren();
    this.bounds.clear();
    for (const stn of view.stations) {
      const p = this.placed.get(stn.id);
      if (!p) continue;
      const sl = p.slot;
      const ps = [...corners(sl, 0), ...corners(sl, sl.h + 0.3)].map(c => project(this.cam, c[0], c[1], c[2]));
      let x0 = Math.min(...ps.map(q => q.x)), x1 = Math.max(...ps.map(q => q.x));
      let y0 = Math.min(...ps.map(q => q.y)), y1 = Math.max(...ps.map(q => q.y));
      // Tap targets are at least 44 px each way.
      if (x1 - x0 < 44) { const m = (x0 + x1) / 2; x0 = m - 22; x1 = m + 22; }
      if (y1 - y0 < 44) { const m = (y0 + y1) / 2; y0 = m - 22; y1 = m + 22; }
      this.bounds.set(stn.id, { x0, y0, x1, y1 });
      const g = s('g', { tabindex: 0, role: 'button', class: 'station', 'aria-label': `${stn.name}: open its queue`, 'data-id': stn.id },
        s('title', {}, `${stn.name}. ${stn.needsOperator ? `${stn.hoursPerTurn} h a week per person, on one shift` : `${stn.hoursPerTurn} h a week, unattended`}. Click, tap or press Enter to open its queue.`),
        s('rect', { x: x0.toFixed(1), y: y0.toFixed(1), width: (x1 - x0).toFixed(1), height: (y1 - y0).toFixed(1), class: 'hit' }));
      g.addEventListener('click', e => { e.stopPropagation(); this.onSelect(stn.id); });
      g.addEventListener('keydown', e => {
        const k = (e as KeyboardEvent).key;
        if (k === 'Enter' || k === ' ') { e.preventDefault(); e.stopPropagation(); this.onSelect(stn.id); }
      });
      this.hits.append(g);
    }

    // Tags: one over each machine, and a word at each end of the route.
    this.tagEls.clear();
    this.tagKeys.clear();
    this.tags.replaceChildren();
    for (const stn of view.stations) {
      if (!this.placed.has(stn.id)) continue;
      const t = h('div', { class: 'sctag' });
      this.tagEls.set(stn.id, t);
      this.tags.append(t);
    }
    // The two ends of the route, named outside the floor where no tag will sit on them.
    const door = project(this.cam, 0, DOOR.y1 + 0.3, 0);
    const dock = project(this.cam, FLOOR.w + 0.25, (DOCK.y0 + DOCK.y1) / 2, 0);
    this.tags.append(
      h('div', { class: 'scword', style: `left:${door.x.toFixed(0)}px;top:${door.y.toFixed(0)}px;transform:translate(-100%,2px)` }, 'Released'),
      h('div', { class: 'scword strong', style: `left:${dock.x.toFixed(0)}px;top:${dock.y.toFixed(0)}px;transform:translate(0,-50%)` }, 'Ship'));
    this.positionHud();
  }

  /** A machine. `lit` is false for a station standing dark off shift; `working` lights a printer's window. */
  private machine(stn: Station, sl: Slot, lit: boolean, working: boolean): SVGElement {
    const g = s('g', { class: `mach${lit ? ' lit' : ''}${working ? ' work' : ''}` });
    g.append(...this.box(sl, 0, sl.h, 'mf', 'ms', 'mt'));
    if (stn.kind === 'furnace') {
      g.append(this.poly([[sl.x0 + 0.3, sl.y1, 0.15], [sl.x1 - 0.3, sl.y1, 0.15], [sl.x1 - 0.3, sl.y1, sl.h - 0.25], [sl.x0 + 0.3, sl.y1, sl.h - 0.25]], 'mdoor'));
    } else if (stn.kind === 'bench' || stn.kind === 'inspection') {
      g.append(this.poly(corners(grow(sl, -0.14), sl.h), 'minset'));
    } else if (stn.kind === 'machine' && !stn.needsOperator) {
      g.append(this.poly([[sl.x0 + 0.35, sl.y1, sl.h * 0.34], [sl.x1 - 0.35, sl.y1, sl.h * 0.34], [sl.x1 - 0.35, sl.y1, sl.h * 0.82], [sl.x0 + 0.35, sl.y1, sl.h * 0.82]], 'mwin'));
    } else if (stn.kind === 'machine') {
      g.append(...this.box({ x0: sl.x0 + 0.2, y0: sl.y0 + 0.2, x1: sl.x0 + 1.0, y1: sl.y0 + 1.0 }, sl.h, sl.h + 0.5, 'mf', 'ms', 'mt'));
    }
    return g;
  }

  private plate(x: number, y: number, z: number, color: string, quantity: number, cls: string): Item {
    const r: Rect = { x0: x, y0: y, x1: x + PLATE, y1: y + PLATE };
    const g = s('g', { class: `plate${cls}` });
    g.append(...this.box(r, z, z + PLATE_H, 'pf', 'ps', 'ptop', [shade(color, 0.7), shade(color, 0.55), color]));
    const c = project(this.cam, x + PLATE / 2, y + PLATE / 2, z + PLATE_H);
    if (!this.compact && quantity > 0) {
      const size = Math.max(9, (11.5 * c.k * this.cam.scale) / 44);
      g.append(s('text', { x: c.x.toFixed(1), y: (c.y + size * 0.36).toFixed(1), 'text-anchor': 'middle', 'font-size': size.toFixed(1), fill: textOn(color), class: 'pnum' }, String(quantity)));
    }
    return { depth: c.depth, el: g };
  }

  /** The end of a journey: a station's pad, the dock, or the door. `key` names it for the painted legs. */
  private stop(view: ShopView, stationId: string | null, finished: boolean, arriving: boolean): { key: string; at: Pt } | null {
    if (stationId === null) {
      if (finished) return { key: 'dock', at: center(DOCK) };
      return { key: arriving ? '' : 'in', at: [0, (DOOR.y0 + DOOR.y1) / 2] };
    }
    const p = this.placed.get(stationId);
    const stn = view.stations.find(x => x.id === stationId);
    if (!p || !stn) return null;
    return { key: p.primary ? stn.process : '', at: arriving ? center(p.slot.pad) : center(p.slot) };
  }

  update(view: ShopView, selected: string | null, now: number, mode: SceneMode): void {
    this.drawLegend(view);
    this.layout(view, mode);

    const routeLen = (jobId: string) => view.families.find(f => f.id === view.jobs.find(j => j.id === jobId)?.family)?.route.length ?? 0;
    const done = (l: { job: string; step: number; station: string | null }) => l.station === null && l.step >= routeLen(l.job);

    // A lot that changed station since the last frame travels there along the line.
    const still = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const lot of view.lots) {
      const prev = this.lastStation.get(lot.id);
      const moved = prev === undefined ? this.primed : prev !== lot.station;
      if (!moved || still) continue;
      const from = this.stop(view, prev ?? null, false, false);
      const to = this.stop(view, lot.station, done(lot), true);
      if (from && to) this.transits.push({ id: lot.id, job: lot.job, quantity: lot.quantity, path: travelPath(from.key, from.at, to.key, to.at), start: now });
    }
    this.lastStation = new Map(view.lots.map(l => [l.id, l.station]));
    this.primed = true;
    const moving = this.transits.length > 0;
    this.transits = this.transits.filter(t => now - t.start < TRANSIT_MS);
    const inTransit = new Set(this.transits.map(t => t.id));

    // Outside the day shift only working stations are lit; the floor is dim with someone in, dark with nobody.
    const light = floorLight(view);
    const night = light !== 'day';
    const states = new Map(view.stations.map(stn => [stn.id, stationState(view, stn)]));
    const key = `${light}|${selected}|${view.bottleneck}|${view.lots.map(l => `${l.id}@${l.station}${l.inWork ? '*' : ''}${done(l) ? '!' : ''}`).join(',')}|${[...states.values()].map(x => (x.working ? 2 : x.staffed ? 1 : 0)).join('')}`;
    if (key !== this.stateKey || moving || this.transits.length > 0) {
      this.stateKey = key;
      this.el.classList.toggle('night', light === 'dark');
      this.el.classList.toggle('dim', light === 'dim');
      this.draw(view, selected, now, night, states, inTransit, done);
    }
    this.updateTags(view, states, inTransit);
  }

  private draw(view: ShopView, selected: string | null, now: number, night: boolean, states: Map<string, { working: boolean; staffed?: boolean }>,
    inTransit: Set<string>, done: (l: { job: string; step: number; station: string | null }) => boolean): void {
    const under: SVGElement[] = [];
    const items: Item[] = [];
    for (const stn of view.stations) {
      const p = this.placed.get(stn.id);
      if (!p) continue;
      const sl = p.slot;
      const [cx, cy] = center(sl);
      const working = states.get(stn.id)?.working ?? false;
      if (night && working) under.push(this.disc(cx, cy, 3.1, 'sc-pool'), this.disc(cx, cy, 2.0, 'sc-pool'));
      if (view.bottleneck === stn.id) under.push(this.poly(corners(grow(sl, 0.22)), 'sc-tape bn'));
      if (selected === stn.id) under.push(this.poly(corners(grow(sl, 0.36)), 'sc-tape sel'));
      // Outside the day shift a station is lit when it is working or its people are in.
      const lit = !night || working || states.get(stn.id)?.staffed === true;
      items.push({ depth: project(this.cam, cx, cy).depth, el: this.machine(stn, sl, lit, working) });

      const here = view.lots.filter(l => l.station === stn.id && !inTransit.has(l.id));
      const inWork = here.filter(l => l.inWork), waiting = here.filter(l => !l.inWork);
      // In work: on the machine. A furnace load can hold several lots; they sit side by side.
      const span = sl.x1 - sl.x0 - 0.3, room = Math.max(1, Math.floor(span / (PLATE + 0.08)));
      inWork.slice(0, room).forEach((l, i, arr) => {
        const x = cx - (arr.length * (PLATE + 0.08) - 0.08) / 2 + i * (PLATE + 0.08) + (stn.kind === 'machine' && stn.needsOperator ? 0.3 : 0);
        const y = cy - PLATE / 2 + (stn.kind === 'machine' && stn.needsOperator ? 0.2 : 0);
        items.push(this.plate(x, y, sl.h, jobColor(view, l.job), l.quantity, ` inwork${lit ? ' lit' : ''}`));
      });
      plateSpots(sl.pad, waiting.length).forEach((sp, i) => {
        const l = waiting[i];
        if (l) items.push(this.plate(sp[0], sp[1], sp[2], jobColor(view, l.job), l.quantity, lit ? ' lit' : ''));
      });
    }
    const shipped = view.lots.filter(l => done(l) && !inTransit.has(l.id));
    plateSpots(DOCK, shipped.length).forEach((sp, i) => {
      const l = shipped[i];
      if (l) items.push(this.plate(sp[0], sp[1], sp[2], jobColor(view, l.job), l.quantity, night ? '' : ' lit'));
    });
    for (const t of this.transits) {
      const k = Math.min(1, (now - t.start) / TRANSIT_MS);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const [x, y] = along(t.path, e);
      under.push(this.disc(x, y, 0.42, 'sc-shadow'));
      const it = this.plate(x - PLATE / 2, y - PLATE / 2, CARRY, jobColor(view, t.job), t.quantity, ' mover lit');
      items.push(it);
    }
    items.sort((a, b) => a.depth - b.depth);
    this.dynamic.replaceChildren(...under, ...items.map(i => i.el));
  }

  private updateTags(view: ShopView, states: Map<string, { text: string; working: boolean }>, inTransit: Set<string>): void {
    let changed = false;
    for (const stn of view.stations) {
      const p = this.placed.get(stn.id), el = this.tagEls.get(stn.id);
      if (!p || !el) continue;
      const m = laneModel(view, stn);
      const st: StationState = states.get(stn.id) ?? { text: '', working: false };
      const here = view.lots.filter(l => l.station === stn.id && !inTransit.has(l.id));
      const waiting = here.filter(l => !l.inWork).length;
      const extra = waiting - plateSpots(p.slot.pad, waiting).length;
      const lifted = here.some(l => l.inWork);
      const isBn = view.bottleneck === stn.id;
      const hidden = this.hudFor === stn.id;
      const wk = weeksText(m.weeks);
      const over = m.weeks === null || m.weeks > 1;
      const key = `${wk}|${st.text}|${st.working}|${isBn}|${extra}|${lifted}|${hidden}|${this.compact}|${over}`;
      if (this.tagKeys.get(stn.id) === key) continue;
      this.tagKeys.set(stn.id, key);
      changed = true;
      const [cx, cy] = center(p.slot);
      const at = project(this.cam, cx, cy, p.slot.h + (lifted ? 0.5 : 0.22));
      el.dataset.x = at.x.toFixed(0);
      el.style.left = `${at.x.toFixed(0)}px`;
      el.style.top = `${(at.y - 6).toFixed(0)}px`;
      el.className = `sctag${isBn ? ' bn' : ''}${hidden ? ' hid' : ''}${st.away ? ' away' : ''}`;
      if (this.compact) {
        // A phone's tag is one word; the owner being out selling is worth a second.
        el.replaceChildren(h('b', {}, stationLabel(stn, true)), ...(st.away ? [h('span', { class: 'ts' }, 'out selling')] : []));
        continue;
      }
      el.replaceChildren(
        h('span', { class: 'tl' },
          h('i', { class: `lamp${st.working ? ' on' : ''}` }),
          h('b', {}, stationLabel(stn, true)),
          h('span', { class: `num${over ? ' over' : ''}` }, wk),
          isBn ? h('span', { class: 'pill', title: BN_TIP }, 'Bottleneck') : null),
        h('span', { class: 'ts' }, extra > 0 ? `${st.text}, ${extra} more lot${extra === 1 ? '' : 's'} waiting` : st.text));
    }
    if (changed) this.spreadTags();
  }

  /** Two tags that would sit on each other are moved apart sideways, the right-hand one to the right. */
  private spreadTags(): void {
    const els = [...this.tagEls.values()].filter(e => !e.classList.contains('hid'));
    for (const e of els) e.style.left = `${e.dataset.x ?? 0}px`;
    const byX = els.sort((a, b) => Number(a.dataset.x ?? 0) - Number(b.dataset.x ?? 0));
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < byX.length; i++) {
        for (let j = i + 1; j < byX.length; j++) {
          const a = (byX[i] as HTMLElement).getBoundingClientRect(), bEl = byX[j] as HTMLElement, b = bEl.getBoundingClientRect();
          if (a.width === 0 || b.width === 0) continue;
          const overX = Math.min(a.right, b.right) - Math.max(a.left, b.left), overY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (overX > 0 && overY > 0) bEl.style.left = `${(parseFloat(bEl.style.left) + overX + 4).toFixed(0)}px`;
        }
      }
    }
  }

  /** Show a station's panel floating by its machine, or put it away with null. Desktop only; a phone opens a sheet. */
  setHud(panel: HTMLElement | null, stationId: string | null): void {
    if (panel) { if (this.hudHost.firstChild !== panel) this.hudHost.replaceChildren(panel); } else this.hudHost.replaceChildren();
    this.hudFor = panel ? stationId : null;
    this.tagKeys.clear();
    this.positionHud();
  }

  /**
   * Put the panel where it hides the least: tried above, to either side and below the machine, the
   * place that covers the fewest other machines wins. A thin leader joins it to its machine.
   */
  positionHud(): void {
    const panel = this.hudHost.firstElementChild as HTMLElement | null;
    const bb = this.hudFor ? this.bounds.get(this.hudFor) : undefined;
    if (!panel || !bb) { this.leader.setAttribute('visibility', 'hidden'); return; }
    const w = panel.offsetWidth || HUD_W, hh = panel.offsetHeight || 190, gap = 10;
    // The panel may rise a little above the floor, over the key, and no further.
    const clampX = (x: number) => Math.max(4, Math.min(this.W - w - 4, x));
    const clampY = (y: number) => Math.max(-36, Math.min(Math.max(-36, this.H - hh - 4), y));
    const mx = (bb.x0 + bb.x1) / 2, my = (bb.y0 + bb.y1) / 2;
    const tries: [number, number][] = [[clampX(mx - w / 2), clampY(bb.y0 - gap - hh)]];
    if (this.strip) tries.push([this.W - w - 4, clampY(my - hh / 2)]);
    tries.push([clampX(bb.x1 + gap), clampY(my - hh / 2)], [clampX(bb.x0 - gap - w), clampY(my - hh / 2)], [clampX(mx - w / 2), clampY(bb.y1 + gap)]);
    const overlap = (x: number, y: number, o: Box2) => Math.max(0, Math.min(x + w, o.x1) - Math.max(x, o.x0)) * Math.max(0, Math.min(y + hh, o.y1) - Math.max(y, o.y0));
    let best = tries[0] as [number, number], bestCost = Infinity;
    for (const t of tries) {
      // Covering a machine, the dock or the key above the floor costs the area covered; being far
      // from its own machine costs a little.
      let cost = 3 * Math.hypot(t[0] + w / 2 - mx, t[1] + hh / 2 - my) + Math.max(0, -t[1]) * w * 0.5;
      for (const [id, o] of this.bounds) cost += overlap(t[0], t[1], o) * (id === this.hudFor ? 1.5 : 1);
      if (this.dockBox) cost += overlap(t[0], t[1], this.dockBox);
      if (cost < bestCost - 1) { bestCost = cost; best = t; }
    }
    panel.style.left = `${best[0].toFixed(0)}px`;
    panel.style.top = `${best[1].toFixed(0)}px`;
    // Leader from the nearest point of the panel to the middle of the machine.
    const nx = Math.max(best[0], Math.min(best[0] + w, mx)), ny = Math.max(best[1], Math.min(best[1] + hh, my));
    this.leader.setAttribute('x1', mx.toFixed(1));
    this.leader.setAttribute('y1', my.toFixed(1));
    this.leader.setAttribute('x2', nx.toFixed(1));
    this.leader.setAttribute('y2', ny.toFixed(1));
    this.leader.setAttribute('visibility', 'visible');
  }
}
