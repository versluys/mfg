// How fast the clock runs in real time (issue #51; Eric, Dec 18). Owned by the UI agent.
//
// Pacing only: it decides when the sim's hours happen, never which hours happen or what they do. The
// day shift, when people are working and the floor is busy, runs slower than the hours outside it,
// when only an unattended printer or a loaded furnace is running. Which hours are on shift is the
// sim's calendar (inLoadWindow); nothing about the shift is written down here. An hour when someone
// is in on a second shift or weekend overtime runs at the day-shift pace too (Eric, Dec 18; issue
// #59): the caller says which hours those are, from the sim's staffedAt.
import { inLoadWindow } from '../sim/index';

/** Real seconds one weekday takes at 1x. */
export const SECONDS_PER_WEEKDAY = 45;
/** A weekday's off-shift hours together take this share of the real time its day-shift hours take. */
export const OFF_SHIFT_SHARE = 0.75;

// A weekday's hours on and off shift, counted from the sim's calendar. Tick 0 is Monday 00:00.
const ON_HOURS = Array.from({ length: 24 }, (_, hour) => inLoadWindow(hour)).filter(Boolean).length;
const OFF_HOURS = 24 - ON_HOURS;
const SPLIT = ON_HOURS > 0 && OFF_HOURS > 0;
const SHIFT_SECONDS = SECONDS_PER_WEEKDAY / (1 + OFF_SHIFT_SHARE);

/** Real seconds one day-shift game hour takes at 1x: 3.21 with the numbers above. */
export const ON_SHIFT_SECONDS_PER_HOUR = SPLIT ? SHIFT_SECONDS / ON_HOURS : SECONDS_PER_WEEKDAY / 24;
/** Real seconds one off-shift game hour takes at 1x: 1.21. Weekends are off shift all day. */
export const OFF_SHIFT_SECONDS_PER_HOUR = SPLIT ? (SHIFT_SECONDS * OFF_SHIFT_SHARE) / OFF_HOURS : SECONDS_PER_WEEKDAY / 24;

/** Says whether people are working in the game hour that starts at a tick. */
export type Working = (tick: number) => boolean;

/**
 * Real seconds at 1x that the game hour starting at `tick` takes: the day-shift pace on the day shift
 * and in any other hour `working` says someone is in, the off-shift pace otherwise.
 */
export function secondsForHour(tick: number, working?: Working): number {
  const slow = inLoadWindow(tick) || (working?.(tick) ?? false);
  // Never zero, so a tuning value of 0 cannot stall the frame loop.
  return Math.max(0.001, slow ? ON_SHIFT_SECONDS_PER_HOUR : OFF_SHIFT_SECONDS_PER_HOUR);
}

/**
 * Spend one frame of real time on the clock. `carried` is real time already put toward the hour that
 * starts at `tick`, in seconds at 1x; `dt` is the frame's real seconds and `speed` the multiplier (0
 * is paused). Returns how many whole game hours are now due and what is carried into the next frame.
 * Each hour is charged at its own rate, so a frame that crosses 08:00 or 16:00 is split exactly.
 * Carrying the time at 1x means a change of speed never makes the clock jump. `working` marks the
 * hours outside the day shift when someone is in.
 */
export function advance(carried: number, tick: number, dt: number, speed: number, working?: Working): { hours: number; carried: number } {
  let left = carried + Math.max(0, dt) * Math.max(0, speed);
  let hours = 0;
  for (let cost = secondsForHour(tick, working); left >= cost; cost = secondsForHour(tick + hours, working)) {
    left -= cost;
    hours += 1;
  }
  return { hours, carried: left };
}
