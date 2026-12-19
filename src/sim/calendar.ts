// The weekly calendar: how many hours of work a station can do in a given game hour. Owned by the Sim agent.
//
// Design 5.6, assumption 1: the printer runs unattended around the clock while every post-processing
// step runs on one day shift. This file is where that ratio becomes time.
import { TICKS_PER_WEEK, type OvertimeDays, type ShopView, type Station, type StationId, type Tick } from '../shared/game';

/** Hour of day the shift starts (08:00). Calendar rule, not a tuning value. */
export const SHIFT_START_HOUR = 8;
/** Shift days per week, Monday to Friday. Tick 0 is Monday 00:00. */
export const SHIFT_DAYS = 5;
/** Length of the day shift in hours (08:00 to 16:00). Calendar rule, not a tuning value. */
export const SHIFT_HOURS = 8;
/** Hour of day the second shift starts (16:00), straight after the day shift (design 4, issue #54). */
export const SECOND_SHIFT_START_HOUR = SHIFT_START_HOUR + SHIFT_HOURS;
/** A station runs two shifts at most (design 4: a third would need a premium nobody has set). */
export const MAX_SHIFTS = 2;

/**
 * True if the hour starting at `tick` is inside the day shift (weekdays 08:00 to 16:00). A batch
 * station (a furnace) can only start a load in this window, because a person loads it (issue #25).
 */
export function inLoadWindow(tick: Tick): boolean {
  const hourOfWeek = ((tick % TICKS_PER_WEEK) + TICKS_PER_WEEK) % TICKS_PER_WEEK;
  if (Math.floor(hourOfWeek / 24) >= SHIFT_DAYS) return false;
  const hourOfDay = hourOfWeek % 24;
  return hourOfDay >= SHIFT_START_HOUR && hourOfDay < SHIFT_START_HOUR + SHIFT_HOURS;
}

/**
 * True if the station runs around the clock: it is a batch station (a furnace runs its cycle in clock
 * time once loaded), it needs no operator (an unattended printer), or its weekly hours are a full week or more.
 */
export function runsAroundTheClock(station: Station): boolean {
  return station.cycleHours !== undefined || !station.needsOperator || station.hoursPerTurn >= TICKS_PER_WEEK;
}

/**
 * Station hours available in the game hour that starts at `tick`, from 0 to 1.
 * - Batch stations (cycleHours set): 1 in every hour. A started cycle runs in clock time, nights and
 *   weekends included; when a load may start is decided by inLoadWindow, not here (issue #25).
 * - Around the clock: hoursPerTurn / 168 in every hour (140 h a week gives 0.83 h each hour).
 * - Day shift: hoursPerTurn / 5 hours each weekday, starting 08:00. A 40 h station works 08:00 to
 *   16:00 Monday to Friday; a 15 h station works 08:00 to 11:00. A fractional last hour is partial.
 * - Outside processes and stations with zero hours never work.
 */
export function hoursAvailable(station: Station, tick: Tick): number {
  if (station.kind === 'outside' || station.hoursPerTurn <= 0) return 0;
  if (station.cycleHours !== undefined) return 1;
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

// ---------- Shifts and overtime (Eric, Dec 18; design 4; issue #54) ----------

/** True for a station whose hours come from the people at it: it needs an operator and is not a batch or outside station. */
export function isCrewed(station: Station): boolean {
  return station.needsOperator && station.cycleHours === undefined && station.kind !== 'outside';
}

/**
 * How a station's people split into shifts. The day shift fills first, up to the station's
 * peoplePerShift; the rest work the second shift, up to the same number. Anyone beyond two full
 * shifts has no place to work. A station with no peoplePerShift keeps everyone on the day shift,
 * as before the rule existed.
 */
export function shiftCrew(station: Station, crew: number): { day: number; second: number } {
  const people = Math.max(0, Math.floor(crew));
  const room = station.peoplePerShift;
  if (room === undefined) return { day: people, second: 0 };
  const day = Math.min(people, room);
  return { day, second: Math.min(people - day, room) };
}

/** The most people a station can employ: two full shifts, or no limit without a peoplePerShift. */
export function maxCrew(station: Station): number {
  return station.peoplePerShift === undefined ? Infinity : station.peoplePerShift * MAX_SHIFTS;
}

/**
 * Hours one person on each shift works in the game hour that starts at `tick`, from 0 to 1 each.
 * A person works the station's daily hours (hoursPerTurn / 5): the day shift from 08:00, the second
 * shift from 16:00 and never past midnight. Weekdays always; Saturday with one day of overtime, and
 * Sunday too with two. Overtime is the weekday crew on their own shift hours.
 */
export function personHours(station: Station, overtime: OvertimeDays, tick: Tick): { day: number; second: number } {
  if (!isCrewed(station) || station.hoursPerTurn <= 0) return { day: 0, second: 0 };
  const hourOfWeek = ((tick % TICKS_PER_WEEK) + TICKS_PER_WEEK) % TICKS_PER_WEEK;
  const dow = Math.floor(hourOfWeek / 24);
  if (dow >= SHIFT_DAYS + overtime) return { day: 0, second: 0 };
  const hourOfDay = hourOfWeek % 24;
  const daily = Math.min(24 - SHIFT_START_HOUR, station.hoursPerTurn / SHIFT_DAYS);
  const late = Math.min(24 - SECOND_SHIFT_START_HOUR, daily);
  const slice = (start: number, length: number): number => (hourOfDay < start ? 0 : Math.max(0, Math.min(1, length - (hourOfDay - start))));
  return { day: slice(SHIFT_START_HOUR, daily), second: slice(SECOND_SHIFT_START_HOUR, late) };
}

/**
 * Hours of work a crewed station can do in the game hour that starts at `tick`, with its crew and its
 * overtime. One machine does one job at a time: with a peoplePerShift the station never does more
 * than that many hours of work in one clock hour, however many people are on its payroll.
 */
export function crewHoursAt(station: Station, crew: number, overtime: OvertimeDays, tick: Tick): number {
  if (!isCrewed(station)) return 0;
  if (runsAroundTheClock(station)) return Math.max(0, crew) * hoursAvailable(station, tick);
  const split = shiftCrew(station, crew);
  const each = personHours(station, overtime, tick);
  const hours = split.day * each.day + split.second * each.second;
  return station.peoplePerShift === undefined ? hours : Math.min(station.peoplePerShift, hours);
}

/** The parts of a view the calendar reads. A sim state fits it too. */
export type Roster = Pick<ShopView, 'stations' | 'crew'> & { overtime?: Record<StationId, OvertimeDays>; selling?: { hoursPerWeek: number; station: StationId | null } };

/**
 * Hours the owner is away selling in the game hour that starts at `tick` (design 5.7, "sold"). The
 * owner works the day shift of their station and leaves it early: with 5 of 15 h a week sold, the
 * owner inspects two hours a day in place of three. Zero for any other station.
 */
export function sellingCut(station: Station, sellingHours: number, overtime: OvertimeDays, tick: Tick): number {
  if (sellingHours <= 0 || !isCrewed(station)) return 0;
  const left = Math.max(0, station.hoursPerTurn - sellingHours);
  return Math.max(0, personHours(station, overtime, tick).day - personHours({ ...station, hoursPerTurn: left }, overtime, tick).day);
}

/** Hours of work a station can do in the hour starting at `tick`, for the screens: crewed stations from their roster, others from the plain calendar. */
export function stationHoursFor(roster: Roster, station: Station, tick: Tick): number {
  if (!isCrewed(station)) return hoursAvailable(station, tick);
  if (roster.selling && roster.selling.station === station.id && roster.selling.hoursPerWeek > 0) {
    // The owner's station, with the owner away selling for part of the day.
    const overtime = roster.overtime?.[station.id] ?? 0;
    return Math.max(0, crewHoursAt(station, roster.crew[station.id] ?? 0, overtime, tick) - sellingCut(station, roster.selling.hoursPerWeek, overtime, tick));
  }
  if (station.crewFrom !== undefined) {
    // Worked by another station's people (issue #77): the hours it could work if they came to it.
    const host = roster.stations.find(x => x.id === station.crewFrom);
    if (!host) return 0;
    const hours = crewHoursAt(host, roster.crew[host.id] ?? 0, roster.overtime?.[host.id] ?? 0, tick);
    return Math.min(station.peoplePerShift ?? Infinity, hours);
  }
  return crewHoursAt(station, roster.crew[station.id] ?? 0, roster.overtime?.[station.id] ?? 0, tick);
}

/** True if at least one person is working somewhere in the shop in the hour starting at `tick`. */
export function staffedAt(roster: Roster, tick: Tick): boolean {
  return roster.stations.some(st => isCrewed(st) && crewHoursAt(st, roster.crew[st.id] ?? 0, roster.overtime?.[st.id] ?? 0, tick) > 0);
}

/**
 * True if a furnace load may start in the hour starting at `tick`: during the day shift, as before
 * (issue #25), or in any other hour when someone is working in the building (a second shift or
 * weekend overtime; Eric, Dec 18: the second shift can load the furnace).
 */
export function canLoadAt(roster: Roster, tick: Tick): boolean {
  return inLoadWindow(tick) || staffedAt(roster, tick);
}
