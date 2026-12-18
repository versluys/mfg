// Option A, the starting shop Eric picked, run for 4 weeks on the real data. Owned by the Sim agent.
// The release pattern is a test script, not game data: every week the player releases two plates of
// brackets (24 parts, one lot per plate) and one plate of manifolds (6 parts). That asks about 105 h of
// the 140 h printer and about 53 h of the 40 h bench, so the people station should fill first
// (design 5.6, assumption 1).
import { describe, expect, it } from 'vitest';
import { optionA } from '../../src/data/index';
import type { Job, StartingShop } from '../../src/shared/game';
import { applyMove, buildView, createGame, runToReview, type SimState } from '../../src/sim/index';

const WEEKS = 4;

const job = (id: string, family: string, quantity: number): Job => ({
  id,
  offer: id,
  customer: family === 'manifold' ? 'hydraulic' : 'industrial',
  family,
  quantity,
  pricePerPart: 0,
  promiseDay: 999,
  status: 'won',
});

function start(): StartingShop {
  const jobs: Job[] = [];
  for (let w = 1; w <= WEEKS; w++) jobs.push(job(`B${w}`, 'bracket', 24), job(`M${w}`, 'manifold', 6));
  return { ...optionA, jobs };
}

function run(): { s: SimState; util: Record<string, number>[] } {
  let s = createGame(start(), 1);
  const util: Record<string, number>[] = [];
  for (let w = 1; w <= WEEKS; w++) {
    s = applyMove(s, { type: 'release', job: `B${w}`, lotSize: 12 });
    s = applyMove(s, { type: 'release', job: `M${w}`, lotSize: 6 });
    s = applyMove(s, { type: 'end-turn' });
    s = runToReview(s);
    util.push(Object.fromEntries(buildView(s).loads.map(l => [l.station, l.utilization])));
  }
  return { s, util };
}

describe('Option A, 4 weeks, two bracket plates and one manifold plate released each week', () => {
  const { s, util } = run();
  const view = buildView(s);
  const load = (id: string) => view.loads.find(l => l.station === id)!;

  it('loads the contract StartingShop and runs to week 5', () => {
    expect(s.turn).toBe(WEEKS + 1);
    expect(s.phase).toBe('week-review');
  });

  it('the bench is fully used by week 4 while the printer has hours to spare', () => {
    // Before issue #25 the bench hit 1.0 in week 2. With the furnace loaded only on the day shift, a plate
    // that leaves depowder after 16:00 waits for the next morning (or Monday), so the bench is starved
    // for part of weeks 2 and 3 (0.80 and 0.95) and only runs full from week 4.
    expect(util[1]!.bench).toBeCloseTo(0.8, 6);
    expect(util[3]!.bench).toBe(1);
    for (let w = 0; w < WEEKS; w++) expect(util[w]!.printer).toBeLessThan(1);
  });

  it('the furnace runs in clock time: cycle hours over 168, well under a quarter of the week', () => {
    // Week 1: one 10 h load. Week 2: three loads (30 h). Weeks 3 and 4: two loads each (20 h).
    expect(util.map(u => u.furnace)).toEqual([10 / 168, 30 / 168, 20 / 168, 20 / 168].map(x => Math.round(x * 1e6) / 1e6));
  });

  it('work piles up at the bench', () => {
    expect(load('bench').queueHours).toBeGreaterThan(load('printer').queueHours);
    const waiting = (id: string) => s.lots.filter(l => l.station === id).length;
    expect(waiting('bench')).toBeGreaterThan(waiting('inspection'));
    // The bottleneck label (queue hours over weekly capacity) reads inspection at this snapshot: 3.25 h on
    // the owner's 15 h against 7.6 h on the bench's 40 h. Bench queue hours count only each lot's current
    // step (depowder, 0.5 h a plate), not the saw and support removal the same plates bring back to the
    // bench later, so the label understates the bench. Reported to the Lead, not changed here.
    expect(view.bottleneck).toBe('inspection');
  });

  it('reports utilization for the PR', () => {
    // Printed once so the numbers can be quoted in the PR body. Not an assertion.
    console.log(JSON.stringify({ util, queues: view.loads }, null, 1));
  });
});
