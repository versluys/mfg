// The Crew tab on the real sim with Option A (issue #69): the roster, the totals, and what letting a
// person go changes, read from the sim's own answer to the move. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK, type ShopView } from '../shared/game';
import { crewGroups, crewTotals, leaving, leavingFacts, shiftText, sinceText } from './crew-model';
import { createSource, type GameSource } from './source';

const hire = (g: GameSource, station: string): void => { expect(g.submit({ type: 'hire-operator', station })).toBeNull(); };
const idOf = (v: ShopView, name: string): string => v.people!.find(p => p.name === name)!.id;
function week(g: GameSource): void {
  expect(g.submit({ type: 'end-turn' })).toBeNull();
  g.step(TICKS_PER_WEEK);
  expect(g.view().phase).toBe('week-review');
}
/** The facts of letting a named person go, from the view now and the sim's preview of the move. */
function facts(g: GameSource, name: string): string[] {
  const v = g.view();
  const after = g.preview({ type: 'let-go', person: idOf(v, name) });
  if (typeof after === 'string') throw new Error(after);
  return leavingFacts(leaving(v, after, idOf(v, name))!);
}

describe('the roster', () => {
  it('groups everyone by the station they work, in the shop\u2019s order, and leaves out stations that need nobody', () => {
    const g = createSource(1);
    const groups = crewGroups(g.view());
    expect(groups.map(x => [x.station.id, x.people.map(p => p.name), x.hours])).toEqual([
      ['bench', ['Dale Pruitt'], 40], ['mill', ['Marta Kowalczyk'], 40], ['inspection', ['You'], 15],
    ]);
    expect(groups.every(x => x.labor.station === x.station.id)).toBe(true);
  });

  it('lists a station\u2019s people longest-serving first, with the shift and wage the sim gives each', () => {
    const g = createSource(1);
    hire(g, 'bench'); hire(g, 'bench'); hire(g, 'mill');
    const [bench, mill] = crewGroups(g.view());
    expect(bench!.people.map(p => [p.name, p.shift, p.wagePerTurn])).toEqual([['Dale Pruitt', 'day', 1_500], ['Luis Ferreira', 'day', 1_500], ['Tanya Brooks', 'second', 1_800]]);
    expect(mill!.people.map(p => [p.name, p.shift, p.wagePerTurn])).toEqual([['Marta Kowalczyk', 'day', 1_700], ['Rosa Delgado', 'second', 2_040]]);
    expect([bench!.hours, mill!.hours]).toEqual([120, 80]);
  });

  it('a bought station is listed with nobody on it', () => {
    const g = createSource(1);
    const v = g.view();
    expect(g.submit({ type: 'buy-station', station: v.stations.find(st => st.id === 'mill')! })).toBeNull();
    const second = crewGroups(g.view()).find(x => x.station.id === 'mill-2')!;
    expect(second.people).toEqual([]);
    expect(second.labor.nextHire).toEqual({ shift: 'day', wagePerTurn: 1_700 });
  });

  it('says when each person joined', () => {
    const g = createSource(1);
    hire(g, 'mill');
    const rosa = g.view().people!.find(p => p.name === 'Rosa Delgado')!;
    expect(sinceText(g.view().people![0]!, g.view())).toBe('from the start');
    expect(sinceText(rosa, g.view())).toBe('week 1, this review');
    week(g);
    expect(sinceText(g.view().people!.find(p => p.id === rosa.id)!, g.view())).toBe('week 1');
    expect([shiftText('day'), shiftText('second')]).toEqual(['day shift', 'second shift, from 16:00']);
  });
});

describe('the totals', () => {
  it('count the people, add their wages, and name the stations with overtime on', () => {
    const g = createSource(1);
    expect(crewTotals(g.view())).toMatchObject({ people: 3, wages: 3_200, overtime: [], overtimePerWeekend: 0 });
    hire(g, 'mill');
    expect(g.submit({ type: 'set-overtime', station: 'mill', days: 2 })).toBeNull();
    const t = crewTotals(g.view());
    expect(t).toMatchObject({ people: 4, wages: 5_240, overtimePerWeekend: 2_244 });
    expect(t.overtime.map(o => [o.station.id, o.days, o.perWeekend])).toEqual([['mill', 2, 2_244]]);
    // The totals are the labor lines' own numbers, added up.
    expect(t.wages).toBe(g.view().labor!.reduce((n, l) => n + l.wagesPerTurn, 0));
  });
});

describe('what letting a person go changes', () => {
  it('previews the move without making it', () => {
    const g = createSource(1);
    const before = g.view();
    const after = g.preview({ type: 'let-go', person: idOf(before, 'Dale Pruitt') });
    expect(typeof after).toBe('object');
    expect((after as ShopView).people!.map(p => p.name)).toEqual(['Marta Kowalczyk', 'You']);
    expect(g.view()).toBe(before);
    expect(g.view().people!.map(p => p.name)).toEqual(['Dale Pruitt', 'Marta Kowalczyk', 'You']);
  });

  it('gives the sim\u2019s reason when the move would be refused', () => {
    const g = createSource(1);
    expect(g.preview({ type: 'let-go', person: idOf(g.view(), 'You') })).toMatch(/owner cannot be let go/);
    expect(g.submit({ type: 'end-turn' })).toBeNull();
    expect(g.preview({ type: 'let-go', person: idOf(g.view(), 'Dale Pruitt') })).toMatch(/only allowed in the week review/);
  });

  it('the only machinist: the mill has no hours and no wages after', () => {
    const g = createSource(1);
    expect(facts(g, 'Marta Kowalczyk')).toEqual([
      'Marta Kowalczyk leaves now.',
      '3-axis mill: 40 h a week now, 0 h after.',
      '3-axis mill wages: $1,700 a week now, $0 after.',
      'Cash does not change: nothing already paid comes back.',
    ]);
  });

  it('the first of two machinists: the second moves to the day shift at the day wage', () => {
    const g = createSource(1);
    hire(g, 'mill');
    expect(facts(g, 'Marta Kowalczyk')).toEqual([
      'Marta Kowalczyk leaves now.',
      '3-axis mill: 80 h a week now, 40 h after.',
      '3-axis mill wages: $3,740 a week now, $1,700 after.',
      'Rosa Delgado moves to the day shift at $1,700 a week.',
      'Cash does not change: nothing already paid comes back.',
    ]);
    // The second-shift machinist leaving moves nobody.
    expect(facts(g, 'Rosa Delgado')).toEqual([
      'Rosa Delgado leaves now.',
      '3-axis mill: 80 h a week now, 40 h after.',
      '3-axis mill wages: $3,740 a week now, $1,700 after.',
      'Cash does not change: nothing already paid comes back.',
    ]);
  });

  it('the last person at a station with overtime on: the overtime switches off', () => {
    const g = createSource(1);
    expect(g.submit({ type: 'set-overtime', station: 'bench', days: 1 })).toBeNull();
    const f = facts(g, 'Dale Pruitt');
    expect(f[1]).toBe('Technician bench: 48 h a week now, 0 h after.');
    expect(f).toContain('Weekend overtime at Technician bench switches off.');
  });

  it('what the page says is what happens when the move is made', () => {
    const g = createSource(1);
    hire(g, 'mill');
    const v = g.view();
    const l = leaving(v, g.preview({ type: 'let-go', person: idOf(v, 'Marta Kowalczyk') }) as ShopView, idOf(v, 'Marta Kowalczyk'))!;
    expect(g.submit({ type: 'let-go', person: l.person.id })).toBeNull();
    const now = crewGroups(g.view()).find(x => x.station.id === 'mill')!;
    expect(now.hours).toBe(l.hoursAfter);
    expect(now.labor.wagesPerTurn).toBe(l.wagesAfter);
    expect(now.people.map(p => [p.name, p.shift, p.wagePerTurn])).toEqual(l.moved.map(p => [p.name, p.shift, p.wagePerTurn]));
    expect(g.view().cash - v.cash).toBe(l.cashChange);
  });
});
