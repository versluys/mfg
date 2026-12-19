// Option A, the starting shop Eric picked, run for 4 weeks on the real data. Owned by the Sim agent.
// The release pattern is a test script, not game data: every week the player releases two plates of
// brackets (24 parts, one lot per plate) and one plate of manifolds (6 parts). That asks about 105 h of
// the 140 h printer and about 53 h of the 40 h bench, so the people station should fill first
// (design 5.6, assumption 1).
import { describe, expect, it } from 'vitest';
import { optionA } from '../../src/data/index';
import type { Job, StartingShop } from '../../src/shared/game';
import { applyMove, buildView, createGame, forwardHours, runToReview, weeklyCapacity, type SimState } from '../../src/sim/index';

const WEEKS = 4;
/** The longer runs that check what happens after a second bench technician is hired. */
const LONG = 8;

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

function start(weeks = WEEKS): StartingShop {
  const jobs: Job[] = [];
  for (let w = 1; w <= weeks; w++) jobs.push(job(`B${w}`, 'bracket', 24), job(`M${w}`, 'manifold', 6));
  return { ...optionA, jobs };
}

/**
 * Run `weeks` weeks of the release pattern. If `hireAtWeek` is set, a second technician joins the bench
 * in that week's review (before its releases). Returns the final state, each week's utilization and
 * the bottleneck label at the end of each week.
 */
function run(weeks = WEEKS, hireAtWeek?: number): { s: SimState; util: Record<string, number>[]; bottleneck: (string | null)[] } {
  let s = createGame(start(weeks), 1);
  const util: Record<string, number>[] = [];
  const bottleneck: (string | null)[] = [];
  for (let w = 1; w <= weeks; w++) {
    if (w === hireAtWeek) s = applyMove(s, { type: 'hire-operator', station: 'bench' });
    // Released by plate, one plate per lot, as the UI does (issue #37). lotSize is what the UI sends
    // alongside; the sim ignores it because the family has partsPerPlate.
    s = applyMove(s, { type: 'release', job: `B${w}`, lotSize: 12, platesPerLot: 1 });
    s = applyMove(s, { type: 'release', job: `M${w}`, lotSize: 6, platesPerLot: 1 });
    s = applyMove(s, { type: 'end-turn' });
    s = runToReview(s);
    util.push(Object.fromEntries(buildView(s).loads.map(l => [l.station, l.utilization])));
    bottleneck.push(buildView(s).bottleneck);
  }
  return { s, util, bottleneck };
}

describe('Option A, 4 weeks, two bracket plates and one manifold plate released each week', () => {
  const { s, util, bottleneck } = run();
  const view = buildView(s);
  const load = (id: string) => view.loads.find(l => l.station === id)!;

  it('releases one plate per lot: bracket lots of 12, manifold lots of 6, from partsPerPlate', () => {
    const r = applyMove(createGame(start(1), 1), { type: 'release', job: 'B1', lotSize: 999, platesPerLot: 1 });
    expect(r.lots.filter(l => l.job === 'B1').map(l => l.quantity)).toEqual([12, 12]);
    expect(r.flow.events.at(-1)).toContain('2 plates of 12, in lots of 1 plate (12 parts)');
    const m = applyMove(r, { type: 'release', job: 'M1', lotSize: 999, platesPerLot: 1 });
    expect(m.lots.filter(l => l.job === 'M1').map(l => l.quantity)).toEqual([6]);
  });

  it('every load in the view carries forwardHours; the bench has more coming back than waiting', () => {
    expect(load('bench').forwardHours!).toBeCloseTo(forwardHours(s, s.stations.find(x => x.id === 'bench')!), 6);
    expect(load('bench').forwardHours!).toBeGreaterThan(load('bench').queueHours);
  });

  it('loads the contract StartingShop and runs to week 5', () => {
    expect(s.turn).toBe(WEEKS + 1);
    expect(s.phase).toBe('week-review');
  });

  it('the technician is fully used from week 3 while the printer has hours to spare', () => {
    // The technician works the bench and the bandsaw (issue #77), so their hours are the two together:
    // each has 40 h available with one person, and what they work adds up to that person's week.
    // With the furnace loaded only on the day shift, a plate that leaves depowder after 16:00 waits for
    // the next morning (or Monday), so the technician is starved for part of week 2 (33 of 40 h) and
    // runs full from week 3.
    const technician = (w: number): number => util[w]!.bench! + util[w]!.saw!;
    expect(technician(1)).toBeCloseTo(0.825, 6);
    expect(technician(2)).toBeCloseTo(1, 6);
    expect(technician(3)).toBeCloseTo(1, 6);
    // Most of it is at the bench; the saw takes a few hours a week.
    for (let w = 0; w < WEEKS; w++) expect(util[w]!.saw).toBeLessThan(0.2);
    for (let w = 0; w < WEEKS; w++) expect(util[w]!.printer).toBeLessThan(1);
  });

  it('the furnace runs in clock time: cycle hours over 168, well under a quarter of the week', () => {
    // Week 1: one 10 h load. Weeks 2 and 3: three loads each (30 h). Week 4: one load.
    expect(util.map(u => u.furnace)).toEqual([10 / 168, 30 / 168, 30 / 168, 10 / 168].map(x => Math.round(x * 1e6) / 1e6));
  });

  it('work piles up at the bench and the bottleneck label says so (issue #30)', () => {
    expect(load('bench').queueHours).toBeGreaterThan(load('printer').queueHours);
    const waiting = (id: string) => s.lots.filter(l => l.station === id).length;
    expect(waiting('bench')).toBeGreaterThan(waiting('inspection'));
    // Waiting now, the bench holds 7.6 h on 40 h and inspection 3.25 h on 15 h. Counting the saw and
    // support removal that plates at the furnace and in the bench queue will bring back, the bench has
    // more than two weeks of work in front of it, so it is the bottleneck. Before #30 this read inspection.
    const ratio = (id: string) => {
      const st = s.stations.find(x => x.id === id)!;
      return forwardHours(s, st) / weeklyCapacity(s, st);
    };
    expect(ratio('bench')).toBeGreaterThan(2);
    expect(ratio('bench')).toBeGreaterThan(ratio('inspection'));
    expect(view.bottleneck).toBe('bench');
    // The bench is the bottleneck at the end of every one of the four weeks.
    expect(bottleneck).toEqual(['bench', 'bench', 'bench', 'bench']);
  });

  it('inspection becomes the bottleneck only after a second bench technician is hired', () => {
    // Without the hire the bench stays the bottleneck: it is asked about 53 h a week on 40 h.
    const stay = run(LONG);
    expect(stay.bottleneck.every(b => b === 'bench')).toBe(true);

    // Hired in the week 5 review. The bench now has 80 h a week, but the backlog it built in weeks 1 to 4
    // has to drain first, so the label moves to inspection (about 13 h a week asked of the owner's 15 h)
    // a little later, not at the moment of the hire.
    const hired = run(LONG, WEEKS + 1);
    expect(hired.bottleneck.slice(0, WEEKS)).toEqual(['bench', 'bench', 'bench', 'bench']);
    const firstInspection = hired.bottleneck.indexOf('inspection');
    expect(firstInspection).toBeGreaterThanOrEqual(WEEKS); // never before the hire
    expect(hired.bottleneck[LONG - 1]).toBe('inspection');
    expect(hired.util[LONG - 1]!.inspection).toBe(1);
    expect(hired.util[LONG - 1]!.bench).toBeLessThan(1);
  });

  it('reports utilization for the PR', () => {
    // Printed once so the numbers can be quoted in the PR body. Not an assertion.
    console.log(JSON.stringify({ util, queues: view.loads }, null, 1));
  });
});
