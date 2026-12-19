// Where things stand on the shop floor (issue #47): one place per station, a taped pad beside it for
// waiting work, the dock, the door material comes in by, and the legs of the route between them.
// This is display geometry in floor units, not game data: the sim knows nothing of positions, and
// moving a machine here changes no rule and no number. x runs to the right, y toward the viewer.
//
// One rule from looking at drafts: a leg never runs directly behind a machine, because the machine
// would hide it and any plate travelling on it. Legs go around the open side.
import type { Station, StationId } from '../shared/game';

export const FLOOR = { w: 14, d: 10.5, wallH: 1.6 } as const;

export interface Rect { x0: number; y0: number; x1: number; y1: number }
/** A machine's footprint and height, and the pad where its waiting plates sit. */
export interface Slot extends Rect { h: number; pad: Rect }
export type Pt = readonly [number, number];

const slot = (x0: number, y0: number, x1: number, y1: number, h: number, pad: [number, number, number, number]): Slot =>
  ({ x0, y0, x1, y1, h, pad: { x0: pad[0], y0: pad[1], x1: pad[2], y1: pad[3] } });

/**
 * Places by process. The first is where the starting machine stands; any others are for machines
 * bought later. The front row, left to right, is print, bench, machining; the back row is the
 * bandsaw, the furnace and inspection, with the dock on the open right-hand side.
 */
const SLOTS: Record<string, Slot[]> = {
  print: [slot(0.8, 5.6, 3.3, 8.1, 1.6, [0.8, 8.4, 3.3, 9.2]), slot(0.8, 1.3, 3.3, 3.8, 1.6, [0.8, 4.1, 3.3, 4.9])],
  bench: [slot(5.2, 5.0, 8.2, 6.5, 0.7, [5.2, 6.8, 8.2, 7.6]), slot(4.4, 1.5, 6.9, 2.9, 0.7, [4.4, 3.1, 6.9, 3.8])],
  // The bandsaw (Eric, Dec 18): behind the bench it shares its people with, beside the furnace it follows.
  saw: [slot(7.05, 1.3, 8.05, 2.5, 0.9, [7.05, 2.7, 8.05, 3.4])],
  'stress-relief': [slot(9.2, 1.2, 10.8, 2.8, 1.3, [8.2, 1.2, 9.0, 2.8])],
  machining: [slot(10.2, 5.6, 12.7, 7.6, 1.2, [10.2, 7.9, 12.7, 8.7])],
  inspection: [slot(11.5, 1.4, 12.8, 2.8, 0.7, [10.95, 3.0, 12.4, 3.8])],
};

/** Places for a machine with no place of its own: a process this layout does not know, or a third unit. */
const SPARES: Slot[] = [
  slot(4.4, 8.7, 6.0, 10.1, 1.0, [6.2, 8.7, 7.0, 10.1]),
  slot(7.6, 8.7, 9.2, 10.1, 1.0, [9.4, 8.9, 10.2, 10.1]),
];

/** Finished plates wait here to ship. */
export const DOCK: Rect = { x0: 13.05, y0: 0.4, x1: 13.85, y1: 2.9 };
/** The door in the left wall where released material comes in. */
export const DOOR = { y0: 6.25, y1: 7.45, h: 1.25 } as const;

/**
 * The painted legs of the route, by "from>to". The ends are a process, 'in' (the material door) or
 * 'dock'. Only the first machine of each process has legs; other machines are reached straight across.
 */
const LEGS: Record<string, Pt[]> = {
  'in>print': [[0, 6.85], [0.8, 6.85]],
  'print>bench': [[3.3, 6.85], [4.2, 6.85], [4.2, 5.75], [5.2, 5.75]],
  'bench>stress-relief': [[7.4, 5.0], [7.4, 3.7], [9.6, 3.7], [9.6, 2.8]],
  'stress-relief>bench': [[10.4, 2.8], [10.4, 4.2], [7.9, 4.2], [7.9, 5.0]],
  // Printed plates go from the furnace to the saw to be cut off, then up to the bench.
  'stress-relief>saw': [[10.4, 2.8], [10.4, 4.2], [8.6, 4.2], [8.6, 3.05], [8.05, 3.05]],
  'saw>bench': [[7.9, 3.4], [7.9, 5.0]],
  // Bar comes in by the door, is cut into blanks at the saw, and goes to the mill.
  // It goes round the front of the printer, the only way past it that no machine hides.
  'in>saw': [[0, 7.2], [0.4, 7.2], [0.4, 9.6], [3.85, 9.6], [3.85, 4.2], [7.2, 4.2], [7.2, 3.4]],
  'saw>machining': [[7.9, 3.4], [7.9, 4.2], [9.6, 4.2], [9.6, 5.9], [10.2, 5.9]],
  'bench>machining': [[8.2, 5.75], [10.2, 5.75]],
  'machining>inspection': [[12.7, 6.6], [13.4, 6.6], [13.4, 3.4], [12.6, 3.4], [12.6, 2.8]],
  'inspection>dock': [[12.8, 2.1], [13.05, 2.1]],
};

export function allSlots(): Slot[] {
  return [...Object.values(SLOTS).flat(), ...SPARES];
}

export function legKeys(): string[] {
  return Object.keys(LEGS);
}

export function leg(from: string, to: string): Pt[] | null {
  return LEGS[`${from}>${to}`] ?? null;
}

export interface Placed { slot: Slot; /** True for the first machine of its process, the one the painted legs reach. */ primary: boolean }

/** A place for every in-house station, in the order the view lists them. A station that finds none is left off the floor. */
export function assignSlots(stations: Station[]): Map<StationId, Placed> {
  const out = new Map<StationId, Placed>();
  const used = new Map<string, number>();
  let spare = 0;
  for (const st of stations) {
    if (st.kind === 'outside') continue;
    const n = used.get(st.process) ?? 0;
    used.set(st.process, n + 1);
    const own = SLOTS[st.process]?.[n];
    const s = own ?? SPARES[spare++];
    if (s) out.set(st.id, { slot: s, primary: own !== undefined && n === 0 });
  }
  return out;
}

export function center(r: Rect): Pt {
  return [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
}

/** Side of a plate, and the room each takes on a pad. */
export const PLATE = 0.66;
const PITCH = 0.74;
const PLATE_H = 0.12;
/** Plates stack this many high before the rest are only counted. */
const MAX_LAYERS = 3;

/**
 * Where the first n plates sit on a pad or the dock: in a row along its long side, then stacked.
 * Returns fewer than n places when the pad is full; the caller says how many more there are.
 */
export function plateSpots(r: Rect, n: number): [number, number, number][] {
  const alongX = r.x1 - r.x0 >= r.y1 - r.y0;
  const len = alongX ? r.x1 - r.x0 : r.y1 - r.y0;
  const perLayer = Math.max(1, Math.floor((len - 0.1) / PITCH));
  const spots: [number, number, number][] = [];
  for (let i = 0; i < n && i < perLayer * MAX_LAYERS; i++) {
    const layer = Math.floor(i / perLayer), k = i % perLayer;
    const x = alongX ? r.x0 + 0.07 + k * PITCH : r.x0 + (r.x1 - r.x0 - PLATE) / 2;
    const y = alongX ? r.y0 + (r.y1 - r.y0 - PLATE) / 2 : r.y0 + 0.07 + k * PITCH;
    spots.push([x, y, layer * (PLATE_H + 0.03)]);
  }
  return spots;
}

/**
 * The way a plate travels. `from` and `to` name the ends: a process (for the first machine of that
 * process), 'in', 'dock', or '' for a machine the painted legs do not reach. When a painted leg joins
 * the two it is followed; otherwise the plate goes straight across, along x and then y.
 */
export function travelPath(from: string, fromAt: Pt, to: string, toAt: Pt): Pt[] {
  const l = from && to ? leg(from, to) : null;
  if (l) return [...l, toAt];
  return [fromAt, [toAt[0], fromAt[1]], toAt];
}

/** A point a share k (0 to 1) of the way along a path. */
export function along(path: Pt[], k: number): Pt {
  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Pt, b = path[i] as Pt;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segs.push(d);
    total += d;
  }
  let want = total * Math.max(0, Math.min(1, k));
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

/** A path moved sideways by `off` floor units, mitred at the corners, so several lines can run side by side. */
export function offsetPath(path: Pt[], off: number): Pt[] {
  if (off === 0 || path.length < 2) return [...path];
  const normals: Pt[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Pt, b = path[i] as Pt;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    normals.push([-(b[1] - a[1]) / d, (b[0] - a[0]) / d]);
  }
  return path.map((p, i) => {
    const n1 = normals[Math.max(0, i - 1)] as Pt, n2 = normals[Math.min(normals.length - 1, i)] as Pt;
    const dot = n1[0] * n2[0] + n1[1] * n2[1];
    const m = 1 + dot > 0.1 ? off / (1 + dot) : off;
    return [p[0] + (n1[0] + n2[0]) * m, p[1] + (n1[1] + n2[1]) * m] as Pt;
  });
}
