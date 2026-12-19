// A hired inspector works 40 hours on days and the owner steps off to sell (Eric, Dec 19: "I would
// expect them to (a) work 40 hours and (b) replace me on day shift so I could go sell", and on how
// much the owner can then sell, "Cap at 15"; issue #100). On the real starting shop, where the
// owner inspects 15 h a week.
import { describe, expect, it } from 'vitest';
import { optionA } from '../../src/data/index';
import type { ShopMove } from '../../src/shared/game';
import { MoveError, applyMove, buildView, createGame, hashState, replay, runToReview, weeklyCapacity, type SimState } from '../../src/sim/index';
import { boardRules, boardShop } from './fixture';

const go = (s: SimState): SimState => applyMove(s, { type: 'end-turn' });
const hire = (s: SimState, station = 'inspection'): SimState => applyMove(s, { type: 'hire-operator', station });
const insp = (s: SimState) => s.stations.find(st => st.id === 'inspection')!;
const who = (s: SimState) => buildView(s).people!.filter(p => p.station === 'inspection').map(p => [p.role, p.shift, p.wagePerTurn, p.off === true]);
const refused = (s: SimState, move: ShopMove, why: RegExp): void => {
  const before = hashState(s);
  expect(() => applyMove(s, move)).toThrow(MoveError);
  expect(() => applyMove(s, move)).toThrow(why);
  expect(hashState(s)).toBe(before);
};
const start = (): SimState => createGame(optionA, 1);

describe('before anyone is hired', () => {
  it('the owner inspects 15 h a week on days and can sell up to those hours', () => {
    const s = start();
    expect(insp(s)).toMatchObject({ hoursPerTurn: 15, hiredHoursPerTurn: 40 });
    expect(who(s)).toEqual([['Owner', 'day', 0, false]]);
    expect(buildView(s).selling).toMatchObject({ station: 'inspection', maxHours: 15 });
    expect(s.office.ownerOff).toBeUndefined();
  });
});

describe('hiring an inspector', () => {
  it('the hire takes the day shift at the day wage, works 40 h, and the owner steps off', () => {
    const before = start();
    const s = hire(before);
    expect(insp(s).hoursPerTurn).toBe(40);
    expect(s.crew.inspection).toBe(1);
    expect(who(s)).toEqual([['Owner', 'day', 0, true], ['Inspector', 'day', 1_600, false]]);
    expect(before.cash - s.cash).toBe(1_600);
    expect(weeklyCapacity(s, insp(s))).toBe(40);
    const name = buildView(s).people!.find(p => p.role === 'Inspector')!.name;
    expect(s.flow.events.at(-1)).toBe(`Hired ${name} for ${insp(s).name}: crew of 1, 40 h a week. $1,600 a week; this week's wage is paid now. ${name} takes the day shift and the owner steps off ${insp(s).name}: the owner's 15 h a week no longer come out of it.`);
  });

  it('the station then works eight hours a day: 40 h in the week', () => {
    const s = runToReview(go(hire(start())));
    expect(s.flow.lastAvailable.inspection).toBe(40);
    // One week's wage was paid on hiring and none is owed twice.
    expect(s.ledger.filter(e => /Inspector|inspection/i.test(e.note ?? '') && e.kind === 'hire').map(e => e.amount)).toEqual([-1_600]);
  });

  it('the owner can still sell up to 15 h, and selling takes nothing from inspection', () => {
    let s = hire(start());
    expect(buildView(s).selling).toMatchObject({ station: null, maxHours: 15, hoursPerWeek: 0 });
    s = applyMove(s, { type: 'set-selling', hours: 15 });
    expect(s.flow.events.at(-1)).toBe('The owner will sell 15 h a week.');
    expect(weeklyCapacity(s, insp(s))).toBe(40);
    refused(s, { type: 'set-selling', hours: 16 }, /The owner has 15 h a week\. Selling cannot take more than that\./);
    const after = runToReview(go(s));
    expect(after.flow.lastAvailable.inspection).toBe(40);
    // 15 h of selling raised reach as it would have before: 0.25 + 15 x 0.04 x 0.75.
    expect(buildView(after).selling!.reach).toBe(0.7);
  });

  it('selling hours set before the hire stay, and stop coming out of inspection', () => {
    let s = applyMove(start(), { type: 'set-selling', hours: 5 });
    expect(weeklyCapacity(s, insp(s))).toBe(10);
    s = hire(s);
    expect(buildView(s).selling).toMatchObject({ station: null, hoursPerWeek: 5, maxHours: 15 });
    expect(weeklyCapacity(s, insp(s))).toBe(40);
  });

  it('a second inspector takes the second shift with the premium, and there is no room for a third', () => {
    const s = hire(hire(start()));
    expect(who(s)).toEqual([['Owner', 'day', 0, true], ['Inspector', 'day', 1_600, false], ['Inspector', 'second', 1_920, false]]);
    expect(s.crew.inspection).toBe(2);
    expect(weeklyCapacity(s, insp(s))).toBe(80);
    refused(s, { type: 'hire-operator', station: 'inspection' }, /no room for another/);
  });
});

describe('letting the inspector go', () => {
  it('the owner steps back on at 15 h when the last hired inspector leaves', () => {
    let s = hire(hire(start()));
    const [first, second] = buildView(s).people!.filter(p => p.role === 'Inspector');
    s = applyMove(s, { type: 'let-go', person: second!.id });
    expect(who(s)).toEqual([['Owner', 'day', 0, true], ['Inspector', 'day', 1_600, false]]);
    expect(insp(s).hoursPerTurn).toBe(40);
    s = applyMove(s, { type: 'let-go', person: first!.id });
    expect(who(s)).toEqual([['Owner', 'day', 0, false]]);
    expect(insp(s).hoursPerTurn).toBe(15);
    expect(s.crew.inspection).toBe(1);
    expect(s.office.ownerOff).toBeUndefined();
    expect(buildView(s).selling).toMatchObject({ station: 'inspection', maxHours: 15 });
    expect(s.flow.events.at(-1)).toMatch(/ The owner is back at .*, 15 h a week\.$/);
    expect(runToReview(go(s)).flow.lastAvailable.inspection).toBe(15);
  });

  it('the owner cannot be let go, on the station or off it', () => {
    const s = hire(start());
    const owner = buildView(s).people!.find(p => p.owner)!;
    expect(owner.off).toBe(true);
    refused(s, { type: 'let-go', person: owner.id }, /The owner cannot be let go/);
  });

  it('back on the station, selling comes out of the owner\u2019s hours there again', () => {
    let s = applyMove(hire(start()), { type: 'set-selling', hours: 5 });
    s = applyMove(s, { type: 'let-go', person: buildView(s).people!.find(p => p.role === 'Inspector')!.id });
    expect(weeklyCapacity(s, insp(s))).toBe(10);
  });
});

describe('everything else is as it was', () => {
  it('a station with no hired hours keeps the old rule: the hire joins the owner', () => {
    // The test board shop's owner works the bench full time and the scenario gives no hired hours.
    const s = createGame(boardShop(), 1, boardRules());
    expect(s.stations[0]!.hiredHoursPerTurn).toBeUndefined();
    expect(buildView(s).selling).toMatchObject({ station: 'bench', maxHours: 40 });
  });

  it('hiring anywhere else does not move the owner', () => {
    const s = hire(start(), 'mill');
    expect(s.office.ownerOff).toBeUndefined();
    expect(insp(s).hoursPerTurn).toBe(15);
  });

  it('a game with a hire and a let-go replays to the same state', () => {
    let s = hire(applyMove(start(), { type: 'set-selling', hours: 6 }));
    s = runToReview(go(s));
    s = applyMove(s, { type: 'let-go', person: buildView(s).people!.find(p => p.role === 'Inspector')!.id });
    s = runToReview(go(s));
    expect(hashState(replay(optionA, 1, s.moveLog, s.tick))).toBe(hashState(s));
  });
});
