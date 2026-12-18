// What the Crew tab shows (Eric, Dec 18; issue #69): who works where, what they cost, and what
// letting a person go does. Everything here is read from the view. What a let-go would change is
// read from two views, the one now and the sim's own answer to the move (source.preview), so no
// rule about shifts, pay or overtime lives in this file. Runs in node; no DOM.
import type { OvertimeDays, Person, ShopView, Station, StationLabor, Usd } from '../shared/game';
import { usd } from './dom';
import { shortName } from './palette';
import { weeklyHours } from './quote-math';

/** One station that people work at, with the people on it, longest-serving first. */
export interface CrewGroup {
  station: Station;
  labor: StationLabor;
  people: Person[];
  /** Hours a week with this crew and its overtime, as the other screens show it. */
  hours: number;
  overtime: OvertimeDays;
}

/** The stations that need people, in the shop's order. Empty when the sim reports no people. */
export function crewGroups(view: ShopView): CrewGroup[] {
  if (!view.labor || !view.people) return [];
  const out: CrewGroup[] = [];
  for (const station of view.stations) {
    const labor = view.labor.find(l => l.station === station.id);
    if (!labor) continue;
    out.push({
      station,
      labor,
      people: view.people.filter(p => p.station === station.id),
      hours: weeklyHours(view, station),
      overtime: view.overtime?.[station.id] ?? 0,
    });
  }
  return out;
}

export interface CrewTotals {
  people: number;
  /** Everyone's weekly wage, any second shift premium included. */
  wages: Usd;
  /** Stations with weekend overtime on, and what each costs for a weekend it stays on. */
  overtime: { station: Station; days: OvertimeDays; perWeekend: Usd }[];
  overtimePerWeekend: Usd;
}

export function crewTotals(view: ShopView): CrewTotals {
  const groups = crewGroups(view);
  const overtime = groups.filter(g => g.overtime > 0).map(g => ({ station: g.station, days: g.overtime, perWeekend: g.labor.overtimePerDay * g.overtime }));
  return {
    people: groups.reduce((n, g) => n + g.people.length, 0),
    wages: groups.reduce((n, g) => n + g.people.reduce((m, p) => m + p.wagePerTurn, 0), 0),
    overtime,
    overtimePerWeekend: overtime.reduce((n, o) => n + o.perWeekend, 0),
  };
}

/** When a person joined, in words. */
export function sinceText(person: Person, view: ShopView): string {
  if (person.sinceTurn <= 0) return 'from the start';
  return person.sinceTurn === view.turn && view.phase === 'week-review' ? `week ${person.sinceTurn}, this review` : `week ${person.sinceTurn}`;
}

export function shiftText(shift: Person['shift']): string {
  return shift === 'second' ? 'second shift, from 16:00' : 'day shift';
}

/** What letting one person go changes, read off the view before and the sim's view after. */
export interface Leaving {
  person: Person;
  station: Station;
  hoursBefore: number;
  hoursAfter: number;
  wagesBefore: Usd;
  wagesAfter: Usd;
  /** People still here whose shift is different afterwards, as they are afterwards. */
  moved: Person[];
  /** True when the station's weekend overtime was on and is off afterwards. */
  overtimeOff: boolean;
  /** Cash afterwards less cash before. */
  cashChange: Usd;
}

export function leaving(before: ShopView, after: ShopView, id: string): Leaving | null {
  const person = before.people?.find(p => p.id === id);
  const station = person && before.stations.find(st => st.id === person.station);
  if (!person || !station) return null;
  const stationAfter = after.stations.find(st => st.id === station.id) ?? station;
  const wages = (v: ShopView): Usd => v.labor?.find(l => l.station === station.id)?.wagesPerTurn ?? 0;
  return {
    person,
    station,
    hoursBefore: weeklyHours(before, station),
    hoursAfter: weeklyHours(after, stationAfter),
    wagesBefore: wages(before),
    wagesAfter: wages(after),
    moved: (after.people ?? []).filter(p => {
      const was = before.people?.find(x => x.id === p.id);
      return was !== undefined && was.shift !== p.shift;
    }),
    overtimeOff: (before.overtime?.[station.id] ?? 0) > 0 && (after.overtime?.[station.id] ?? 0) === 0,
    cashChange: after.cash - before.cash,
  };
}

/** The facts of a let-go, one sentence each. What happens, never whether to do it. */
export function leavingFacts(l: Leaving): string[] {
  const name = shortName(l.station.name);
  const facts = [
    `${l.person.name} leaves now.`,
    `${name}: ${l.hoursBefore} h a week now, ${l.hoursAfter} h after.`,
    `${name} wages: ${usd(l.wagesBefore)} a week now, ${usd(l.wagesAfter)} after.`,
  ];
  for (const p of l.moved) facts.push(`${p.name} moves to the ${p.shift === 'day' ? 'day' : 'second'} shift at ${usd(p.wagePerTurn)} a week.`);
  if (l.overtimeOff) facts.push(`Weekend overtime at ${name} switches off.`);
  facts.push(l.cashChange === 0 ? 'Cash does not change: nothing already paid comes back.' : `Cash changes by ${usd(l.cashChange)}.`);
  return facts;
}
