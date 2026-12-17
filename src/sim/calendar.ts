// The weekly calendar: how many hours of work a station can do in a given game hour. Owned by the Sim agent.
//
// Design 5.6, assumption 1: the printer runs unattended around the clock while every post-processing
// step runs on one day shift. This file is where that ratio becomes time.
import type { Station } from '../shared/game';
import { TICKS_PER_WEEK, type Tick } from './types';

/** Hour of day the shift starts (08:00). Calendar rule, not a tuning value. */
export const SHIFT_START_HOUR = 8;
/** Shift days per week, Monday to Friday. Tick 0 is Monday 00:00. */
export const SHIFT_DAYS = 5;

/**
 * True if the station runs around the clock: it needs no operator (an unattended printer or furnace),
 * or its weekly hours are a full week or more.
 */
export function runsAroundTheClock(station: Station): boolean {
  return !station.needsOperator || station.hoursPerTurn >= TICKS_PER_WEEK;
}

/**
 * Station hours available in the game hour that starts at `tick`, from 0 to 1.
 * - Around the clock: hoursPerTurn / 168 in every hour (140 h a week gives 0.83 h each hour).
 * - Day shift: hoursPerTurn / 5 hours each weekday, starting 08:00. A 40 h station works 08:00 to
 *   16:00 Monday to Friday; a 15 h station works 08:00 to 11:00. A fractional last hour is partial.
 * - Outside processes and stations with zero hours never work.
 */
export function hoursAvailable(station: Station, tick: Tick): number {
  if (station.kind === 'outside' || station.hoursPerTurn <= 0) return 0;
  if (runsAroundTheClock(station)) return Math.min(1, station.hoursPerTurn / TICKS_PER_WEEK);
  const hourOfWeek = ((tick % TICKS_PER_WEEK) + TICKS_PER_WEEK) % TICKS_PER_WEEK;
  const day = Math.floor(hourOfWeek / 24);
  if (day >= SHIFT_DAYS) return 0;
  const hourOfDay = hourOfWeek % 24;
  const daily = Math.min(24 - SHIFT_START_HOUR, station.hoursPerTurn / SHIFT_DAYS);
  const into = hourOfDay - SHIFT_START_HOUR;
  if (into < 0) return 0;
  return Math.max(0, Math.min(1, daily - into));
}
