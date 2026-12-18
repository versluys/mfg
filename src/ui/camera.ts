// The floor camera (issue #47). A fixed camera is a projection, which is arithmetic, so the shop is
// drawn in plain SVG with no 3D library. Floor units go in, screen pixels come out. No game rules.
//
// The view is dimetric with perspective (Eric, Dec 18). Dimetric means two of the three axes are
// foreshortened by the same amount: at a yaw of 20.7 degrees and a pitch of 43.1 degrees those are the
// vertical axis and the depth axis, and the long axis of the shop runs nearly across the screen.
// Perspective makes near things larger than far ones.

/** Where the camera looks from. Angles in degrees; dist in floor units from the center of the floor. */
export interface ViewAngles { yawDeg: number; pitchDeg: number; dist: number }

/** Eric's pick on Dec 18. Yaw turns the floor about the vertical axis; pitch is how far the camera looks down. */
export const DIMETRIC: ViewAngles = { yawDeg: 20.7, pitchDeg: 43.1, dist: 34 };

export interface Camera extends ViewAngles {
  /** The floor point the camera looks at. */
  cx: number; cy: number;
  /** Pixels per floor unit at that point. */
  scale: number;
  /** Screen position of that point. */
  ox: number; oy: number;
  sinYaw: number; cosYaw: number; sinPitch: number; cosPitch: number;
}

export interface ScreenPoint {
  x: number; y: number;
  /** Perspective factor: 1 at the center of the floor, above 1 nearer the camera, below 1 farther away. */
  k: number;
  /** Larger is nearer the camera. Things are drawn far to near. */
  depth: number;
}

export function makeCamera(a: ViewAngles, cx: number, cy: number, scale = 1, ox = 0, oy = 0): Camera {
  const yaw = (a.yawDeg * Math.PI) / 180, pitch = (a.pitchDeg * Math.PI) / 180;
  return { ...a, cx, cy, scale, ox, oy, sinYaw: Math.sin(yaw), cosYaw: Math.cos(yaw), sinPitch: Math.sin(pitch), cosPitch: Math.cos(pitch) };
}

/** A floor point (x to the right, y toward the viewer, z up) on the screen. */
export function project(c: Camera, x: number, y: number, z = 0): ScreenPoint {
  const dx = x - c.cx, dy = y - c.cy;
  const right = dx * c.cosYaw - dy * c.sinYaw;
  const toward = dx * c.sinYaw + dy * c.cosYaw;
  const depth = toward * c.cosPitch + z * c.sinPitch;
  const k = c.dist / (c.dist - depth);
  return { x: c.ox + c.scale * right * k, y: c.oy + c.scale * (toward * c.sinPitch - z * c.cosPitch) * k, k, depth };
}

export interface FloorBox { w: number; d: number; wallH: number }

export interface Fit { cam: Camera; width: number; height: number }

/**
 * The largest camera scale that keeps the whole floor, with its two far walls, inside a box of
 * maxW by maxH pixels. Returns the camera and the size the drawing takes at that scale.
 */
export function fitCamera(a: ViewAngles, floor: FloorBox, maxW: number, maxH: number, pad = 6): Fit {
  const unit = makeCamera(a, floor.w / 2, floor.d / 2);
  const pts = [
    project(unit, 0, 0), project(unit, floor.w, 0), project(unit, floor.w, floor.d), project(unit, 0, floor.d),
    project(unit, 0, 0, floor.wallH), project(unit, floor.w, 0, floor.wallH), project(unit, 0, floor.d, floor.wallH),
  ];
  const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
  const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
  const scale = Math.max(1, Math.min((maxW - 2 * pad) / (maxX - minX), (maxH - 2 * pad) / (maxY - minY)));
  const width = Math.min(Math.floor(maxW), Math.ceil((maxX - minX) * scale + 2 * pad)), height = Math.min(Math.floor(maxH), Math.ceil((maxY - minY) * scale + 2 * pad));
  return { cam: makeCamera(a, floor.w / 2, floor.d / 2, scale, pad - minX * scale, pad - minY * scale), width, height };
}
