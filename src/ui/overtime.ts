// The weekend overtime switch for one station (Eric, Dec 18; issue #59): off, Saturday, or Saturday
// and Sunday, with what one day costs beside it. Who is on the crew and what a day costs come from
// the view's labor; the switch only sends the set-overtime move. It says what overtime costs and
// never when to use it.
import type { OvertimeDays, ShopMove, ShopView, Station } from '../shared/game';
import { h, usd } from './dom';

type Submit = (m: ShopMove) => void;

const CHOICES: [OvertimeDays, string, string][] = [
  [0, 'Off', 'No weekend overtime'],
  [1, 'Sat', 'The crew works Saturday'],
  [2, 'Sat + Sun', 'The crew works Saturday and Sunday'],
];

/** Changes when the switch for a station has something new to show. */
export function overtimeKey(view: ShopView, id: string | null): string {
  const lab = view.labor?.find(l => l.station === id);
  return lab ? `${view.overtime?.[lab.station] ?? 0}|${lab.overtimePerDay}|${lab.dayShift + lab.secondShift}` : '';
}

/** The switch, or null for a station that needs nobody (a printer, a furnace) or a sim that reports no labor. */
export function overtimeSwitch(view: ShopView, st: Station, submit: Submit): HTMLElement | null {
  const lab = view.labor?.find(l => l.station === st.id);
  if (!lab) return null;
  const days = view.overtime?.[st.id] ?? 0;
  const crew = lab.dayShift + lab.secondShift;
  const cost = crew === 0
    ? 'Nobody works here.'
    : days === 0
      ? `One day costs ${usd(lab.overtimePerDay)}.`
      : `${usd(lab.overtimePerDay)} a day, ${usd(lab.overtimePerDay * days)} each weekend it stays on.`;
  return h('div', { class: 'otbox' },
    h('span', { class: 'otlabel', title: 'The station\u2019s weekday crew comes in on the weekend and works their own shift hours, paid one and a half times their rate. It stays on until it is switched off.' }, 'Weekend overtime'),
    h('span', { class: 'otchoices', role: 'group', 'aria-label': `Weekend overtime at ${st.name}` }, CHOICES.map(([d, label, tip]) =>
      h('button', {
        type: 'button', class: `mini wide otbtn${d === days ? ' on' : ''}`, title: tip, 'aria-pressed': d === days ? 'true' : 'false',
        disabled: crew === 0 && d > 0, onclick: () => { if (d !== days) submit({ type: 'set-overtime', station: st.id, days: d }); },
      }, label))),
    h('span', { class: 'small muted otcost' }, cost));
}
