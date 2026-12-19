// A station worked by another station's people (Eric, Dec 18: the bandsaw is its own station, run by
// the bench's technicians; design 4; issue #77). Owned by the Sim agent. Numbers are test values.
import { describe, expect, it } from 'vitest';
import type { ShopMove } from '../../src/shared/game';
import { MoveError, applyMove, buildView, createGame, crewFactor, hashState, replay, runToReview, stationHoursFor, step, weeklyCapacity, type SimState } from '../../src/sim/index';
import { sawShop, shiftRules } from './fixture';

type Jobs = Parameters<typeof sawShop>[0];
const go = (s: SimState): SimState => applyMove(s, { type: 'end-turn' });
/** A saw shop with every job released as one lot, in order, and the clock running. */
function start(jobs: Jobs, technicians = 1): SimState {
  let s = createGame(sawShop(jobs, technicians), 1, shiftRules());
  for (const j of s.jobs) s = applyMove(s, { type: 'release', job: j.id, lotSize: j.quantity });
  return go(s);
}
const st = (s: SimState, id: string) => s.stations.find(x => x.id === id)!;
const worked = (s: SimState): Record<string, number> => ({ ...s.flow.weekWorked });
const refused = (s: SimState, move: ShopMove, why: RegExp): void => {
  const before = hashState(s);
  expect(() => applyMove(s, move)).toThrow(MoveError);
  expect(() => applyMove(s, move)).toThrow(why);
  expect(hashState(s)).toBe(before);
};
const MON_8 = 8, MON_16 = 16;

describe('the saw has no people of its own', () => {
  it('holds no crew, no labor line and no person, and still has hours when a technician is in', () => {
    const s = createGame(sawShop(), 1, shiftRules());
    const v = buildView(s);
    expect(v.crew).toEqual({ bench: 1, mill: 1 });
    expect(v.labor!.map(l => l.station)).toEqual(['bench', 'mill']);
    expect(v.people!.map(p => p.station)).toEqual(['bench', 'mill']);
    expect(crewFactor(s, st(s, 'saw'))).toBe(1);
    expect(weeklyCapacity(s, st(s, 'saw'))).toBe(40);
    // For the screens: the hours it could work, hour by hour, follow the bench's shift.
    expect([7, 8, 15, 16].map(t => stationHoursFor(v, st(s, 'saw'), t))).toEqual([0, 1, 1, 0]);
  });

  it('works with nobody hired for it: the technician cuts, then finishes', () => {
    let s = step(start([{ family: 'cut', quantity: 4 }]), MON_8 + 4);
    expect(worked(s)).toMatchObject({ saw: 4 });
    expect(worked(s).bench ?? 0).toBe(0);
    s = step(s, 4);
    expect(worked(s)).toMatchObject({ saw: 4, bench: 4 });
    expect(s.jobs[0]!.status).toBe('shipped');
  });

  it('cannot be hired for or given overtime: both belong to the bench', () => {
    const s = createGame(sawShop(), 1, shiftRules());
    refused(s, { type: 'hire-operator', station: 'saw' }, /Bench's people run Saw\. Hire at Bench\./);
    refused(s, { type: 'set-overtime', station: 'saw', days: 1 }, /Bench's people run Saw\. Its overtime is set at Bench\./);
  });
});

describe('an hour at the saw is an hour not at the bench', () => {
  it('one technician, work at both: eight hours in the day between them, never sixteen', () => {
    // 6 h of sawing and 6 h of filing, released in that order. One person, one 8 h day.
    const s = step(start([{ family: 'cut', quantity: 6 }, { family: 'filed', quantity: 6 }]), MON_16);
    const w = worked(s);
    expect((w.saw ?? 0) + (w.bench ?? 0)).toBe(8);
    // The cut job was released first, so its lot has waited longest: the saw runs first, then the bench.
    expect(w).toMatchObject({ saw: 6, bench: 2 });
  });

  it('the lot that has waited longest gets the hours, whichever station it is at', () => {
    // Filing released first this time: the bench works its 6 h before the saw gets any.
    const s = step(start([{ family: 'filed', quantity: 6 }, { family: 'cut', quantity: 6 }]), MON_16);
    expect(worked(s)).toMatchObject({ bench: 6, saw: 2 });
  });

  it('hour by hour the two never work more than the technicians who are in', () => {
    for (const technicians of [1, 2, 3, 4]) {
      let s = start([{ family: 'cut', quantity: 30 }, { family: 'filed', quantity: 60 }, { family: 'cut', quantity: 30 }], technicians);
      let before = 0;
      for (let t = 0; t < 168; t++) {
        const view = buildView(s);
        const inNow = stationHoursFor(view, st(s, 'bench'), s.tick);
        s = step(s, 1);
        const now = s.phase === 'running' ? (s.flow.weekWorked.saw ?? 0) + (s.flow.weekWorked.bench ?? 0) : (s.flow.lastWorked.saw ?? 0) + (s.flow.lastWorked.bench ?? 0);
        expect(now - before, `${technicians} technicians, hour ${t}`).toBeLessThanOrEqual(inNow + 1e-9);
        before = now;
      }
      // Over the week: no more than the bench's people had, and the saw never more than one person's worth.
      const split = Math.min(technicians, 2) + Math.min(Math.max(0, technicians - 2), 2);
      expect((s.flow.lastWorked.saw ?? 0) + (s.flow.lastWorked.bench ?? 0)).toBeLessThanOrEqual(split * 40 + 1e-9);
      expect(s.flow.lastWorked.saw ?? 0).toBeLessThanOrEqual((technicians > 2 ? 2 : 1) * 40 + 1e-9);
    }
  });

  it('with two technicians in, one saws while the other is at the bench: one machine, one person', () => {
    const s = step(start([{ family: 'cut', quantity: 8 }, { family: 'filed', quantity: 8 }], 2), MON_8 + 4);
    // Four clock hours, two people: the saw takes one person (4 h), the bench the other (4 h).
    expect(worked(s)).toMatchObject({ saw: 4, bench: 4 });
  });

  it('a second shift technician runs the saw in the evening', () => {
    const s = step(start([{ family: 'cut', quantity: 20 }], 3), 24);
    // Day shift 8 h and second shift 8 h at the saw (one at a time); the cut parts reach the bench as they finish.
    expect(worked(s).saw).toBe(16);
  });

  it('the mill, which shares nobody, works as it always did', () => {
    const alone = step(start([{ family: 'block', quantity: 8 }]), MON_16);
    const busy = step(start([{ family: 'block', quantity: 8 }, { family: 'cut', quantity: 6 }, { family: 'filed', quantity: 6 }]), MON_16);
    expect(worked(alone).mill).toBe(8);
    expect(worked(busy).mill).toBe(8);
  });
});

describe('the people are the bench\u2019s', () => {
  it('letting the last technician go stops the saw and the bench', () => {
    let s = createGame(sawShop([{ family: 'cut', quantity: 4 }]), 1, shiftRules());
    s = applyMove(s, { type: 'let-go', person: buildView(s).people!.find(p => p.station === 'bench')!.id });
    expect(crewFactor(s, st(s, 'saw'))).toBe(0);
    expect(weeklyCapacity(s, st(s, 'saw'))).toBe(0);
    s = runToReview(go(applyMove(s, { type: 'release', job: 'W1', lotSize: 4 })));
    expect(s.flow.lastWorked).toMatchObject({ saw: 0, bench: 0 });
    expect(s.jobs[0]!.status).toBe('released');
    // With work and nobody to do it, the bench's people are the constraint.
    expect(buildView(s).bottleneck).toBe('saw');
  });

  it('the bench\u2019s overtime brings its people to the saw at the weekend', () => {
    let s = createGame(sawShop([{ family: 'cut', quantity: 60 }]), 1, shiftRules());
    s = applyMove(applyMove(s, { type: 'release', job: 'W1', lotSize: 60 }), { type: 'set-overtime', station: 'bench', days: 1 });
    expect(weeklyCapacity(s, st(s, 'saw'))).toBe(48);
    s = runToReview(go(s));
    // 40 weekday hours and 8 on Saturday, all at the saw: nothing has reached the bench.
    expect(s.flow.lastWorked).toMatchObject({ saw: 48, bench: 0 });
    expect(s.flow.lastAvailable).toMatchObject({ saw: 48, bench: 48 });
    // One person's overtime is paid once, at the bench.
    expect(s.ledger.filter(e => e.note?.startsWith('Overtime')).map(e => [e.note, e.amount])).toEqual([['Overtime, Bench', -450]]);
  });

  it('the bottleneck counts the shared people once', () => {
    // 30 h at the saw and 30 h at the bench for one technician with 40 h: neither alone is over a
    // week, but together they are a week and a half of that person's hours. The mill has 44 h.
    let r = createGame(sawShop([{ family: 'cut', quantity: 30 }, { family: 'filed', quantity: 30 }, { family: 'block', quantity: 44 }]), 1, shiftRules());
    for (const j of r.jobs) r = applyMove(r, { type: 'release', job: j.id, lotSize: j.quantity });
    const v = buildView(r);
    const load = Object.fromEntries(v.loads.map(l => [l.station, l.forwardHours]));
    expect(load).toEqual({ saw: 30, bench: 30, mill: 44 });
    // Mill: 44 of 40. Bench with the saw's work: 60 of 40.
    expect(v.bottleneck).toBe('bench');
  });
});

describe('replay', () => {
  it('the same seed and moves give the same game at any clock speed', () => {
    const play = (chunk: number): SimState => {
      let s = createGame(sawShop([{ family: 'cut', quantity: 30 }, { family: 'filed', quantity: 50 }, { family: 'cut', quantity: 12 }]), 3, shiftRules());
      for (const j of s.jobs) s = applyMove(s, { type: 'release', job: j.id, lotSize: 6 });
      s = applyMove(s, { type: 'hire-operator', station: 'bench' });
      for (let w = 0; w < 3; w++) {
        s = go(s);
        while (s.phase === 'running') s = step(s, chunk);
      }
      return s;
    };
    const a = play(168), b = play(5);
    expect(hashState(b)).toBe(hashState(a));
    const again = replay(sawShop([{ family: 'cut', quantity: 30 }, { family: 'filed', quantity: 50 }, { family: 'cut', quantity: 12 }]), 3, a.moveLog, a.tick, shiftRules());
    expect(hashState(again)).toBe(hashState(a));
  });
});
