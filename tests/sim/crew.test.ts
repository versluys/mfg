// The crew by name and letting people go (Eric, Dec 18; design 4; issue #65). Owned by the Sim agent.
// Numbers here are test values chosen to make each rule visible, except where a test runs Option A.
import { describe, expect, it } from 'vitest';
import { optionA, optionAHirePool } from '../../src/data/index';
import type { Person } from '../../src/shared/game';
import { MoveError, applyMove, buildView, createGame, crewHoursAt, hashState, replay, runToReview, step, type SimState } from '../../src/sim/index';
import { cashShop, shiftRules, shiftShop } from './fixture';

const hire = (s: SimState, id: string): SimState => applyMove(s, { type: 'hire-operator', station: id });
const letGo = (s: SimState, person: string): SimState => applyMove(s, { type: 'let-go', person });
const go = (s: SimState): SimState => applyMove(s, { type: 'end-turn' });
const week = (s: SimState): SimState => runToReview(go(s));
const people = (s: SimState): Person[] => buildView(s).people!;
const at = (s: SimState, station: string): Person[] => people(s).filter(p => p.station === station);
const named = (s: SimState, name: string): Person => people(s).find(p => p.name === name)!;
const labor = (s: SimState, turn: number) => s.ledger.filter(e => e.turn === turn && (e.kind === 'labor' || e.kind === 'hire')).map(e => [e.kind, e.amount, e.note]);
const shop = (): SimState => createGame(shiftShop(), 1, shiftRules());
const refused = (s: SimState, move: Parameters<typeof applyMove>[1], why: RegExp): void => {
  const before = hashState(s);
  expect(() => applyMove(s, move)).toThrow(MoveError);
  expect(() => applyMove(s, move)).toThrow(why);
  expect(hashState(s)).toBe(before);
};

describe('people are individuals', () => {
  it('Option A starts with the scenario\u2019s three people, and the owner is marked', () => {
    expect(people(createGame(optionA, 1))).toEqual([
      { id: 'P1', name: 'Dale Pruitt', role: 'Technician', station: 'bench', shift: 'day', yearsExperience: 6, wagePerTurn: 1_500, sinceTurn: 0 },
      { id: 'P2', name: 'Marta Kowalczyk', role: 'Machinist', station: 'mill', shift: 'day', yearsExperience: 14, wagePerTurn: 1_700, sinceTurn: 0 },
      { id: 'P3', name: 'You', role: 'Owner', station: 'inspection', shift: 'day', yearsExperience: 0, wagePerTurn: 0, sinceTurn: 0, owner: true },
    ]);
  });

  it('a hire is the next name on the scenario\u2019s list for that role, joining this week on the shift with room', () => {
    let s = hire(createGame(optionA, 1), 'mill');
    expect(people(s).at(-1)).toEqual({ id: 'P4', name: 'Rosa Delgado', role: 'Machinist', station: 'mill', shift: 'second', yearsExperience: 11, wagePerTurn: 2_040, sinceTurn: 1 });
    expect(s.flow.events.at(-1)).toMatch(/^Hired Rosa Delgado for .*, second shift/);
    expect(s.ledger.at(-1)!.note).toMatch(/^First week's wage, Rosa Delgado, /);
    s = hire(hire(s, 'bench'), 'bench');
    expect(at(s, 'bench').map(p => [p.name, p.shift, p.wagePerTurn])).toEqual([
      ['Dale Pruitt', 'day', 1_500], ['Luis Ferreira', 'day', 1_500], ['Tanya Brooks', 'second', 1_800],
    ]);
    expect(people(s).map(p => p.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']);
  });

  it('a second mill hires from the same list as the first', () => {
    let s = createGame(optionA, 1);
    s = applyMove(s, { type: 'buy-station', station: s.stations.find(x => x.id === 'mill')! });
    s = hire(hire(s, 'mill-2'), 'mill');
    expect(at(s, 'mill-2').map(p => [p.name, p.shift])).toEqual([['Rosa Delgado', 'day']]);
    expect(at(s, 'mill').map(p => p.name)).toEqual(['Marta Kowalczyk', 'Ivan Kolar']);
  });

  it('a person let go does not come back: the next hire is the next name', () => {
    let s = hire(createGame(optionA, 1), 'mill');
    s = hire(letGo(s, named(s, 'Rosa Delgado').id), 'mill');
    expect(at(s, 'mill').map(p => [p.id, p.name])).toEqual([['P2', 'Marta Kowalczyk'], ['P5', 'Ivan Kolar']]);
  });

  it('when the list runs out a hire gets the role and a number, and no years', () => {
    let s = createGame(optionA, 1);
    for (let i = 0; i < optionAHirePool.mill!.length; i++) {
      s = hire(s, 'mill');
      s = letGo(s, at(s, 'mill')[1]!.id);
    }
    s = hire(s, 'mill');
    expect(at(s, 'mill')[1]).toMatchObject({ name: 'Machinist 9', role: 'Machinist', yearsExperience: 0, wagePerTurn: 2_040 });
  });

  it('a scenario with no names: the role and a number; a shop with no scenario data: the station and a number', () => {
    expect(people(hire(shop(), 'mill')).map(p => [p.name, p.role, p.yearsExperience])).toEqual([
      ['Technician 1', 'Technician', 0], ['Machinist 1', 'Machinist', 0], ['Machinist 2', 'Machinist', 0],
    ]);
    const bare = hire(createGame(cashShop(), 1, undefined), 'bench');
    expect(people(createGame(shiftShop(), 1, { ...shiftRules(), wages: {}, hireOptions: [] })).map(p => [p.name, p.role, p.wagePerTurn])).toEqual([
      ['Bench 1', 'Operator', 0], ['Mill 1', 'Operator', 0],
    ]);
    expect(people(bare).map(p => p.name)).toEqual(['Bench 1', 'Bench 2']);
  });
});

describe('letting a person go', () => {
  it('hire a second machinist, let the first go: the second holds the day shift at the day wage from that week', () => {
    let s = hire(shop(), 'mill');
    const [first, second] = at(s, 'mill');
    expect([first!.shift, second!.shift, second!.wagePerTurn]).toEqual(['day', 'second', 2_040]);
    s = letGo(s, first!.id);
    expect(s.crew.mill).toBe(1);
    expect(at(s, 'mill')).toEqual([{ ...second!, shift: 'day', wagePerTurn: 1_700 }]);
    expect(s.flow.events.at(-1)).toBe('Let Machinist 1 go from Mill: crew of 1, 40 h a week. Machinist 2 moves to the day shift at $1,700 a week.');
    expect(buildView(s).labor!.find(l => l.station === 'mill')).toEqual({
      station: 'mill', dayShift: 1, secondShift: 0, wagesPerTurn: 1_700, overtimePerDay: 510, nextHire: { shift: 'second', wagePerTurn: 2_040 },
    });
    // The mill works 08:00 to 16:00 on weekdays and no other hour: 40 h.
    const hours = Array.from({ length: 168 }, (_, t) => crewHoursAt(s.stations[1]!, s.crew.mill!, 0, t));
    expect(hours.reduce((a, b) => a + b, 0)).toBe(40);
    expect(hours.slice(0, 24)).toEqual([...Array(8).fill(0), ...Array(8).fill(1), ...Array(8).fill(0)]);
    // Week 1: the hire's first week was paid on hiring, at the second shift's rate, and stays paid.
    // The machinist who left is not paid for the week ahead. From week 2 the mill costs the day wage.
    s = week(week(s));
    expect(labor(s, 1)).toEqual([['hire', -2_040, "First week's wage, Machinist 2, Mill"], ['labor', -1_500, 'Wages, Bench']]);
    expect(labor(s, 2)).toEqual([['labor', -1_500, 'Wages, Bench'], ['labor', -1_700, 'Wages, Mill']]);
  });

  it('a person hired and let go in the same review: the first week\u2019s wage is not refunded and the crew is as it was', () => {
    const before = shop();
    let s = hire(before, 'bench');
    s = letGo(s, at(s, 'bench')[1]!.id);
    expect(s.cash).toBe(before.cash - 1_500);
    expect(s.crew).toEqual(before.crew);
    expect(people(s)).toEqual(people(before));
    expect(buildView(s).labor).toEqual(buildView(before).labor);
    s = week(s);
    expect(labor(s, 1)).toEqual([['hire', -1_500, "First week's wage, Technician 2, Bench"], ['labor', -1_500, 'Wages, Bench'], ['labor', -1_700, 'Wages, Mill']]);
  });

  it('a person let go after working a week has been paid for it, and is not paid again', () => {
    let s = week(shop());
    s = week(letGo(s, at(s, 'mill')[0]!.id));
    expect(labor(s, 1)).toEqual([['labor', -1_500, 'Wages, Bench'], ['labor', -1_700, 'Wages, Mill']]);
    expect(labor(s, 2)).toEqual([['labor', -1_500, 'Wages, Bench']]);
    expect(s.crew.mill).toBe(0);
    expect(buildView(s).labor!.find(l => l.station === 'mill')).toMatchObject({ dayShift: 0, secondShift: 0, wagesPerTurn: 0, nextHire: { shift: 'day', wagePerTurn: 1_700 } });
  });

  it('the longest-serving person on the second shift takes the open day place; those behind keep their shift', () => {
    let s = hire(hire(hire(shop(), 'bench'), 'bench'), 'bench');
    expect(at(s, 'bench').map(p => [p.name, p.shift, p.wagePerTurn])).toEqual([
      ['Technician 1', 'day', 1_500], ['Technician 2', 'day', 1_500], ['Technician 3', 'second', 1_800], ['Technician 4', 'second', 1_800],
    ]);
    s = letGo(s, named(s, 'Technician 2').id);
    expect(at(s, 'bench').map(p => [p.name, p.shift, p.wagePerTurn])).toEqual([
      ['Technician 1', 'day', 1_500], ['Technician 3', 'day', 1_500], ['Technician 4', 'second', 1_800],
    ]);
    expect(s.flow.events.at(-1)).toBe('Let Technician 2 go from Bench: crew of 3, 120 h a week. Technician 3 moves to the day shift at $1,500 a week.');
    // Letting a second-shift person go moves nobody.
    s = letGo(s, named(s, 'Technician 4').id);
    expect(s.flow.events.at(-1)).toBe('Let Technician 4 go from Bench: crew of 2, 80 h a week.');
    expect(at(s, 'bench').every(p => p.shift === 'day')).toBe(true);
  });

  it('pay follows the shift held at the week\u2019s end: promoted in a later review, the day wage from that week', () => {
    let s = week(hire(shop(), 'mill'));
    s = week(letGo(s, at(s, 'mill')[0]!.id));
    expect(labor(s, 1)).toEqual([['hire', -2_040, "First week's wage, Machinist 2, Mill"], ['labor', -1_500, 'Wages, Bench'], ['labor', -1_700, 'Wages, Mill']]);
    expect(labor(s, 2)).toEqual([['labor', -1_500, 'Wages, Bench'], ['labor', -1_700, 'Wages, Mill']]);
  });

  it('refuses the owner, an unknown person, and anyone while the clock runs; nothing changes', () => {
    const a = createGame(optionA, 1);
    refused(a, { type: 'let-go', person: named(a, 'You').id }, /owner cannot be let go/);
    refused(a, { type: 'let-go', person: 'P99' }, /Nobody on the payroll has the id P99/);
    const running = go(a);
    refused(running, { type: 'let-go', person: named(a, 'Dale Pruitt').id }, /only allowed in the week review/);
    expect(people(running)).toHaveLength(3);
  });

  it('a lot in work stays at the station and waits for hours like any other', () => {
    let s = createGame(shiftShop([{ family: 'block', quantity: 60 }]), 1, shiftRules());
    s = week(applyMove(s, { type: 'release', job: 'S1', lotSize: 60 }));
    expect(s.flow.active.mill).toMatchObject({ hoursLeft: 20, parts: 60 });
    s = week(letGo(s, at(s, 'mill')[0]!.id));
    // A week with nobody at the mill: the lot is where it was, with the same hours left.
    expect(s.flow.active.mill).toMatchObject({ hoursLeft: 20, parts: 60 });
    expect(s.jobs[0]!.status).toBe('released');
    s = week(hire(s, 'mill'));
    expect(s.jobs[0]!.status).toBe('shipped');
  });
});

describe('overtime follows the people who remain', () => {
  it('fewer people, less overtime: the day costs what the remaining crew costs', () => {
    let s = applyMove(hire(shop(), 'bench'), { type: 'set-overtime', station: 'bench', days: 1 });
    expect(buildView(s).labor![0]!.overtimePerDay).toBe(900);
    s = letGo(s, at(s, 'bench')[0]!.id);
    expect(buildView(s).overtime).toEqual({ bench: 1 });
    expect(buildView(s).labor![0]!.overtimePerDay).toBe(450);
    s = week(s);
    expect(labor(s, 1).filter(e => String(e[2]).startsWith('Overtime'))).toEqual([['labor', -450, 'Overtime, Bench']]);
  });

  it('when the last person leaves a station its overtime switches off', () => {
    let s = applyMove(shop(), { type: 'set-overtime', station: 'mill', days: 2 });
    s = letGo(s, at(s, 'mill')[0]!.id);
    expect(buildView(s).overtime).toEqual({});
    expect(s.flow.events.at(-1)).toBe('Let Machinist 1 go from Mill: crew of 0, 0 h a week. Overtime at Mill is off: nobody works there.');
    s = week(s);
    expect(s.ledger.some(e => e.note === 'Overtime, Mill')).toBe(false);
    // It stays off for the next person; the player switches it on again if they want it.
    expect(buildView(hire(s, 'mill')).overtime).toEqual({});
  });
});

describe('the view', () => {
  it('lists people in the order they joined, with nothing the contract does not name', () => {
    let s = hire(hire(shop(), 'mill'), 'bench');
    const v = buildView(s);
    expect(v.people!.map(p => [p.id, p.station])).toEqual([['P1', 'bench'], ['P2', 'mill'], ['P3', 'mill'], ['P4', 'bench']]);
    for (const p of v.people!) {
      expect(Object.keys(p).sort()).toEqual(['id', 'name', 'role', 'shift', 'sinceTurn', 'station', 'wagePerTurn', 'yearsExperience']);
    }
    s = letGo(s, 'P1');
    expect(people(s).map(p => p.id)).toEqual(['P2', 'P3', 'P4']);
  });

  it('agrees with the crew count and the labor lines for every station', () => {
    let s = hire(hire(hire(hire(shop(), 'mill'), 'bench'), 'bench'), 'bench');
    s = letGo(letGo(s, 'P1'), 'P2');
    const v = buildView(s);
    for (const l of v.labor!) {
      const here = v.people!.filter(p => p.station === l.station);
      expect(here).toHaveLength(v.crew[l.station]!);
      expect(here.filter(p => p.shift === 'day')).toHaveLength(l.dayShift);
      expect(here.filter(p => p.shift === 'second')).toHaveLength(l.secondShift);
      expect(here.reduce((n, p) => n + p.wagePerTurn, 0)).toBe(l.wagesPerTurn);
    }
  });

  it('does not say who the next hire would be', () => {
    const text = JSON.stringify(buildView(createGame(optionA, 1)));
    for (const list of Object.values(optionAHirePool)) for (const p of list) expect(text).not.toContain(p.name);
  });
});

describe('replay with hiring and letting go', () => {
  const start = () => shiftShop([{ family: 'block', quantity: 90 }, { family: 'bracket', quantity: 150 }]);
  function play(seed: number, chunk: number): SimState {
    let s = createGame(optionA, seed);
    const reviews: ((x: SimState) => SimState)[] = [
      x => hire(hire(x, 'mill'), 'bench'),
      x => letGo(x, named(x, 'Marta Kowalczyk').id),
      x => hire(letGo(x, named(x, 'Luis Ferreira').id), 'mill'),
    ];
    for (const moves of reviews) {
      s = go(moves(s));
      while (s.phase === 'running') s = step(s, chunk);
    }
    return s;
  }

  it('same seed and moves give the same people, ledger and state at any clock speed', () => {
    const a = play(4, 168), b = play(4, 5);
    expect(people(a).map(p => [p.name, p.station, p.shift, p.wagePerTurn, p.sinceTurn])).toEqual([
      ['Dale Pruitt', 'bench', 'day', 1_500, 0], ['You', 'inspection', 'day', 0, 0],
      ['Rosa Delgado', 'mill', 'day', 1_700, 1], ['Ivan Kolar', 'mill', 'second', 2_040, 3],
    ]);
    expect(people(b)).toEqual(people(a));
    expect(b.ledger).toEqual(a.ledger);
    expect(hashState(b)).toBe(hashState(a));
  });

  it('replay(start, seed, moveLog) reproduces them exactly', () => {
    const live = play(4, 11);
    const again = replay(optionA, 4, live.moveLog, live.tick);
    expect(people(again)).toEqual(people(live));
    expect(hashState(again)).toBe(hashState(live));
    // A test shop with its own rules replays the same way.
    let t = hire(createGame(start(), 2, shiftRules()), 'mill');
    t = week(letGo(t, 'P2'));
    const back = replay(start(), 2, t.moveLog, t.tick, shiftRules());
    expect(people(back)).toEqual(people(t));
    expect(hashState(back)).toBe(hashState(t));
  });
});
