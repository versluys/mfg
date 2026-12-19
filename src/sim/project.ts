// Where each released job stands against its promise (Eric, Dec 18: "I can't see it"; issue #80
// section 5, issue #96). The projection is the shop's own schedule, not a look at the future: it runs
// a copy of the shop forward as it is set up now and knows nothing the player could not know.
import { TICKS_PER_WEEK, type JobProjection, type StationId } from '../shared/game';
import { applyMove, tickInPlace } from './engine';
import type { SimState } from './types';

/** How far ahead the projection runs. A job that has not shipped by then has no projected day. */
export const PROJECTION_WEEKS = 12;

/**
 * A projection for each released job, in the order the jobs are listed.
 *
 * The copy keeps the crew, shifts, overtime, selling hours and every lot where it is. From here on
 * nothing in it is scrapped or sent back: every step's defect rate is zero, so no draw is made, and
 * the defects nobody has found are left out, so the projection cannot give them away. Nothing new is
 * released. The state passed in is not changed and none of the game's random streams move, so a game
 * replays the same whether or not this is ever called.
 *
 * A job whose scrap has already left it short reaches the dock and waits there for the player; its
 * projected day is the day it gets there.
 */
export function projectJobs(state: SimState, weeks: number = PROJECTION_WEEKS): JobProjection[] {
  const open = state.jobs.filter(j => j.status === 'released').map(j => j.id);
  if (open.length === 0) return [];
  let s = structuredClone(state);
  s.hiddenDefects = {};
  s.flow.hidden = {};
  for (const fam of s.families) for (const st of fam.route) st.baseDefectRate = 0;
  s.flow.waited = {};
  s.flow.waitFrom = s.tick;

  const endTick = state.tick + Math.max(0, Math.floor(weeks)) * TICKS_PER_WEEK;
  const atDock: Record<string, number> = {};
  const note = (): void => {
    for (const id of open) {
      if (atDock[id] !== undefined) continue;
      const job = s.jobs.find(j => j.id === id);
      if (job && job.status !== 'released') atDock[id] = job.shippedDay ?? s.day;
    }
  };
  while (s.tick < endTick && open.some(id => atDock[id] === undefined)) {
    if (s.phase === 'running') tickInPlace(s);
    else s = applyMove(s, { type: 'end-turn' });
    note();
  }

  const lastDay = Math.floor(endTick / 24);
  return open.map((id): JobProjection => {
    const job = state.jobs.find(j => j.id === id)!;
    const shipDay = atDock[id] ?? null;
    const p: JobProjection = { job: id, shipDay, daysLate: Math.max(0, (shipDay ?? lastDay) - job.promiseDay) };
    // The longest wait from now: waits that ended in work, and lots still in a queue at the horizon.
    let best: { station: StationId; hours: number } | null = null;
    const see = (station: StationId, hours: number): void => { if (hours > 0 && (!best || hours > best.hours)) best = { station, hours }; };
    for (const [station, hours] of Object.entries(s.flow.waited[id] ?? {})) see(station, hours);
    for (const lot of s.lots) {
      const joined = s.flow.queuedAt[lot.id];
      if (lot.job === id && lot.station !== null && joined !== undefined && !Object.values(s.flow.active).some(a => a?.lots.includes(lot.id))) see(lot.station, s.tick - Math.max(joined, state.tick));
    }
    if (best) { p.waitsAt = (best as { station: StationId; hours: number }).station; p.waitsHours = (best as { station: StationId; hours: number }).hours; }
    return p;
  });
}
