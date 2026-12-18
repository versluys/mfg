// Shifts and weekend overtime (Eric, Dec 18; design 4; issue #54). Owned by the Sim agent.
// Numbers here are test values chosen to make each rule visible, except where a test runs Option A.
import { describe, expect, it } from 'vitest';
import { optionA } from '../../src/data/index';
import { TICKS_PER_WEEK, type Station } from '../../src/shared/game';
import {
  MoveError, applyMove, buildView, canLoadAt, createGame, crewHoursAt, hashState, maxCrew, personHours, replay, runToReview,
  shiftCrew, staffedAt, step, weeklyCapacity, type SimState,
} from '../../src/sim/index';
import { furnaceShop, shiftRules, shiftShop, station } from './fixture';

const DAY = 24;
const SAT = 5 * DAY, SUN = 6 * DAY;
const mill: Station = station({ id: 'mill', process: 'mill', peoplePerShift: 1 });
const bench: Station = station({ id: 'bench', process: 'bench', kind: 'bench', peoplePerShift: 2 });
const plain: Station = station({ id: 'old', process: 'old' });
const week = (st: Station, crew: number, ot: 0 | 1 | 2 = 0): number[] => Array.from({ length: TICKS_PER_WEEK }, (_, t) => crewHoursAt(st, crew, ot, t));
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);
const hire = (s: SimState, id: string): SimState => applyMove(s, { type: 'hire-operator', station: id });
const go = (s: SimState): SimState => applyMove(s, { type: 'end-turn' });
const labor = (s: SimState, turn: number) => s.ledger.filter(e => e.turn === turn && (e.kind === 'labor' || e.kind === 'hire')).map(e => [e.kind, e.amount, e.note]);

describe('who works which shift', () => {
  it('the day shift fills first, then the second, up to the station\u2019s room on each', () => {
    expect([0, 1, 2, 3].map(c => shiftCrew(mill, c))).toEqual([{ day: 0, second: 0 }, { day: 1, second: 0 }, { day: 1, second: 1 }, { day: 1, second: 1 }]);
    expect([1, 2, 3, 4, 5].map(c => shiftCrew(bench, c))).toEqual([
      { day: 1, second: 0 }, { day: 2, second: 0 }, { day: 2, second: 1 }, { day: 2, second: 2 }, { day: 2, second: 2 },
    ]);
    expect(maxCrew(mill)).toBe(2);
    expect(maxCrew(bench)).toBe(4);
  });

  it('a station with no peoplePerShift keeps everyone on the day shift, as before the rule', () => {
    expect(shiftCrew(plain, 3)).toEqual({ day: 3, second: 0 });
    expect(maxCrew(plain)).toBe(Infinity);
    expect(crewHoursAt(plain, 3, 0, 9)).toBe(3);
    expect(crewHoursAt(plain, 3, 0, 17)).toBe(0);
    expect(sum(week(plain, 3))).toBe(120);
  });
});

describe('a machine does one job at a time', () => {
  it('two machinists on one mill: 80 h a week over 16 clock hours a weekday, never more than 1 h in a clock hour', () => {
    const hours = week(mill, 2);
    expect(Math.max(...hours)).toBe(1);
    expect(sum(hours)).toBe(80);
    expect(hours.slice(0, 24)).toEqual([...Array(8).fill(0), ...Array(16).fill(1)]);
    expect(sum(hours.slice(SAT))).toBe(0);
    expect(sum(week(mill, 1))).toBe(40);
    // A third machinist has no shift to work.
    expect(week(mill, 3)).toEqual(hours);
  });

  it('two technicians share the bench by day; a third and fourth work the second shift', () => {
    expect(week(bench, 2).slice(0, 24)).toEqual([...Array(8).fill(0), ...Array(8).fill(2), ...Array(8).fill(0)]);
    expect(sum(week(bench, 2))).toBe(80);
    expect(week(bench, 3).slice(0, 24)).toEqual([...Array(8).fill(0), ...Array(8).fill(2), ...Array(8).fill(1)]);
    expect(sum(week(bench, 3))).toBe(120);
    expect(sum(week(bench, 4))).toBe(160);
    expect(Math.max(...week(bench, 5))).toBe(2);
  });

  it('a short-hours station keeps its hours on each shift: 15 h a week is 08:00 to 11:00 and 16:00 to 19:00', () => {
    const insp = station({ id: 'insp', process: 'insp', kind: 'inspection', hoursPerTurn: 15, peoplePerShift: 1 });
    expect(week(insp, 2).slice(0, 24)).toEqual([...Array(8).fill(0), 1, 1, 1, ...Array(5).fill(0), 1, 1, 1, ...Array(5).fill(0)]);
    expect(sum(week(insp, 2))).toBe(30);
  });

  it('in play: 80 h of milling takes two machinists until Friday midnight, not Friday 16:00', () => {
    let s = createGame(shiftShop([{ family: 'block', quantity: 80 }]), 1, shiftRules());
    s = go(applyMove(hire(s, 'mill'), { type: 'release', job: 'S1', lotSize: 80 }));
    let before = 0;
    for (let t = 0; t < 112; t++) {
      s = step(s, 1);
      const worked = s.flow.weekWorked.mill ?? 0;
      expect(worked - before, `clock hour ${t}`).toBeLessThanOrEqual(1 + 1e-9);
      before = worked;
    }
    // Friday 16:00: five day shifts and four second shifts are done, 72 h of the 80.
    expect(before).toBe(72);
    expect(s.jobs[0]!.status).toBe('released');
    s = step(s, 8);
    expect(s.tick).toBe(120);
    expect(s.jobs[0]!.status).toBe('shipped');
  });
});

describe('hiring onto shifts', () => {
  it('the second machinist works the second shift at the day wage plus 20%', () => {
    let s = hire(createGame(shiftShop(), 1, shiftRules()), 'mill');
    expect(s.crew.mill).toBe(2);
    expect(s.cash).toBe(50_000 - 2_040);
    expect(s.ledger.at(-1)).toMatchObject({ kind: 'hire', amount: -2_040 });
    expect(s.flow.events.at(-1)).toMatch(/second shift .* crew of 2, 80 h a week\. \$2,040 a week, the day wage plus 20%/);
    s = runToReview(go(s));
    s = runToReview(go(s));
    expect(labor(s, 2)).toEqual([['labor', -1_500, 'Wages, Bench'], ['labor', -3_740, 'Wages, Mill']]);
  });

  it('a third machinist is refused and nothing changes', () => {
    const s = hire(createGame(shiftShop(), 1, shiftRules()), 'mill');
    expect(() => hire(s, 'mill')).toThrow(MoveError);
    expect(() => hire(s, 'mill')).toThrow(/1 person on each of its two shifts/);
    expect(s.crew.mill).toBe(2);
    expect(s.cash).toBe(50_000 - 2_040);
  });

  it('the bench takes two by day at the day wage, then two on the second shift at the premium, then nobody', () => {
    let s = createGame(shiftShop(), 1, shiftRules());
    const paid: number[] = [];
    for (let i = 0; i < 3; i++) {
      s = hire(s, 'bench');
      paid.push(-s.ledger.at(-1)!.amount);
    }
    expect(paid).toEqual([1_500, 1_800, 1_800]);
    expect(s.crew.bench).toBe(4);
    expect(() => hire(s, 'bench')).toThrow(/2 people on each of its two shifts/);
  });

  it('a person hired for a bought second mill works days at the day wage', () => {
    let s = createGame(shiftShop(), 1, shiftRules());
    s = applyMove(s, { type: 'buy-station', station: { ...s.stations[1]!, purchasePrice: 1_000 } });
    s = hire(s, 'mill-2');
    expect(s.ledger.at(-1)).toMatchObject({ kind: 'hire', amount: -1_700 });
    expect(buildView(s).labor!.find(l => l.station === 'mill-2')).toMatchObject({ dayShift: 1, secondShift: 0 });
  });
});

describe('the furnace loads while someone is in the building', () => {
  // The bench finishes 8 parts at Monday 16:00 exactly, as the day shift ends. One load of 8.
  const start = () => {
    const sh = furnaceShop({ partsPerLoad: 8, batchSize: 8, quantities: [8] });
    sh.stations.find(x => x.id === 'inspect')!.peoplePerShift = 1;
    return sh;
  };
  const loadedAt = (s: SimState): number | null => {
    for (let i = 0; i < 60; i++) {
      if (s.lots.some(l => l.station === 'furnace' && l.inWork)) return s.tick;
      s = step(s, 1);
    }
    return null;
  };

  it('with only a day shift the load waits for Tuesday 08:00', () => {
    const s = go(applyMove(createGame(start(), 1), { type: 'release', job: 'F1', lotSize: 8 }));
    expect(canLoadAt(s, 16)).toBe(false);
    // The furnace takes the load in the hour that starts at Tuesday 08:00 (tick 32).
    expect(loadedAt(step(s, 16))).toBe(33);
  });

  it('with a second-shift person anywhere the load goes in at Monday 16:00', () => {
    let s = hire(createGame(start(), 1), 'inspect');
    s = go(applyMove(s, { type: 'release', job: 'F1', lotSize: 8 }));
    expect(staffedAt(s, 16)).toBe(true);
    expect(canLoadAt(s, 16)).toBe(true);
    expect(canLoadAt(s, 2)).toBe(false);
    expect(loadedAt(step(s, 16))).toBe(17);
  });

  it('weekend overtime lets a load start on Saturday; without it Saturday is closed', () => {
    const s = createGame(start(), 1);
    expect(canLoadAt(s, SAT + 9)).toBe(false);
    const ot = applyMove(s, { type: 'set-overtime', station: 'bench', days: 1 });
    expect(canLoadAt(ot, SAT + 9)).toBe(true);
    expect(canLoadAt(ot, SAT + 17)).toBe(false);
    expect(canLoadAt(ot, SUN + 9)).toBe(false);
  });
});

describe('weekend overtime', () => {
  it('adds the crew\u2019s own shift hours on Saturday, and on Sunday too with two days', () => {
    expect(sum(week(mill, 1, 1))).toBe(48);
    expect(week(mill, 1, 1).slice(SAT, SAT + 24)).toEqual([...Array(8).fill(0), ...Array(8).fill(1), ...Array(8).fill(0)]);
    expect(sum(week(mill, 1, 1).slice(SUN))).toBe(0);
    expect(sum(week(mill, 1, 2))).toBe(56);
    // With a second shift, Saturday runs 08:00 to midnight.
    expect(sum(week(mill, 2, 1).slice(SAT, SAT + 24))).toBe(16);
    expect(personHours(mill, 1, SAT + 20)).toEqual({ day: 0, second: 1 });
  });

  it('a Saturday for one machinist is 8 more hours of work and 1.5 times a day\u2019s pay at the week boundary', () => {
    let s = createGame(shiftShop([{ family: 'block', quantity: 48 }]), 1, shiftRules());
    s = go(applyMove(s, { type: 'release', job: 'S1', lotSize: 48 }));
    // Switched on Wednesday afternoon, while the clock runs.
    s = step(s, 2 * DAY + 14);
    s = applyMove(s, { type: 'set-overtime', station: 'mill', days: 1 });
    expect(s.phase).toBe('running');
    expect(weeklyCapacity(s, s.stations[1]!)).toBe(48);
    s = step(s, SAT + 16 - s.tick);
    expect(s.jobs[0]!.status).toBe('shipped');
    s = runToReview(s);
    expect(labor(s, 1)).toEqual([['labor', -1_500, 'Wages, Bench'], ['labor', -1_700, 'Wages, Mill'], ['labor', -510, 'Overtime, Mill']]);
    expect(s.flow.events.some(e => e === 'Week 1: overtime $510.')).toBe(true);
    // It stays on until it is switched off: the next week pays it again.
    s = runToReview(go(s));
    expect(labor(s, 2).at(-1)).toEqual(['labor', -510, 'Overtime, Mill']);
  });

  it('switched off at Saturday noon: 4 hours worked and paid, and nothing on Sunday', () => {
    let s = go(applyMove(createGame(shiftShop(), 1, shiftRules()), { type: 'set-overtime', station: 'mill', days: 2 }));
    s = step(s, SAT + 12);
    s = applyMove(s, { type: 'set-overtime', station: 'mill', days: 0 });
    s = runToReview(s);
    expect(labor(s, 1).at(-1)).toEqual(['labor', -255, 'Overtime, Mill']);
    expect(s.overtime).toEqual({});
    s = runToReview(go(s));
    expect(labor(s, 2).some(e => String(e[2]).startsWith('Overtime'))).toBe(false);
  });

  it('a second-shift person\u2019s overtime is 1.5 times their own rate: 1.8 times the day wage', () => {
    let s = hire(createGame(shiftShop(), 1, shiftRules()), 'mill');
    s = runToReview(go(applyMove(s, { type: 'set-overtime', station: 'mill', days: 1 })));
    // Day machinist $1,700 / 5 x 1.5 = $510. Second shift $2,040 / 5 x 1.5 = $612.
    expect(labor(s, 1).at(-1)).toEqual(['labor', -1_122, 'Overtime, Mill']);
    expect(buildView(s).labor!.find(l => l.station === 'mill')!.overtimePerDay).toBe(1_122);
  });

  it('people are paid for coming in whether or not work was waiting', () => {
    const s = runToReview(go(applyMove(createGame(shiftShop(), 1, shiftRules()), { type: 'set-overtime', station: 'bench', days: 2 })));
    expect(s.lots).toEqual([]);
    expect(labor(s, 1).at(-1)).toEqual(['labor', -900, 'Overtime, Bench']);
  });

  it('refuses overtime where it means nothing', () => {
    const start = shiftShop();
    start.stations.push(station({ id: 'printer', process: 'print', needsOperator: false, hoursPerTurn: 140 }), station({ id: 'spare', process: 'spare', peoplePerShift: 1 }));
    const s = createGame(start, 1, shiftRules());
    expect(() => applyMove(s, { type: 'set-overtime', station: 'printer', days: 1 })).toThrow(/needs nobody/);
    expect(() => applyMove(s, { type: 'set-overtime', station: 'spare', days: 1 })).toThrow(/Nobody works/);
    expect(() => applyMove(s, { type: 'set-overtime', station: 'nope', days: 1 })).toThrow(/No station/);
    expect(() => applyMove(s, { type: 'set-overtime', station: 'mill', days: 3 as 2 })).toThrow(/Overtime is/);
    expect(s.overtime).toEqual({});
  });
});

describe('the view', () => {
  it('says who is on which shift, what they cost, what a day of overtime costs and what the next hire would be', () => {
    let s = createGame(shiftShop(), 1, shiftRules());
    expect(buildView(s).labor).toEqual([
      { station: 'bench', dayShift: 1, secondShift: 0, wagesPerTurn: 1_500, overtimePerDay: 450, nextHire: { shift: 'day', wagePerTurn: 1_500 } },
      { station: 'mill', dayShift: 1, secondShift: 0, wagesPerTurn: 1_700, overtimePerDay: 510, nextHire: { shift: 'second', wagePerTurn: 2_040 } },
    ]);
    s = applyMove(hire(hire(s, 'mill'), 'bench'), { type: 'set-overtime', station: 'bench', days: 2 });
    const v = buildView(s);
    expect(v.overtime).toEqual({ bench: 2 });
    expect(v.labor).toEqual([
      { station: 'bench', dayShift: 2, secondShift: 0, wagesPerTurn: 3_000, overtimePerDay: 900, nextHire: { shift: 'second', wagePerTurn: 1_800 } },
      { station: 'mill', dayShift: 1, secondShift: 1, wagesPerTurn: 3_740, overtimePerDay: 1_122 },
    ]);
    expect(v as unknown as Record<string, unknown>).not.toHaveProperty('office');
  });

  it('leaves out stations that need nobody', () => {
    const v = buildView(createGame(optionA, 1));
    expect(v.labor!.map(l => l.station)).toEqual(['bench', 'mill', 'inspection']);
  });
});

describe('replay with shifts and overtime', () => {
  function play(seed: number, chunk: number): SimState {
    let s = createGame(shiftShop([{ family: 'block', quantity: 90 }, { family: 'bracket', quantity: 150 }]), seed, shiftRules());
    s = applyMove(applyMove(s, { type: 'release', job: 'S1', lotSize: 30 }), { type: 'release', job: 'S2', lotSize: 50 });
    s = go(hire(hire(s, 'mill'), 'bench'));
    const at = [[60, 'mill', 1], [130, 'mill', 0], [200, 'bench', 2]] as const;
    let next = 0;
    while (s.turn <= 3) {
      if (s.phase === 'week-review') { s = go(s); continue; }
      const due = at[next];
      const until = due ? Math.min(due[0], s.tick + chunk) : s.tick + chunk;
      s = step(s, Math.max(1, until - s.tick));
      if (due && s.tick === due[0] && s.phase === 'running') { s = applyMove(s, { type: 'set-overtime', station: due[1], days: due[2] }); next += 1; }
      else if (due && s.tick > due[0]) next += 1;
    }
    return s;
  }

  it('same seed and moves give the same ledger and state at any clock speed, with overtime switched mid-week', () => {
    const a = play(4, 168), b = play(4, 5);
    expect(a.ledger.some(e => e.note === 'Overtime, Mill')).toBe(true);
    expect(a.ledger.some(e => e.note === 'Overtime, Bench')).toBe(true);
    expect(b.ledger).toEqual(a.ledger);
    expect(hashState(b)).toBe(hashState(a));
  });

  it('replay(start, seed, moveLog) reproduces it exactly', () => {
    const live = play(4, 11);
    const start = shiftShop([{ family: 'block', quantity: 90 }, { family: 'bracket', quantity: 150 }]);
    const again = replay(start, 4, live.moveLog, live.tick, shiftRules());
    expect(again.ledger).toEqual(live.ledger);
    expect(hashState(again)).toBe(hashState(live));
  });
});

describe('Option A, the real starting shop', () => {
  it('a second machinist costs $2,040, a second technician $1,500 and a third $1,800', () => {
    let s = hire(createGame(optionA, 1), 'mill');
    expect(s.ledger.at(-1)!.amount).toBe(-2_040);
    s = hire(s, 'bench');
    expect(s.ledger.at(-1)!.amount).toBe(-1_500);
    s = hire(s, 'bench');
    expect(s.ledger.at(-1)!.amount).toBe(-1_800);
    expect(() => hire(s, 'mill')).toThrow(/no room/);
  });

  it('the owner\u2019s overtime at inspection is free, which is open question 6 in the design', () => {
    const s = runToReview(go(applyMove(createGame(optionA, 1), { type: 'set-overtime', station: 'inspection', days: 1 })));
    expect(s.ledger.some(e => e.note?.startsWith('Overtime'))).toBe(false);
    expect(buildView(s).labor!.find(l => l.station === 'inspection')!.overtimePerDay).toBe(0);
  });

  it('nobody is in at night or on the weekend until a second shift or overtime puts them there', () => {
    const s = createGame(optionA, 1);
    expect(staffedAt(s, 10)).toBe(true);
    expect(staffedAt(s, 20)).toBe(false);
    expect(staffedAt(s, SAT + 10)).toBe(false);
    expect(staffedAt(hire(s, 'mill'), 20)).toBe(true);
    expect(staffedAt(applyMove(s, { type: 'set-overtime', station: 'bench', days: 1 }), SAT + 10)).toBe(true);
  });
});
