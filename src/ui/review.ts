// The week review: the clock stops at the end of each week. Three tabs: what happened (numbers, no
// advice), the quote desk (cost buildup from the shop's own hours, yield and queues, with the cash
// timing of the job; quotes are sent here and answered at once), and upgrades. The review also keeps
// the shop's quote log and lists what customers owe. Continue resumes the clock. On a phone the review fills the
// screen, the tabs span its width, a Floor button hides it to look at the shop, and wide tables
// stack one row per card (styles.css, .tbl.stack).
import type { LedgerKind, ShopMove, Station, ShopView } from '../shared/game';
import { cashTimeline } from './cash-timeline';
import { annotate, h, num, pct, stacked, term, usd } from './dom';
import { isCompact } from './layout';
import { crewText } from './load';
import { overtimeSwitch } from './overtime';
import { BN_TIP, EMPTY_BOOK, emptyBook } from './panels';
import { partsNoun, shortName } from './palette';
import { estimateQuote, weeklyHours } from './quote-math';
import { noteAnswers, owedRows, quoteRows, type QuoteAnswer } from './quotes';

type Submit = (m: ShopMove) => void;
export type ReviewTab = 'summary' | 'quote' | 'upgrades';

export interface ReviewState {
  tab: ReviewTab;
  offer: string | null;
  price: string;
  promise: string;
  /** The customer's answer to each quote the shop has sent, by job id. */
  answers: Record<string, QuoteAnswer>;
}

const KIND_LABEL: Record<LedgerKind, string> = {
  material: 'Material', station: 'Stations and rent', labor: 'Labor', outside: 'Outside processes',
  receipt: 'Customer payments', purchase: 'Equipment bought', hire: 'Hiring',
};

/** Width for the cash timeline: the review's full width on desktop, the screen width on a phone. */
function chartWidth(): number {
  return isCompact() ? Math.max(300, Math.min(1090, window.innerWidth - 28)) : 1090;
}

export function review(view: ShopView, rs: ReviewState, submit: Submit, onContinue: () => void, rerender: () => void, onHide: () => void): HTMLElement {
  noteAnswers(view, rs.answers);
  const tabs: [ReviewTab, string, string][] = [['summary', 'What happened', 's'], ['quote', 'Quote desk', 'q'], ['upgrades', 'Upgrades', 'u']];
  const tabBar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([id, label, key]) =>
    h('button', {
      type: 'button', role: 'tab', 'aria-selected': rs.tab === id ? 'true' : 'false', class: rs.tab === id ? 'tab on' : 'tab',
      title: `${label} (${key.toUpperCase()})`, onclick: () => { rs.tab = id; rerender(); },
    }, label, h('kbd', {}, key.toUpperCase()))));

  const body = rs.tab === 'summary' ? summary(view, rs) : rs.tab === 'quote' ? quoteDesk(view, rs, submit, rerender) : upgrades(view, submit);
  const title = view.tick === 0 ? 'Week 1, before the clock starts' : `End of week ${view.turn - 1}`;
  return h('div', { class: 'review', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', {},
      h('div', { class: 'reviewtitle' },
        h('h1', {}, title),
        h('span', { class: 'muted' }, `Day ${view.day}. Cash ${usd(view.cash)}.`)),
      tabBar,
      h('div', { class: 'reviewacts' },
        h('button', { type: 'button', class: 'close hidefloor', title: 'Hide the review and look at the floor. The clock stays stopped.', 'aria-label': 'Hide the review and show the floor', onclick: onHide }, 'Floor'),
        h('button', { type: 'button', class: 'primary', id: 'continue', title: 'Resume the clock (Enter)', onclick: onContinue }, 'Continue', h('kbd', {}, 'Enter')))),
    h('div', { class: 'reviewbody' }, body));
}

/** The shop's quote log as a table: every quote sent, or only those sent in one review. */
function quoteLog(view: ShopView, rs: ReviewState, turn?: number): HTMLElement | null {
  const rows = quoteRows(view, rs.answers, turn);
  if (rows.length === 0) return null;
  return stacked(h('table', { class: 'tbl stack quotelog' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Quote'), h('th', {}, 'Customer'), h('th', {}, 'Parts'), h('th', { class: 'num' }, 'Price each'), h('th', { class: 'num' }, 'Promised'), h('th', { class: 'num' }, 'Needed'), turn === undefined ? h('th', { class: 'num' }, 'Sent') : null, h('th', {}, 'Answer'))),
    h('tbody', {}, rows.map(r => {
      const fam = view.families.find(f => f.id === r.job.family);
      return h('tr', { class: r.won ? 'won' : 'lost' },
        h('td', { class: 'nowrap' }, r.job.id),
        h('td', {}, r.customer),
        h('td', {}, `${r.job.quantity} ${partsNoun(fam, r.job.quantity)}`),
        h('td', { class: 'num' }, usd(r.job.pricePerPart)),
        h('td', { class: 'num' }, `day ${r.job.promiseDay}`),
        h('td', { class: 'num' }, r.job.needDay === undefined ? '' : `day ${r.job.needDay}`),
        turn === undefined ? h('td', { class: 'num' }, `week ${r.turn}`) : null,
        h('td', { class: 'answer' }, h('strong', {}, r.won ? 'Won' : 'Lost'), r.won ? '' : `: ${r.why}`));
    }))));
}

/** What customers owe the shop: who, for which job, how much, and the day it is due. */
function owedTable(view: ShopView): HTMLElement {
  const rows = owedRows(view);
  if (rows.length === 0) return h('p', { class: 'muted' }, 'Nothing is owed to the shop.');
  return stacked(h('table', { class: 'tbl stack owed' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Customer'), h('th', {}, 'Job'), h('th', { class: 'num' }, 'Shipped'), h('th', { class: 'num' }, 'Amount'), h('th', { class: 'num', title: 'Customers pay 30 days after the job ships' }, 'Due'))),
    h('tbody', {}, rows.map(r => h('tr', {},
      h('td', {}, r.customer),
      h('td', { class: 'nowrap' }, r.job),
      h('td', { class: 'num' }, r.shippedDay === undefined ? '' : `day ${r.shippedDay}`),
      h('td', { class: 'num' }, usd(r.amount)),
      h('td', { class: 'num' }, `day ${r.dueDay}`, h('br'), h('span', { class: 'small muted' }, r.inDays > 0 ? `in ${r.inDays} d` : 'today'))))),
    h('tfoot', {}, h('tr', { class: 'total' }, h('td', { colspan: 3 }, 'Total owed'), h('td', { class: 'num' }, usd(rows.reduce((a, r) => a + r.amount, 0))), h('td', {})))));
}

function summary(view: ShopView, rs: ReviewState): HTMLElement {
  const last = view.turn - 1;
  const answered = quoteLog(view, rs, last);
  const byKind = new Map<LedgerKind, number>();
  for (const e of view.ledger.filter(x => x.turn === last)) byKind.set(e.kind, (byKind.get(e.kind) ?? 0) + e.amount);
  const net = [...byKind.values()].reduce((a, b) => a + b, 0);
  const hasForward = view.loads.some(l => l.forwardHours !== undefined);
  return h('div', { class: 'cols' },
    h('section', { class: 'col' },
      answered ? h('h2', {}, `Quotes sent at the week ${last} review`) : null,
      answered,
      h('h2', {}, view.tick === 0 ? 'Opening position' : 'What happened'),
      emptyBook(view) ? h('p', { class: 'emptybook' }, EMPTY_BOOK) : null,
      view.lastTurnEvents.length
        ? h('ul', { class: 'events' }, view.lastTurnEvents.map(e => h('li', {}, annotate(e))))
        : h('p', { class: 'muted' }, view.tick === 0
          ? `Cash ${usd(view.cash)}. ${view.jobs.length} jobs, ${view.offers.length} offers. The clock has not run yet.`
          : 'No events.')),
    h('section', { class: 'col' },
      h('h2', {}, view.tick === 0 ? 'Stations' : 'Stations last week'),
      stacked(h('table', { class: 'tbl stack' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Station'), h('th', { class: 'num' }, 'Crew'), h('th', { class: 'num' }, 'Hours a week'), h('th', { class: 'num', title: 'Share of last week\u2019s available hours spent working' }, 'Busy last week'), h('th', { class: 'num' }, 'Waiting now'), hasForward ? h('th', { class: 'num', title: 'Work that lots already released will bring back to this station later' }, 'Coming back') : null, h('th', { class: 'num', title: 'Waiting now, plus coming back when shown, divided by hours a week' }, 'Weeks of work'))),
        h('tbody', {}, view.stations.map(st => {
          const l = view.loads.find(x => x.station === st.id);
          const cap = weeklyHours(view, st);
          const ahead = l?.forwardHours ?? l?.queueHours ?? 0;
          const weeks = cap ? ahead / cap : 0;
          return h('tr', { class: view.bottleneck === st.id ? 'bn' : '' },
            h('td', { title: st.name }, annotate(shortName(st.name)), view.bottleneck === st.id ? h('span', { class: 'pill', title: BN_TIP }, 'Bottleneck') : null),
            h('td', { class: 'num' }, st.needsOperator ? crewText(view, st) : 'none needed'),
            h('td', { class: 'num' }, `${cap} h`),
            h('td', { class: 'num' }, pct(l?.utilization ?? 0)),
            h('td', { class: 'num' }, `${num(l?.queueHours ?? 0)} h`),
            hasForward ? h('td', { class: 'num' }, `${num(Math.max(0, (l?.forwardHours ?? 0) - (l?.queueHours ?? 0)))} h`) : null,
            h('td', { class: `num${weeks > 1 ? ' over' : ''}` }, num(weeks, 2)));
        })))),
      h('h2', {}, last > 0 ? `Cash in week ${last}` : 'Cash'),
      h('table', { class: 'tbl narrow' },
        h('tbody', {},
          [...byKind.entries()].map(([k, v]) => h('tr', {}, h('td', {}, KIND_LABEL[k]), h('td', { class: 'num' }, usd(v)))),
          h('tr', { class: 'total' }, h('td', {}, 'Net'), h('td', { class: 'num' }, usd(net))))),
      h('h2', {}, 'Owed to the shop'),
      owedTable(view),
      h('h2', {}, 'Customers'),
      h('table', { class: 'tbl narrow' }, h('tbody', {}, view.customers.map(c =>
        h('tr', {}, h('td', {}, c.name), h('td', { class: 'num', title: 'Share of recent deliveries on time with no reported escapes' }, `delivery score ${pct(c.deliveryScore)}`)))))));
}

function quoteDesk(view: ShopView, rs: ReviewState, submit: Submit, rerender: () => void): HTMLElement {
  if (!rs.offer || !view.offers.some(o => o.id === rs.offer)) rs.offer = view.offers[0]?.id ?? null;
  const offer = view.offers.find(o => o.id === rs.offer);
  const list = h('div', { class: 'offers', role: 'listbox', 'aria-label': 'Job offers' }, view.offers.length ? view.offers.map(o => {
    const fam = view.families.find(f => f.id === o.family);
    const cust = view.customers.find(c => c.id === o.customer);
    return h('button', {
      type: 'button', role: 'option', 'aria-selected': o.id === rs.offer ? 'true' : 'false', class: o.id === rs.offer ? 'offer on' : 'offer',
      onclick: () => { rs.offer = o.id; rs.price = ''; rs.promise = ''; rerender(); },
    },
    h('strong', {}, `${o.quantity} ${fam?.name.toLowerCase() ?? o.family}`), h('br'),
    h('span', { class: 'small' }, cust?.name ?? o.customer), h('br'),
    h('span', { class: 'small muted' }, `needed day ${o.needDay}, closes end of week ${o.expiresTurn}`));
  }) : h('p', { class: 'muted' }, 'No open offers this week.'));

  // Answers to the quotes sent in this review, in the sim's words, and the whole log below the desk.
  const now = quoteRows(view, rs.answers, view.turn);
  const answers = now.length
    ? h('div', { class: 'span answers', role: 'status' }, now.map(r => h('p', { class: r.won ? 'won' : 'lost' }, h('strong', {}, r.won ? 'Won. ' : 'Lost. '), rs.answers[r.job.id]?.text ?? '')))
    : null;
  const logTable = quoteLog(view, rs);
  const log = logTable ? h('div', { class: 'span' }, h('h2', {}, 'Quotes sent'), logTable) : null;

  if (!offer) return h('div', { class: 'quote' }, answers, list, h('div', {}), log, h('div', { class: 'span' }, cashTimeline(view, chartWidth(), 200)));
  const est = estimateQuote(view, offer.family, offer.quantity);
  if (!est) return h('div', { class: 'quote' }, answers, list, h('div', {}), log);

  const table = stacked(h('table', { class: 'tbl buildup stack' },
    h('thead', {}, h('tr', {},
      h('th', {}, 'Step'), h('th', {}, 'Station'), h('th', { class: 'num', title: 'Expected parts reaching this step after earlier scrap' }, 'Parts in'),
      h('th', { class: 'num' }, 'Hours'), h('th', { class: 'num', title: 'The station\u2019s weekly cost and its people\u2019s wages, divided by its weekly hours' }, '$ per h'), h('th', { class: 'num' }, 'Cost'),
      h('th', { class: 'num', title: 'Days behind today\u2019s queue at this station' }, 'Wait d'), h('th', { class: 'num', title: 'Days of this station\u2019s hours the job uses' }, 'Work d'),
      h('th', { class: 'num', title: 'Defect rate at light load with no recent setup. The sim raises it with load and changeovers.' }, 'Base defect'))),
    h('tbody', {}, est.steps.map(st => h('tr', { class: view.bottleneck === st.station?.id ? 'bn' : '' },
      h('td', {}, `${st.index + 1}. ${st.step.label ?? st.step.process}`),
      h('td', {}, st.station ? annotate(st.station.name) : 'none'),
      h('td', { class: 'num' }, num(st.partsIn)),
      h('td', { class: 'num' }, num(st.hours + st.reworkHours), st.reworkHours ? h('span', { class: 'small muted', title: 'Includes expected rework hours' }, ` (${num(st.reworkHours)} rework)`) : null),
      h('td', { class: 'num' }, usd(st.rate)),
      h('td', { class: 'num' }, usd(st.cost)),
      h('td', { class: `num${st.waitDays > 7 ? ' over' : ''}` }, num(st.waitDays)),
      h('td', { class: 'num' }, num(st.workDays + st.outsideDays)),
      h('td', { class: 'num' }, st.step.baseDefectRate ? `${pct(st.step.baseDefectRate)} ${st.step.onDefect}` : '')))),
    h('tfoot', {},
      h('tr', {}, h('td', { colspan: 5 }, `Material: ${est.startQty} parts started for ${est.quantity} good (expected yield ${pct(est.yieldShare)}) at ${usd(est.family.materialCostPerPart)}`), h('td', { class: 'num' }, usd(est.materialCost)), h('td', { colspan: 3 })),
      h('tr', { class: 'total' }, h('td', { colspan: 5 }, 'Total cost'), h('td', { class: 'num' }, usd(est.totalCost)),
        h('td', { colspan: 3, class: 'num' }, `${usd(est.costPerGoodPart)} per good part`)),
      h('tr', {}, h('td', { colspan: 9 }, `Estimated ship day if released today: day ${est.shipDay} (needed day ${offer.needDay}). Waits use today\u2019s queues.`)))));

  const result = h('div', { class: 'result' });
  const priceIn = h('input', { type: 'number', min: 0, step: 1, value: rs.price, id: 'qprice', 'aria-label': 'Price per part in dollars' });
  const promiseIn = h('input', { type: 'number', min: view.day, step: 1, value: rs.promise, id: 'qpromise', 'aria-label': 'Promise day' });
  const send = h('button', { type: 'button', class: 'primary', disabled: true }, 'Send quote');
  const timelineBox = h('div', { class: 'span' });

  const refresh = () => {
    rs.price = priceIn.value; rs.promise = promiseIn.value;
    const price = Number(priceIn.value), promise = Number(promiseIn.value);
    const ok = priceIn.value !== '' && promiseIn.value !== '' && price > 0 && Number.isInteger(promise) && promise >= view.day;
    send.disabled = !ok;
    result.replaceChildren();
    if (priceIn.value !== '' && price > 0) {
      const revenue = price * offer.quantity, margin = revenue - est.totalCost;
      result.append(h('p', {}, `Revenue ${usd(revenue)}. Margin ${usd(margin)} (${est.totalCost > 0 ? Math.round((margin / revenue) * 100) : 0}% of price).`));
    }
    if (promiseIn.value !== '') {
      const vsNeed = promise - offer.needDay, vsShip = promise - est.shipDay;
      result.append(h('p', {}, `Promise day ${promise}: ${dayDiff(vsNeed)} the need date, ${dayDiff(vsShip)} the estimated ship day.`));
    }
    const overlay = ok ? { label: 'This job if won', outNow: est.materialCost, inAmount: price * offer.quantity, inDay: promise + 30 } : undefined;
    timelineBox.replaceChildren(cashTimeline(view, chartWidth(), 200, overlay));
  };
  priceIn.addEventListener('input', refresh);
  promiseIn.addEventListener('input', refresh);
  send.addEventListener('click', () => {
    submit({ type: 'quote', offer: offer.id, pricePerPart: Number(priceIn.value), promiseDay: Number(promiseIn.value) });
    rs.price = ''; rs.promise = ''; rs.offer = null;
    rerender();
  });
  refresh();

  return h('div', { class: 'quote' },
    answers,
    list,
    h('div', {},
      table,
      h('div', { class: 'quoteform' },
        h('label', {}, 'Price per part $ ', priceIn),
        h('label', {}, 'Promise day ', promiseIn),
        send),
      result,
      h('p', { class: 'small muted' }, view.labor
        ? 'Rates are each station\u2019s weekly cost and its people\u2019s wages over its weekly hours. '
        : 'Rates are each station\u2019s weekly cost over its weekly hours. Wages are not in this cost. ',
        `Overhead (${usd(view.overheadPerTurn)} a week) is not in this cost. `,
        'Material is paid on release; the customer pays ', term('net-30'), ' after delivery. A quote is answered at once and an offer takes one quote.')),
    log,
    timelineBox);
}

function dayDiff(d: number): string {
  return d === 0 ? 'on' : d > 0 ? `${d} days after` : `${-d} days before`;
}

function upgrades(view: ShopView, submit: Submit): HTMLElement {
  const seen = new Set<string>();
  const buyable: Station[] = [];
  for (const st of view.stations) {
    if (st.purchasePrice === undefined || seen.has(st.process)) continue;
    seen.add(st.process);
    buyable.push(st);
  }
  return h('div', { class: 'cols' },
    h('section', { class: 'col' },
      h('h2', {}, 'Buy a station'),
      stacked(h('table', { class: 'tbl stack' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Station'), h('th', { class: 'num' }, 'Price now'), h('th', { class: 'num' }, 'Each week'), h('th', { class: 'num' }, 'Hours a week'), h('th', {}))),
        h('tbody', {}, buyable.map(st => {
          const price = st.purchasePrice ?? 0;
          return h('tr', {},
            h('td', {}, annotate(st.name)),
            h('td', { class: 'num' }, usd(price)),
            h('td', { class: 'num' }, usd(st.costPerTurn)),
            h('td', { class: 'num' }, st.needsOperator ? `${st.hoursPerTurn} h per person` : `${st.hoursPerTurn} h`),
            h('td', {}, h('button', { type: 'button', class: 'mini wide', disabled: price > view.cash, onclick: () => submit({ type: 'buy-station', station: st }) }, 'Buy')));
        }))))),
    h('section', { class: 'col' },
      h('h2', {}, 'Hire a person for a station'),
      stacked(h('table', { class: 'tbl stack' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Station'), h('th', { class: 'num' }, 'Crew now'), h('th', { class: 'num' }, 'Hours a week now'),
          h('th', { class: 'num', title: 'The shift the next person would work. A station has room for a set number of people at once; a person beyond that works the second shift, weekdays from 16:00, for more pay.' }, 'Next person works'),
          h('th', { class: 'num', title: 'Paid every week. The first week is paid at hiring.' }, 'Wage a week'), h('th', {}))),
        h('tbody', {}, view.stations.filter(st => st.needsOperator && st.cycleHours === undefined).map(st => {
          const lab = view.labor?.find(l => l.station === st.id);
          const next = lab?.nextHire;
          const full = lab !== undefined && next === undefined;
          return h('tr', {},
            h('td', { title: st.name }, annotate(shortName(st.name))),
            h('td', { class: 'num' }, crewText(view, st)),
            h('td', { class: 'num' }, `${weeklyHours(view, st)} h`),
            h('td', { class: 'num' }, full ? 'no room, both shifts full' : next ? (next.shift === 'second' ? 'second shift, from 16:00' : 'day shift') : ''),
            h('td', { class: 'num' }, next ? usd(next.wagePerTurn) : ''),
            h('td', {}, h('button', { type: 'button', class: 'mini wide', disabled: full, 'aria-label': `Hire a person for ${st.name}`, onclick: () => submit({ type: 'hire-operator', station: st.id }) }, 'Hire')));
        })))),
      h('p', { class: 'small muted' }, `Cash now ${usd(view.cash)}. Each person adds the station\u2019s base hours on their own shift.`),
      view.labor ? h('h2', {}, 'Weekend overtime') : null,
      view.labor ? h('div', { class: 'otlist' }, view.stations.map(st => {
        const box = overtimeSwitch(view, st, submit);
        return box ? h('div', { class: 'otrow' }, h('strong', {}, annotate(shortName(st.name))), box) : null;
      })) : null));
}
