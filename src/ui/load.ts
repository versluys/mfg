// Display arithmetic for the floor, the load board and the station panel (issue #47): how much work
// is in front of a station and how it splits between the lots there, what a station is doing this
// hour, and short names. Everything is read from the ShopView or asked of the sim's own calendar.
// No game rules here, and nothing the view does not already show.
import type { Lot, ShopView, Station } from '../shared/game';
import { canLoadAt, hoursAvailable, inLoadWindow, personHours, staffedAt, stationHoursFor } from '../sim';
import { shortName } from './palette';
import { weeklyHours } from './quote-math';

export interface LaneBlock { lot: string; job: string; hours: number; inWork: boolean }

export interface LaneModel {
  /** Hours the station can work in a week. Zero for an operator station with no crew. */
  cap: number;
  /** Hours waiting now (StationLoad.queueHours). */
  queue: number;
  /** Hours that released lots will bring back later (forwardHours less queueHours). Zero when the sim does not report it. */
  back: number;
  /** Work ahead in weeks of the station's own hours, the number the sim ranks the bottleneck on. Null when there is work and no crew. */
  weeks: number | null;
  /** The waiting-now hours split by lot, lots in work first, then queue order. The hours add up to `queue`. */
  blocks: LaneBlock[];
}

/** Station hours a lot needs at its current step, without setup: parts times hours per part, or one cycle at a batch station. */
export function lotHours(view: ShopView, st: Station, lot: Lot): number {
  if (st.cycleHours !== undefined) return st.cycleHours;
  const job = view.jobs.find(j => j.id === lot.job);
  const step = view.families.find(f => f.id === job?.family)?.route[lot.step];
  return step ? lot.quantity * step.hoursPerPart : 0;
}

export function laneModel(view: ShopView, st: Station): LaneModel {
  const load = view.loads.find(l => l.station === st.id);
  const queue = Math.max(0, load?.queueHours ?? 0);
  const back = load?.forwardHours !== undefined ? Math.max(0, load.forwardHours - queue) : 0;
  const cap = weeklyHours(view, st);
  const weeks = cap > 0 ? (queue + back) / cap : queue + back > 0 ? null : 0;

  const here = view.lots.filter(l => l.station === st.id);
  const lots = [...here.filter(l => l.inWork), ...here.filter(l => !l.inWork)];
  // The view gives hours waiting for the station, not per lot. Waiting lots are sized from the route;
  // lots in work share what is left, since the view does not say how far along they are. Then all are
  // scaled so they add up to the sim's own figure.
  const waiting = lots.map(l => (l.inWork ? 0 : lotHours(view, st, l)));
  const waitingSum = waiting.reduce((a, b) => a + b, 0);
  const working = lots.filter(l => l.inWork).length;
  const rest = Math.max(0, queue - waitingSum);
  const raw = lots.map((l, i) => (l.inWork ? (rest > 0 ? rest / working : queue * 0.05) : (waiting[i] ?? 0)));
  const rawSum = raw.reduce((a, b) => a + b, 0);
  const k = rawSum > 0 ? queue / rawSum : 0;
  const blocks = lots.map((l, i) => ({ lot: l.id, job: l.job, hours: (raw[i] ?? 0) * k, inWork: l.inWork === true }));
  return { cap, queue, back, weeks, blocks };
}

export interface StationState {
  /** What the station is doing this hour, in a few words. */
  text: string;
  /** True when it has a lot in hand and hours to work it in this hour. */
  working: boolean;
  /** True when its people are in this hour, working or not. Absent for stations that need nobody. */
  staffed?: boolean;
  /** True in an hour the owner would be at this station and is out selling. */
  away?: boolean;
}

/** What a station is doing in the hour that starts at view.tick, asked of the sim's calendar. */
export function stationState(view: ShopView, st: Station): StationState {
  if (st.kind === 'outside') return { text: 'outside the shop', working: false };
  const inWork = view.lots.some(l => l.station === st.id && l.inWork);
  if (st.cycleHours !== undefined) {
    return { text: inWork ? 'cycle running' : canLoadAt(view, view.tick) ? 'empty' : 'empty, loads when someone is in', working: inWork };
  }
  if (!st.needsOperator) return { text: inWork ? 'running unattended' : 'idle, unattended', working: inWork && hoursAvailable(st, view.tick) > 0 };
  // A station with no people of its own (the bandsaw) has a crew when the station it borrows from has one.
  const crewAt = st.crewFrom ?? st.id;
  if ((view.crew[crewAt] ?? 0) === 0) return { text: 'no crew', working: false };
  const shift = shiftNow(view, st);
  if (shift === null) {
    // The owner's station in an hour the owner would be here but is out selling (issue #97).
    const sell = view.selling;
    if (sell && sell.station === st.id && sell.hoursPerWeek > 0 && stationHoursFor({ ...view, selling: { ...sell, hoursPerWeek: 0 } }, st, view.tick) > 0) return { text: 'owner out selling', working: false, staffed: false, away: true };
    return { text: 'off shift', working: false, staffed: false };
  }
  const name = shift === 'day' ? 'on shift' : shift === 'second' ? 'second shift' : 'overtime';
  return { text: inWork ? `working, ${name}` : `${name}, idle`, working: inWork, staffed: true };
}

/**
 * Which of a station's people are in for the hour that starts at view.tick: the day shift, the second
 * shift, weekend overtime, or nobody. Asked of the sim's calendar (issue #59).
 */
export function shiftNow(view: ShopView, st: Station): 'day' | 'second' | 'overtime' | null {
  if (stationHoursFor(view, st, view.tick) <= 0) return null;
  const hourOfWeek = ((view.tick % 168) + 168) % 168;
  if (hourOfWeek >= 5 * 24) return 'overtime';
  return personHours(st, 0, view.tick).day > 0 ? 'day' : 'second';
}

/** How the floor is lit: day on the day shift, dim when someone is in outside it, dark when nobody is. */
export type FloorLight = 'day' | 'dim' | 'dark';

/** The floor's light for a game hour (Eric, Dec 18: with an operator in, the shop is not completely dark). */
export function floorLight(view: ShopView, tick: number = view.tick): FloorLight {
  if (inLoadWindow(tick)) return 'day';
  return staffedAt(view, tick) ? 'dim' : 'dark';
}

/** A station's name for a tag. Compact gives one word ("Bench"). A bought machine keeps its number. */
export function stationLabel(st: Station, compact = false): string {
  const base = shortName(st.name);
  const n = /-(\d+)$/.exec(st.id)?.[1];
  let word = base;
  if (compact) {
    const last = base.trim().split(/\s+/).pop() ?? base;
    word = last.charAt(0).toUpperCase() + last.slice(1);
  }
  return n ? `${word} ${n}` : word;
}

function luminance(hex: string): number {
  const v = hex.replace('#', '');
  const ch = [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const INK = '#15293d';

/** Ink or white, whichever reads better on a fill. Family colors run from deep blue to amber, so one text color will not do. */
export function textOn(fill: string): string {
  return contrast(fill, INK) >= contrast(fill, '#ffffff') ? INK : '#ffffff';
}

/** Weeks of work as text: "2.1 wk", "0 wk", or "no crew" when there is work and nobody to do it. */
export function weeksText(weeks: number | null): string {
  if (weeks === null) return 'no crew';
  return weeks < 0.05 ? '0 wk' : `${weeks.toFixed(1)} wk`;
}

/** A station's people in words, by shift: "1 on days, 1 on the second shift". From the view's labor. */
export function crewText(view: ShopView, st: Station): string {
  if (!st.needsOperator) return 'runs unattended';
  if (st.crewFrom !== undefined) {
    // No people of its own: say whose people run it.
    const host = view.stations.find(x => x.id === st.crewFrom);
    return `run by the ${host ? shortName(host.name).toLowerCase() : st.crewFrom}'s people, one at a time`.replace('one at a time', (st.peoplePerShift ?? 1) === 1 ? 'one at a time' : `${st.peoplePerShift} at a time`);
  }
  const lab = view.labor?.find(l => l.station === st.id);
  const crew = view.crew[st.id] ?? 0;
  if (!lab) return `${crew} ${crew === 1 ? 'person' : 'people'}`;
  if (lab.dayShift + lab.secondShift === 0) return 'no crew';
  return lab.secondShift > 0 ? `${lab.dayShift} on days, ${lab.secondShift} on the second shift` : `${lab.dayShift} ${lab.dayShift === 1 ? 'person' : 'people'} on days`;
}
