// The floor camera's arithmetic. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { DIMETRIC, fitCamera, makeCamera, project } from './camera';

const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('the dimetric camera', () => {
  it('foreshortens the vertical axis and the depth axis by the same amount', () => {
    // From very far away perspective vanishes and only the angles are left.
    const c = makeCamera({ ...DIMETRIC, dist: 1e7 }, 0, 0, 100);
    const o = project(c, 0, 0, 0);
    const up = far(project(c, 0, 0, 1), o), depth = far(project(c, 0, 1, 0), o), across = far(project(c, 1, 0, 0), o);
    expect(Math.abs(up - depth) / up).toBeLessThan(0.01);
    // The third axis is foreshortened less: the long side of the shop runs nearly across the screen.
    expect(across).toBeGreaterThan(up * 1.2);
  });

  it('draws the same length larger when it is nearer the viewer', () => {
    const c = makeCamera(DIMETRIC, 7, 5.25, 40);
    const near = far(project(c, 6, 9), project(c, 8, 9)), back = far(project(c, 6, 1), project(c, 8, 1));
    expect(near).toBeGreaterThan(back * 1.1);
    expect(project(c, 7, 9).k).toBeGreaterThan(1);
    expect(project(c, 7, 1).k).toBeLessThan(1);
    expect(project(c, 7, 5.25).k).toBeCloseTo(1, 6);
  });

  it('orders things far to near: toward the viewer and upward are both nearer the camera', () => {
    const c = makeCamera(DIMETRIC, 7, 5.25, 40);
    expect(project(c, 7, 8).depth).toBeGreaterThan(project(c, 7, 2).depth);
    expect(project(c, 7, 5, 1).depth).toBeGreaterThan(project(c, 7, 5, 0).depth);
    // A higher point is drawn higher on the screen.
    expect(project(c, 7, 5, 1).y).toBeLessThan(project(c, 7, 5, 0).y);
  });
});

describe('fitCamera', () => {
  const floor = { w: 14, d: 10.5, wallH: 1.6 };
  for (const [maxW, maxH] of [[980, 490], [366, 270], [700, 270], [300, 600]] as const) {
    it(`keeps the floor and its walls inside ${maxW} x ${maxH} and fills one side`, () => {
      const f = fitCamera(DIMETRIC, floor, maxW, maxH);
      expect(f.width).toBeLessThanOrEqual(maxW);
      expect(f.height).toBeLessThanOrEqual(maxH);
      const pts = [[0, 0, 0], [14, 0, 0], [14, 10.5, 0], [0, 10.5, 0], [0, 0, 1.6], [14, 0, 1.6], [0, 10.5, 1.6]].map(p => project(f.cam, p[0] as number, p[1] as number, p[2] as number));
      for (const p of pts) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(f.width);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(f.height);
      }
      expect(Math.min(maxW - f.width, maxH - f.height)).toBeLessThan(2);
    });
  }
});
