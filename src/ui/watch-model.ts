// What the watch bar shows (Eric, Dec 18: "I can't see it"; issue #80 section 5; issue #97): the
// shop's record as its last ten deliveries, the jobs projected past their promise, the bottleneck's
// backlog, and where the owner's hours go. Plain data read from the view and the sim's projection.
// No game rules here and no advice: every line is a fact or the sim's own projection.
import type { DeliveryFault, DeliveryMark, JobProjection, ShopView } from '../shared/game';
import { laneModel, stationLabel, weeksText } from './load';

/** How many deliveries the record counts. The sim keeps this many marks. */
export const RECORD_SLOTS = 10;

const stationName = (view: ShopView, id: string | undefined): string => {
  const st = view.stations.find(x => x.id === id);
  return st ? stationLabel(st, true) : id ?? '';
};
/** Clock hours as days, one decimal: 113 h reads "4.7 d". */
export const daysText = (hours: number): string => `${(hours / 24).toFixed(1)} d`;

const FAULT_TEXT: Record<DeliveryFault, (m: DeliveryMark) => string> = {
  late: m => `${m.daysLate} d late`,
  short: () => 'short',
  escape: () => 'defect reported',
};

/** Why a delivery counts against the record: "3 d late, short". Empty for a good one. */
export function faultText(m: DeliveryMark): string {
  return m.faults.map(f => FAULT_TEXT[f](m)).join(', ');
}

export interface RecordSlot {
  state: 'good' | 'bad' | 'none';
  mark?: DeliveryMark;
  /** What the slot says in words, for a screen reader and for the tap explanation. */
  text: string;
}

/** Ten slots, oldest first, newest last. Slots with no delivery yet come first and are empty. */
export function recordSlots(view: ShopView): RecordSlot[] {
  const marks = (view.deliveries ?? []).slice(-RECORD_SLOTS);
  const empty: RecordSlot[] = Array.from({ length: RECORD_SLOTS - marks.length }, () => ({ state: 'none', text: 'No delivery yet' }));
  return [...empty, ...marks.map((mark): RecordSlot => ({ state: mark.good ? 'good' : 'bad', mark, text: markText(view, mark) }))];
}

/** One delivery in a line: "ob-1, day 28: 3 d late, short. Waited longest at Bench, 4.7 d." */
export function markText(view: ShopView, m: DeliveryMark): string {
  const waited = m.waitedAt !== undefined && m.waitedHours !== undefined ? ` Waited longest at ${stationName(view, m.waitedAt)}, ${daysText(m.waitedHours)}.` : '';
  return `${m.job}, day ${m.day}: ${m.good ? 'on time, in full' : faultText(m)}.${m.good ? '' : waited}`;
}

/** The record as the share the marks show, counting the empty slots at the shop's starting record. */
export function recordShare(view: ShopView): { good: number; bad: number; counted: number } {
  const marks = (view.deliveries ?? []).slice(-RECORD_SLOTS);
  return { good: marks.filter(m => m.good).length, bad: marks.filter(m => !m.good).length, counted: marks.length };
}

export interface JobOutlook {
  job: string;
  promiseDay: number;
  /** The projected ship day, or null when the job does not ship inside the projection. */
  shipDay: number | null;
  daysLate: number;
  /** Days ahead of the promise when on time. */
  daysEarly: number;
  /** The station the job is projected to wait longest at from now, by its short name. Empty if it waits nowhere. */
  waitsAt: string;
  waitsHours: number;
  /** True for a job that is short and waiting at the dock for the player to ship it or remake the parts. */
  atDock?: boolean;
  /** "day 42, 4 d late", "day 30, 5 d early", "not in 12 weeks", or "at the dock, short, 3 d past". */
  text: string;
}

/** Every open job against its promise, the latest first: released jobs as the sim projects them, and short jobs waiting at the dock. */
export function outlooks(view: ShopView, projections: JobProjection[]): JobOutlook[] {
  const rows: JobOutlook[] = [];
  for (const p of projections) {
    const job = view.jobs.find(j => j.id === p.job);
    if (!job || job.status !== 'released') continue;
    const daysEarly = p.shipDay !== null ? Math.max(0, job.promiseDay - p.shipDay) : 0;
    const when = p.shipDay === null ? 'not in 12 weeks' : `day ${p.shipDay}`;
    const against = p.daysLate > 0 ? `${p.daysLate} d late` : daysEarly > 0 ? `${daysEarly} d early` : 'on the day';
    rows.push({ job: p.job, promiseDay: job.promiseDay, shipDay: p.shipDay, daysLate: p.daysLate, daysEarly, waitsAt: p.waitsAt !== undefined ? stationName(view, p.waitsAt) : '', waitsHours: p.waitsHours ?? 0, text: `${when}, ${against}` });
  }
  // A job scrap has left short waits at the dock for the player. It is open, and late once its promise has passed.
  for (const job of view.jobs) {
    if (job.status !== 'short') continue;
    const daysLate = Math.max(0, view.day - job.promiseDay);
    rows.push({ job: job.id, promiseDay: job.promiseDay, shipDay: null, daysLate, daysEarly: 0, waitsAt: '', waitsHours: 0, atDock: true, text: `at the dock, short${daysLate > 0 ? `, ${daysLate} d past` : ''}` });
  }
  return rows.sort((a, b) => b.daysLate - a.daysLate || a.daysEarly - b.daysEarly || a.promiseDay - b.promiseDay);
}

/** The outlook of one job, for its row in the jobs list. */
export function outlookOf(view: ShopView, projections: JobProjection[], jobId: string): JobOutlook | undefined {
  return outlooks(view, projections).find(o => o.job === jobId);
}

export interface LateCount {
  late: number;
  open: number;
  /** The most days any job is projected late. */
  worst: number;
}

export function lateCount(view: ShopView, projections: JobProjection[]): LateCount {
  const rows = outlooks(view, projections);
  return { late: rows.filter(r => r.daysLate > 0).length, open: rows.length, worst: rows.reduce((m, r) => Math.max(m, r.daysLate), 0) };
}

export interface BottleneckFact {
  station: string;
  name: string;
  /** Weeks of work waiting and coming back, against the hours the station has. Null when it has work and no hours. */
  weeks: number | null;
  text: string;
}

export function bottleneckFact(view: ShopView): BottleneckFact | null {
  const st = view.stations.find(x => x.id === view.bottleneck);
  if (!st) return null;
  const weeks = laneModel(view, st).weeks;
  return { station: st.id, name: stationLabel(st, true), weeks, text: weeksText(weeks) };
}

export interface OwnerWeek {
  /** The station the owner works, by id and short name. Empty while a hired person runs it. */
  station: string;
  name: string;
  atStation: number;
  selling: number;
  /** Hours neither at a station nor selling: the owner off the station with hours not sold. */
  free: number;
  /** "10 h Inspection, 5 h selling" or, off the station, "5 h selling of 15". */
  text: string;
}

/** Where the owner's hours go in a week. Null in a shop with no board or no owner. */
export function ownerWeek(view: ShopView): OwnerWeek | null {
  const sell = view.selling;
  if (!sell || sell.maxHours <= 0) return null;
  const st = view.stations.find(x => x.id === sell.station);
  const rest = Math.max(0, sell.maxHours - sell.hoursPerWeek);
  if (!st) return { station: '', name: '', atStation: 0, selling: sell.hoursPerWeek, free: rest, text: `${sell.hoursPerWeek} h selling of ${sell.maxHours}` };
  const name = stationLabel(st, true);
  return { station: st.id, name, atStation: rest, selling: sell.hoursPerWeek, free: 0, text: `${rest} h ${name}, ${sell.hoursPerWeek} h selling` };
}
