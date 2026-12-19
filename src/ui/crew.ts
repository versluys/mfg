// The Crew tab of the week review (Eric, Dec 18: "a crew page that shows me who I have where, and
// allows me to let people go as needed"; issue #69). A roster for each station that needs people,
// with hiring and the weekend overtime switch beside it, so everything about people is on one page.
// Letting someone go asks once and says what will change, in the sim's own numbers. The page says
// what a person costs and never whether to keep them.
import type { ShopMove, ShopView } from '../shared/game';
import { crewGroups, crewTotals, leaving, leavingFacts, shiftText, sinceText, type CrewGroup } from './crew-model';
import { annotate, h, stacked, usd } from './dom';
import { crewText } from './load';
import { overtimeSwitch } from './overtime';
import { shortName } from './palette';

type Submit = (m: ShopMove) => void;
type Preview = (m: ShopMove) => ShopView | string;

/** What the tab remembers between redraws: the person the player has asked to let go, not yet confirmed. */
export interface CrewTabState {
  letGo: string | null;
}

function confirmRow(view: ShopView, ts: CrewTabState, id: string, submit: Submit, preview: Preview, rerender: () => void): HTMLElement {
  const after = preview({ type: 'let-go', person: id });
  const facts = typeof after === 'string' ? null : leaving(view, after, id);
  const keep = h('button', { type: 'button', class: 'mini wide', id: 'keep', onclick: () => { ts.letGo = null; rerender(); } }, facts ? 'Keep' : 'Close');
  const body = facts
    ? [
        h('ul', { class: 'leavefacts' }, leavingFacts(facts).map(f => h('li', {}, f))),
        h('div', { class: 'confirmacts' },
          h('button', { type: 'button', class: 'mini wide danger', id: 'confirm-letgo', onclick: () => { ts.letGo = null; submit({ type: 'let-go', person: id }); } }, `Let ${facts.person.name} go`),
          keep),
      ]
    : [h('p', {}, typeof after === 'string' ? after : 'That person is not on the payroll.'), h('div', { class: 'confirmacts' }, keep)];
  return h('tr', { class: 'confirmrow' }, h('td', { colspan: '7', class: 'confirmcell', role: 'alert' }, ...body));
}

function roster(view: ShopView, g: CrewGroup, ts: CrewTabState, submit: Submit, preview: Preview, rerender: () => void): HTMLElement {
  if (g.people.length === 0) return h('p', { class: 'muted' }, 'Nobody works here.');
  return stacked(h('table', { class: 'tbl stack crewtbl' },
    h('thead', {}, h('tr', {},
      h('th', {}, 'Name'), h('th', {}, 'Role'),
      h('th', { title: 'The longest-serving people at a station hold its day shift. The second shift works weekdays from 16:00 for more pay.' }, 'Shift'),
      h('th', { class: 'num', title: 'Years in the trade.' }, 'Years'),
      h('th', { class: 'num', title: 'Paid at the end of every week, any second shift pay included.' }, 'Wage a week'),
      h('th', {}, 'Here since'), h('th', {}))),
    h('tbody', {}, g.people.flatMap(p => {
      const asking = ts.letGo === p.id;
      const row = h('tr', { class: asking ? 'asking' : '' },
        h('td', {}, p.name),
        h('td', {}, p.role),
        h('td', {}, p.off ? 'off the station' : p.shift === 'second' ? 'second, from 16:00' : 'day'),
        h('td', { class: 'num' }, p.owner ? '' : String(p.yearsExperience)),
        h('td', { class: 'num' }, usd(p.wagePerTurn)),
        h('td', {}, sinceText(p, view)),
        h('td', { class: 'act' }, p.owner
          ? h('span', { class: 'small muted' }, 'owner')
          : h('button', {
              type: 'button', class: 'mini wide', id: `letgo-${p.id}`, disabled: asking, 'aria-label': `Let ${p.name} go`,
              onclick: () => { ts.letGo = p.id; rerender(); },
            }, 'Let go')));
      return asking ? [row, confirmRow(view, ts, p.id, submit, preview, rerender)] : [row];
    }))));
}

/** Stations with no people of their own that this station's people also run (the bandsaw). */
function alsoRuns(view: ShopView, g: CrewGroup): HTMLElement | null {
  const others = view.stations.filter(st => st.crewFrom === g.station.id);
  if (others.length === 0) return null;
  return h('p', { class: 'small muted alsoruns' }, `These people also run the ${others.map(st => shortName(st.name).toLowerCase()).join(' and the ')}. An hour there is an hour not here.`);
}

function hireLine(g: CrewGroup, submit: Submit): HTMLElement {
  const next = g.labor.nextHire;
  // At the station the owner works part time, the first hire takes the owner's place on days (issue #100).
  const replaces = g.station.hiredHoursPerTurn !== undefined && g.people.some(p => p.owner && !p.off);
  const text = next
    ? `Next person: ${shiftText(next.shift)}, ${usd(next.wagePerTurn)} a week${replaces ? `, ${g.station.hiredHoursPerTurn} h a week in the owner\u2019s place. The owner steps off the station` : ''}. The first week is paid at hiring.`
    : 'No room for another person: both shifts are full.';
  return h('div', { class: 'hireline' },
    h('button', { type: 'button', class: 'mini wide', id: `hire-${g.station.id}`, disabled: !next, 'aria-label': `Hire a person for ${g.station.name}`, onclick: () => submit({ type: 'hire-operator', station: g.station.id }) }, 'Hire'),
    h('span', { class: 'small' }, text));
}

export function crewTab(view: ShopView, ts: CrewTabState, submit: Submit, preview: Preview, rerender: () => void): HTMLElement {
  const groups = crewGroups(view);
  if (groups.length === 0) return h('p', { class: 'muted' }, 'This shop reports nobody by name.');
  // A person asked about and since gone (let go, or a new game) is no longer a question.
  if (ts.letGo && !view.people?.some(p => p.id === ts.letGo)) ts.letGo = null;
  const t = crewTotals(view);
  const ot = t.overtime.length
    ? `Weekend overtime on at ${t.overtime.map(o => shortName(o.station.name)).join(', ')}: ${usd(t.overtimePerWeekend)} each weekend it stays on.`
    : 'No weekend overtime on.';
  return h('div', { class: 'crew' },
    h('p', { class: 'crewtotals' },
      h('strong', {}, `${t.people} ${t.people === 1 ? 'person' : 'people'}.`), ` Wages ${usd(t.wages)} a week. ${ot} Cash now ${usd(view.cash)}.`),
    h('div', { class: 'crewgrid' }, groups.map(g =>
      h('section', { class: 'crewst', 'data-station': g.station.id },
        h('h2', { title: g.station.name }, annotate(shortName(g.station.name)),
          h('span', { class: 'small muted crewsum' }, `${crewText(view, g.station)}, ${g.hours} h a week`)),
        roster(view, g, ts, submit, preview, rerender),
        alsoRuns(view, g),
        hireLine(g, submit),
        overtimeSwitch(view, g.station, submit)))));
}
