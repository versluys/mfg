// The shop's last ten deliveries with reasons, and the projection of a job against its promise
// (Eric, Dec 18: "I can't see it"; issue #80 section 5; issue #96). Owned by the Sim agent.
import { describe, expect, it } from 'vitest';
import { optionA } from '../../src/data/index';
import { applyMove, buildView, createGame, hashState, projectJobs, replay, runToReview, step, type SimState } from '../../src/sim/index';
import { yieldRules, yieldShop } from './fixture';

const go = (s: SimState): SimState => applyMove(s, { type: 'end-turn' });
const release = (s: SimState, job: string, lotSize: number): SimState => applyMove(s, { type: 'release', job, lotSize });
const said = (s: SimState, re: RegExp): string[] => s.flow.events.filter(e => re.test(e));
/** A yield shop with every job released as one lot, still in the first week review. */
function ready(shop = yieldShop(), rules = yieldRules()): SimState {
  let s = createGame(shop, 1, rules);
  for (const j of s.jobs) s = release(s, j.id, 1000);
  return s;
}
const marks = (s: SimState) => buildView(s).deliveries!;

// One lot of 8: it waits from Monday 00:00 for the mill to open at 08:00 (8 h), is milled until 16:00,
// waits for the bench until Tuesday 08:00 (16 h), is finished at 16:00, waits for inspection until
// Wednesday 08:00 (16 h) and ships on Wednesday, day 2.

describe('the last ten deliveries', () => {
  it('a delivery on time and in full leaves a good mark, with where the job waited longest', () => {
    const s = runToReview(go(ready(yieldShop({ jobs: [{ quantity: 8, promiseDay: 5 }] }))));
    // The bench and inspection waits are equal; the earlier station is named.
    expect(marks(s)).toEqual([{ job: 'Y1', customer: 'C1', day: 2, good: true, faults: [], daysLate: 0, waitedAt: 'bench', waitedHours: 16 }]);
    expect(said(s, /counts against the record/)).toEqual([]);
    expect(s.flow.waited).toEqual({});
  });

  it('a late delivery is marked late, and the account says by how much and where it waited', () => {
    const s = runToReview(go(ready(yieldShop({ jobs: [{ quantity: 8, promiseDay: 1 }] }))));
    expect(marks(s)[0]).toMatchObject({ good: false, faults: ['late'], daysLate: 1 });
    expect(said(s, /counts against the record/)).toEqual(['Y1 counts against the record: shipped 1 day late. Its longest wait was at Bench: 0.7 days.']);
  });

  it('a short delivery is marked short, and one that is late as well carries both', () => {
    // Every part is ruined at the mill and inspection catches all eight: nothing is left to ship.
    let s = runToReview(go(ready(yieldShop({ millDefect: 1, jobs: [{ quantity: 8, promiseDay: 30 }, { quantity: 8, promiseDay: 3 }] }))));
    expect(s.jobs.map(j => j.status)).toEqual(['short', 'short']);
    expect(marks(s)).toEqual([]);
    s = applyMove(applyMove(s, { type: 'ship-short', job: 'Y1' }), { type: 'ship-short', job: 'Y2' });
    expect(marks(s).map(m => [m.job, m.good, m.faults, m.daysLate])).toEqual([['Y1', false, ['short'], 0], ['Y2', false, ['late', 'short'], 4]]);
    expect(said(s, /counts against the record/)).toEqual([
      'Y1 counts against the record: shipped short. Its longest wait was at Bench: 0.7 days.',
      'Y2 counts against the record: shipped 4 days late and short. Its longest wait was at Mill: 1.3 days.',
    ]);
  });

  it('a good mark turns bad when the customer reports a defect', () => {
    // Every part ruined at the mill, nothing inspected: it ships on time, and the report comes on day 12.
    let s = createGame(yieldShop({ millDefect: 1, jobs: [{ quantity: 8, promiseDay: 5 }] }), 1, yieldRules());
    s = applyMove(s, { type: 'set-sampling', station: 'inspect', share: 0 });
    s = runToReview(go(release(s, 'Y1', 8)));
    expect(marks(s)[0]).toMatchObject({ job: 'Y1', good: true, faults: [] });
    s = step(go(s), 5 * 24);
    expect(marks(s)[0]).toMatchObject({ job: 'Y1', day: 2, good: false, faults: ['escape'], daysLate: 0 });
  });

  it('the job that queued behind another waited longest where it queued', () => {
    // Two lots of 40: the second waits at the mill all week while the first is milled.
    let s = ready(yieldShop({ jobs: [{ quantity: 40 }, { quantity: 40 }] }));
    for (let i = 0; i < 4; i++) s = runToReview(go(s));
    const [first, second] = marks(s);
    expect(first!.waitedAt).not.toBe('mill');
    // From Monday 00:00 of week 1 to Monday 08:00 of week 2.
    expect(second).toMatchObject({ job: 'Y2', waitedAt: 'mill', waitedHours: 176 });
  });

  it('keeps ten, oldest first, in a shop with no board', () => {
    let s = ready(yieldShop({ jobs: Array.from({ length: 12 }, () => ({ quantity: 1 })) }));
    for (let i = 0; i < 2; i++) s = runToReview(go(s));
    expect(s.office.board).toBeUndefined();
    expect(marks(s).map(m => m.job)).toEqual(['Y3', 'Y4', 'Y5', 'Y6', 'Y7', 'Y8', 'Y9', 'Y10', 'Y11', 'Y12']);
    expect(marks(s).every((m, i, all) => i === 0 || m.day >= all[i - 1]!.day)).toBe(true);
  });
});

describe('the projection of a job against its promise', () => {
  it('says when a released job will ship, and with no scrap it ships that day', () => {
    const s = ready(yieldShop({ jobs: [{ quantity: 8, promiseDay: 5 }] }));
    expect(projectJobs(s)).toEqual([{ job: 'Y1', shipDay: 2, daysLate: 0, waitsAt: 'bench', waitsHours: 16 }]);
    expect(runToReview(go(s)).jobs[0]).toMatchObject({ status: 'shipped', shippedDay: 2 });
  });

  it('a job behind a queue it cannot clear is projected late, with the station it waits at', () => {
    // Three lots of 40 at 40 h a week each on the mill: one a week, then the bench, then inspection.
    let s = ready(yieldShop({ jobs: [{ quantity: 40, promiseDay: 10 }, { quantity: 40, promiseDay: 10 }, { quantity: 40, promiseDay: 10 }] }));
    const projected = projectJobs(s);
    expect(projected.map(p => p.daysLate > 0)).toEqual([true, true, true]);
    expect(projected.map(p => p.waitsAt)).toEqual([projected[0]!.waitsAt, 'mill', 'mill']);
    expect(projected[2]!.shipDay! - projected[1]!.shipDay!).toBe(7);
    // The same days as the game then plays, since nothing is scrapped here.
    for (let i = 0; i < 6; i++) s = runToReview(go(s));
    expect(s.jobs.map(j => j.shippedDay)).toEqual(projected.map(p => p.shipDay));
    expect(marks(s).map(m => m.daysLate)).toEqual(projected.map(p => p.daysLate));
  });

  it('is run mid-week too, and counts waits from now', () => {
    const s = step(go(ready(yieldShop({ jobs: [{ quantity: 8, promiseDay: 5 }] }))), 36);
    // Tuesday 12:00: the lot is on the bench. Ahead of it is only the wait for inspection.
    expect(projectJobs(s)).toEqual([{ job: 'Y1', shipDay: 2, daysLate: 0, waitsAt: 'inspect', waitsHours: 16 }]);
  });

  it('knows nothing the player does not: hidden defects and draws to come leave it unchanged', () => {
    // Every part will be ruined on the bench, caught at inspection and sent back, again and again.
    const shop = () => yieldShop({ benchDefect: 1, jobs: [{ quantity: 8, promiseDay: 5 }] });
    const clean = () => yieldShop({ jobs: [{ quantity: 8, promiseDay: 5 }] });
    // Monday 20:00, before the bench has touched them: the ruin is a draw the game has not made yet.
    const before = step(go(ready(shop())), 20);
    expect(before.hiddenDefects).toEqual({});
    expect(projectJobs(before)).toEqual(projectJobs(step(go(ready(clean())), 20)));
    // Tuesday 20:00, off the bench: all eight are defective and nobody has found them.
    const after = step(go(ready(shop())), 44);
    expect(Object.values(after.hiddenDefects)).toEqual([8]);
    expect(projectJobs(after)).toEqual(projectJobs(step(go(ready(clean())), 44)));
    expect(projectJobs(after)[0]).toMatchObject({ shipDay: 2, daysLate: 0 });
    // The game itself does not ship it that day: inspection finds them and sends them back.
    expect(step(after, 48).jobs[0]!.status).toBe('released');
  });

  it('a job already left short by scrap is projected to the day it reaches the dock', () => {
    // Two lots of 4. The first is scrapped whole at inspection; the second is still to come.
    let s = createGame(yieldShop({ millDefect: 1, jobs: [{ quantity: 8, promiseDay: 30 }] }), 1, yieldRules());
    // Tuesday 11:00: the first four were inspected and scrapped at 10:00; the second four are on the bench.
    s = step(go(release(s, 'Y1', 4)), 35);
    expect(s.jobs[0]).toMatchObject({ status: 'released', scrappedParts: 4 });
    const [p] = projectJobs(s);
    expect(p).toMatchObject({ job: 'Y1', shipDay: 1, daysLate: 0 });
    // It gets there that day, short, and waits for the player.
    const done = step(s, 12);
    expect(done.jobs[0]!.status).toBe('short');
    expect(done.day).toBe(1);
  });

  it('gives nothing for jobs not released or already shipped, and no day past its horizon', () => {
    let s = createGame(yieldShop({ jobs: [{ quantity: 8 }, { quantity: 200, promiseDay: 10 }] }), 1, yieldRules());
    expect(projectJobs(s)).toEqual([]);
    s = release(s, 'Y2', 1000);
    expect(projectJobs(s).map(p => p.job)).toEqual(['Y2']);
    // 200 h of milling on 40 h a week does not finish in two weeks. Days late are counted to day 14.
    expect(projectJobs(s, 2)).toEqual([{ job: 'Y2', shipDay: null, daysLate: 4, waitsAt: 'mill', waitsHours: 8 }]);
    s = runToReview(go(release(createGame(yieldShop(), 1, yieldRules()), 'Y1', 8)));
    expect(projectJobs(s)).toEqual([]);
  });

  it('changes nothing: the state, its random streams and the replay are the same after it runs', () => {
    let s = createGame(optionA, 2);
    for (const j of s.jobs.filter(x => x.status === 'won')) s = applyMove(s, { type: 'release', job: j.id, lotSize: 1, platesPerLot: 1 });
    s = step(go(s), 100);
    const before = hashState(s);
    const projected = projectJobs(s);
    expect(projected.map(p => p.job)).toEqual(s.jobs.filter(j => j.status === 'released').map(j => j.id));
    expect(projected.every(p => p.shipDay === null || p.shipDay >= s.day)).toBe(true);
    expect(hashState(s)).toBe(before);
    expect(projectJobs(s)).toEqual(projected);
    // A game in which the projection was asked for every day replays to the same state.
    let a = s, b = s;
    for (let d = 0; d < 10 && a.phase === 'running'; d++) { projectJobs(a); a = step(a, 24); b = step(b, 24); }
    expect(hashState(a)).toBe(hashState(b));
    expect(hashState(replay(optionA, 2, a.moveLog, a.tick))).toBe(hashState(a));
  });
});
