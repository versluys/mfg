// The floor layout: places do not collide, legs stay visible, bought machines find a place. Runs in node.
import { describe, expect, it } from 'vitest';
import type { Station } from '../shared/game';
import { optionA } from '../data';
import { DIMETRIC } from './camera';
import { allSlots, along, assignSlots, DOCK, FLOOR, leg, legKeys, offsetPath, plateSpots, travelPath, type Pt, type Rect } from './shop-layout';

const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.y0 < b.y1 - 1e-9 && b.y0 < a.y1 - 1e-9;
const inside = (r: Rect) => r.x0 >= 0 && r.y0 >= 0 && r.x1 <= FLOOR.w && r.y1 <= FLOOR.d;
const station = (id: string, process: string, kind: Station['kind'] = 'machine'): Station =>
  ({ id, name: id, kind, process, hoursPerTurn: 40, setupHours: 0, batchSize: 1, needsOperator: true, costPerTurn: 0 });

describe('places on the floor', () => {
  const rects: [string, Rect][] = allSlots().flatMap((s, i) => [[`machine ${i}`, s], [`pad ${i}`, s.pad]] as [string, Rect][]);
  rects.push(['dock', DOCK]);

  it('all lie on the floor', () => {
    for (const [name, r] of rects) expect(inside(r), name).toBe(true);
  });

  it('never overlap one another', () => {
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i] as [string, Rect], b = rects[j] as [string, Rect];
        expect(overlaps(a[1], b[1]), `${a[0]} and ${b[0]}`).toBe(false);
      }
    }
  });

  it('give every Option A station the first place of its process', () => {
    const placed = assignSlots(optionA.stations);
    expect(placed.size).toBe(optionA.stations.length);
    for (const st of optionA.stations) expect(placed.get(st.id)?.primary, st.id).toBe(true);
  });

  it('find a place for a bought machine, and leave an outside process off the floor', () => {
    const stations = [...optionA.stations, station('bench-2', 'bench', 'bench'), station('printer-2', 'print'), station('bench-3', 'bench', 'bench'), station('plating', 'plating', 'outside'), station('laser', 'marking')];
    const placed = assignSlots(stations);
    for (const id of ['bench-2', 'printer-2', 'bench-3', 'laser']) {
      expect(placed.has(id), id).toBe(true);
      expect(placed.get(id)?.primary, id).toBe(false);
    }
    expect(placed.has('plating')).toBe(false);
    const used = [...placed.values()].map(p => p.slot);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe('legs of the route', () => {
  it('cover every step of every Option A family, from the door to the dock', () => {
    for (const f of optionA.families) {
      const seq = ['in'];
      for (const st of f.route) if (st.process !== seq[seq.length - 1]) seq.push(st.process);
      seq.push('dock');
      for (let i = 1; i < seq.length; i++) expect(leg(seq[i - 1] as string, seq[i] as string), `${f.id}: ${seq[i - 1]} to ${seq[i]}`).not.toBeNull();
    }
  });

  it('run square to the floor and stay on it', () => {
    for (const key of legKeys()) {
      const [from, to] = key.split('>') as [string, string];
      const l = leg(from, to) as Pt[];
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1] as Pt, b = l[i] as Pt;
        expect(a[0] === b[0] || a[1] === b[1], `${key} segment ${i}`).toBe(true);
        for (const p of [a, b]) expect(p[0] >= 0 && p[0] <= FLOOR.w && p[1] >= 0 && p[1] <= FLOOR.d, `${key} on the floor`).toBe(true);
      }
    }
  });

  it('never cross a machine, a pad or the dock', () => {
    const rects: Rect[] = [...allSlots().flatMap(s => [s as Rect, s.pad]), DOCK];
    for (const key of legKeys()) {
      const [from, to] = key.split('>') as [string, string];
      const l = leg(from, to) as Pt[];
      for (let i = 1; i < l.length; i++) {
        const a = l[i - 1] as Pt, b = l[i] as Pt;
        const seg: Rect = { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) };
        // A segment has no width, so it crosses a rectangle when it passes strictly inside it.
        for (const r of rects) {
          const through = seg.x0 < r.x1 && seg.x1 > r.x0 && seg.y0 < r.y1 && seg.y1 > r.y0;
          expect(through, `${key} segment ${i} through ${JSON.stringify(r)}`).toBe(false);
        }
      }
    }
  });

  it('never run along the back of a machine, where the machine would hide them', () => {
    // A box of height h hides about h / tan(pitch) of floor straight behind it. A leg may leave a
    // machine's back face through that strip, but must not travel along it.
    const reach = 1 / Math.tan((DIMETRIC.pitchDeg * Math.PI) / 180);
    for (const key of legKeys()) {
      const [from, to] = key.split('>') as [string, string];
      const l = leg(from, to) as Pt[];
      for (const s of allSlots()) {
        const hidden: Rect = { x0: s.x0, x1: s.x1, y0: s.y0 - s.h * reach, y1: s.y0 };
        for (let i = 1; i < l.length; i++) {
          const a = l[i - 1] as Pt, b = l[i] as Pt;
          if (a[1] !== b[1]) continue;
          const acrossBack = a[1] > hidden.y0 && a[1] < hidden.y1 && Math.min(a[0], b[0]) < hidden.x1 && Math.max(a[0], b[0]) > hidden.x0;
          expect(acrossBack, `${key} runs behind a machine at y ${a[1]}`).toBe(false);
        }
      }
    }
  });
});

describe('paths and plates', () => {
  it('a journey follows the painted leg when there is one and ends where it is told', () => {
    const p = travelPath('print', [2, 6.85], 'bench', [6.7, 7.2]);
    expect(p.slice(0, -1)).toEqual(leg('print', 'bench'));
    expect(p[p.length - 1]).toEqual([6.7, 7.2]);
  });

  it('a journey with no leg goes straight across, along x and then y', () => {
    expect(travelPath('', [1, 1], 'bench', [4, 3])).toEqual([[1, 1], [4, 1], [4, 3]]);
    expect(travelPath('print', [1, 1], 'inspection', [4, 3])).toEqual([[1, 1], [4, 1], [4, 3]]);
  });

  it('along() walks a path by share of its length', () => {
    const path: Pt[] = [[0, 0], [2, 0], [2, 2]];
    expect(along(path, 0)).toEqual([0, 0]);
    expect(along(path, 0.25)).toEqual([1, 0]);
    expect(along(path, 0.75)).toEqual([2, 1]);
    expect(along(path, 1)).toEqual([2, 2]);
  });

  it('offsetPath() keeps a line the same distance to one side, corners included', () => {
    const o = offsetPath([[0, 0], [2, 0], [2, 2]], 0.1);
    expect(o[0]?.[1]).toBeCloseTo(0.1, 6);
    expect(o[1]?.[0]).toBeCloseTo(1.9, 6);
    expect(o[1]?.[1]).toBeCloseTo(0.1, 6);
    expect(o[2]?.[0]).toBeCloseTo(1.9, 6);
  });

  it('plates sit in a row on a pad, then stack, and a full pad holds no more', () => {
    const pad: Rect = { x0: 0, y0: 0, x1: 3, y1: 0.8 };
    const three = plateSpots(pad, 3);
    expect(three).toHaveLength(3);
    expect(new Set(three.map(s => s[2])).size).toBe(1);
    const five = plateSpots(pad, 5);
    expect(five[3]?.[2]).toBeGreaterThan(0);
    expect(five[3]?.[0]).toBeCloseTo(five[0]?.[0] ?? -1, 6);
    expect(plateSpots(pad, 40).length).toBeLessThan(40);
    for (const s of five) expect(s[0] >= pad.x0 && s[0] + 0.66 <= pad.x1 && s[1] >= pad.y0 && s[1] + 0.66 <= pad.y1).toBe(true);
  });
});
