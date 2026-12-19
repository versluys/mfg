// The Board tab of the week review (Eric, Dec 18: "How do I increase demand, find new customers";
// design 5.2, 5.3 and 5.7; issue #91). Requests from buyers who do not know the shop yet, the shop's
// sealed bids, awards with both bids in the rule's three parts, the other shops, and the owner's
// selling hours with the reach they buy. Every evaluated price on this page is the sim's own. The
// page states what a bid is and what happened to it, never what to bid.
import type { EvaluatedBid, ShopMove, ShopView } from '../shared/game';
import { OUTCOME_LABEL, addedLoad, awardRows, barParts, processName, requestRows, sellingFacts, type AwardRow, type RequestRow } from './board-model';
import { buildupTable } from './buildup';
import { h, num, pct, usd } from './dom';
import { laneModel, weeksText } from './load';
import { estimateQuote } from './quote-math';

type Submit = (m: ShopMove) => void;
/** A bid as the buyer will price it today, from the sim. Null when the request is not open. */
export type PriceBid = (request: string, pricePerPart: number, promiseDay: number) => EvaluatedBid | null;

/** What the tab remembers between redraws: the request being bid on and what is typed in its form. */
export interface BoardTabState {
  request: string | null;
  price: string;
  promise: string;
}

const TIP = {
  reach: 'Reach: the share of the region\u2019s buyers who know the shop. The shop sees a buyer\u2019s requests once its reach covers that buyer.',
  record: 'The shop\u2019s delivery record: the share of its last 10 jobs, for any customer, shipped by the promise, in full, with no defect reported. Buyers price bids with it.',
  evaluated: 'Evaluated price: the bid, plus the buyer\u2019s cost of each day promised past its need date, plus a risk markup of half the bid times the share of jobs the bidder does not deliver well. The lowest evaluated price wins.',
  bid: 'The bid: price per part times quantity.',
  late: 'Days promised past the need date, times what a late day costs the buyer.',
  risk: 'Risk markup: the bid times 0.5 times (1 minus the bidder\u2019s delivery record).',
  sealed: 'Bids are sealed. Nobody sees another shop\u2019s bid until the award.',
};

/** An evaluated price as one bar in three parts, with the total at its end. All bars of one award share a scale. */
function priceBar(who: string, e: EvaluatedBid, scale: number, cls = ''): HTMLElement {
  const parts = barParts(e, scale);
  const said = `${who}: bid ${usd(e.bid)}, ${e.daysLate} d late ${usd(e.delayCost)}, risk ${usd(e.riskMarkup)} at a record of ${pct(e.deliveryScore)}, evaluated ${usd(e.evaluated)}`;
  return h('div', { class: `pbar ${cls}`.trim(), role: 'img', 'aria-label': said, title: said },
    h('span', { class: 'pwho' }, who),
    h('span', { class: 'ptrack' }, parts.filter(p => p.amount > 0).map(p => h('span', { class: `pseg ${p.key}`, style: `width:${(p.share * 100).toFixed(2)}%` }))),
    h('span', { class: 'ptotal' }, usd(e.evaluated)));
}

/** The three parts in words and numbers, under a bar. */
function partsLine(e: EvaluatedBid): HTMLElement {
  return h('div', { class: 'plegend' },
    h('span', { class: 'pkey bid', title: TIP.bid }, `Bid ${usd(e.bid)}`),
    h('span', { class: 'pkey late', title: TIP.late }, `Late ${e.daysLate} d ${usd(e.delayCost)}`),
    h('span', { class: 'pkey risk', title: TIP.risk }, `Risk ${usd(e.riskMarkup)}`),
    h('span', { class: 'pkey sum', title: TIP.evaluated }, `= ${usd(e.evaluated)}`));
}

function topStrip(view: ShopView, submit: Submit): HTMLElement | null {
  const sell = sellingFacts(view);
  if (!sell) return null;
  const set = (hours: number) => submit({ type: 'set-selling', hours });
  // The work standing at the owner's station against the hours selling leaves it (issue #97).
  const ownerSt = view.stations.find(x => x.id === view.selling?.station);
  const lane = ownerSt ? laneModel(view, ownerSt) : null;
  const backlog = lane ? { text: `${num(lane.queue + lane.back)} h of work there: ${weeksText(lane.weeks)}`, over: lane.weeks === null || lane.weeks > 1 } : null;
  const reachPct = Math.round(sell.reach * 100);
  return h('div', { class: 'boardtop' },
    h('div', { class: 'gauge', title: TIP.reach },
      h('span', { class: 'glabel' }, 'Reach'),
      h('span', { class: 'meter', role: 'meter', 'aria-label': 'Reach', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': reachPct }, h('span', { style: `width:${reachPct}%` })),
      h('strong', { id: 'reach' }, `${reachPct}%`)),
    h('div', { class: 'gauge selling' },
      h('span', { class: 'glabel' }, 'Owner sells'),
      h('span', { class: 'stepper' },
        h('button', { type: 'button', class: 'mini step', id: 'sell-less', 'aria-label': 'One hour less selling a week', disabled: sell.hours <= 0, onclick: () => set(sell.hours - 1) }, '\u2212'),
        h('strong', { id: 'sell-hours' }, `${sell.hours} h`),
        h('button', { type: 'button', class: 'mini step', id: 'sell-more', 'aria-label': 'One hour more selling a week', disabled: sell.hours >= sell.max, onclick: () => set(sell.hours + 1) }, '+')),
      sell.station ? h('span', { class: 'small muted', id: 'sell-left' }, `${sell.left} h a week left at ${sell.station}`) : null,
      backlog ? h('span', { class: `small ${backlog.over ? 'over' : 'muted'}`, id: 'sell-backlog' }, backlog.text) : null),
    h('div', { class: 'gauge', title: TIP.record },
      h('span', { class: 'glabel' }, 'Shop record'),
      h('strong', { id: 'shop-record' }, pct(view.deliveryScore ?? 0))));
}

function requestCard(row: RequestRow, on: boolean, pick: () => void): HTMLElement {
  const r = row.request;
  return h('button', { type: 'button', role: 'option', 'aria-selected': on ? 'true' : 'false', class: on ? 'offer rfq on' : 'offer rfq', 'data-request': r.id, onclick: pick },
    h('strong', {}, row.parts),
    row.bid ? h('span', { class: 'tag bidin' }, `bid ${usd(row.bid.pricePerPart)}`) : null,
    row.lastCall ? h('span', { class: 'tag last', title: 'The award is made at the end of the coming week. This is the last review to bid or change a bid.' }, 'last call') : null,
    h('br'),
    h('span', { class: 'small' }, row.customer), h('br'),
    h('span', { class: 'small muted' }, `need day ${r.needDay} \u00b7 late day ${usd(r.dailyCostOfDelay)} \u00b7 award end of week ${r.closingTurn - 1}`));
}

function bidPanel(view: ShopView, row: RequestRow, ts: BoardTabState, submit: Submit, priceBid: PriceBid, rerender: () => void): HTMLElement {
  const r = row.request;
  const est = estimateQuote(view, r.family, r.quantity);
  const added = est ? addedLoad(view, est) : null;
  const priceIn = h('input', { type: 'number', min: 0, step: 1, value: ts.price, id: 'bprice', 'aria-label': 'Bid price per part in dollars' });
  const promiseIn = h('input', { type: 'number', min: view.day, step: 1, value: ts.promise, id: 'bpromise', 'aria-label': 'Promise day' });
  const send = h('button', { type: 'button', class: 'primary', id: 'bsend', disabled: true }, row.bid ? 'Change bid' : 'Bid');
  const result = h('div', { class: 'result', id: 'bidpriced', 'aria-live': 'polite' });

  const refresh = () => {
    ts.price = priceIn.value; ts.promise = promiseIn.value;
    const price = Number(priceIn.value), promise = Number(promiseIn.value);
    const ok = priceIn.value !== '' && promiseIn.value !== '' && price > 0 && Number.isInteger(promise) && promise >= view.day;
    send.disabled = !ok;
    result.replaceChildren();
    const priced = ok ? priceBid(r.id, price, promise) : null;
    if (priced) {
      result.append(h('p', { class: 'small muted', title: TIP.evaluated }, 'As the buyer prices it'), priceBar('This bid', priced, priced.evaluated), partsLine(priced));
      if (est) {
        const margin = priced.bid - est.totalCost;
        result.append(h('p', {}, `Margin ${usd(margin)} (${priced.bid > 0 ? Math.round((margin / priced.bid) * 100) : 0}% of the bid).`));
      }
    }
  };
  priceIn.addEventListener('input', refresh);
  promiseIn.addEventListener('input', refresh);
  send.addEventListener('click', () => {
    submit({ type: 'bid', request: r.id, pricePerPart: Number(priceIn.value), promiseDay: Number(promiseIn.value) });
    rerender();
  });
  refresh();

  return h('div', { class: 'bidpanel' },
    h('h2', {}, `${r.id}: ${row.parts} for ${row.customer}`),
    row.business ? h('p', { class: 'small muted' }, row.business) : null,
    est
      ? h('div', { class: 'bidfacts' },
          h('span', {}, 'Cost ', h('strong', {}, usd(est.totalCost))),
          h('span', {}, h('strong', {}, usd(est.costPerGoodPart)), ' a good part'),
          h('span', {}, 'Ships about ', h('strong', {}, `day ${est.shipDay}`), ` \u00b7 need day ${r.needDay}`))
      : null,
    h('div', { class: 'quoteform' },
      h('label', {}, 'Price per part $ ', priceIn),
      h('label', {}, 'Promise day ', promiseIn),
      send,
      h('span', { class: 'small muted', title: TIP.sealed }, row.bid ? `Sealed bid: ${usd(row.bid.pricePerPart)}, day ${row.bid.promiseDay}` : 'Sealed until the award')),
    result,
    added ? h('p', { class: 'small', id: 'bid-adds' }, `Adds ${num(added.hours)} h at ${added.name}: `, h('span', { class: added.after === null || added.after > 1 ? 'over' : '' }, `${weeksText(added.before)} to ${weeksText(added.after)}`), ' of work.') : null,
    est ? h('details', { class: 'buildupbox' }, h('summary', {}, 'Cost by step'), buildupTable(view, est, r.needDay)) : null);
}

function awardCard(row: AwardRow): HTMLElement {
  const a = row.award;
  return h('div', { class: `award ${row.outcome}`, 'data-request': a.request },
    h('div', { class: 'awardhead' },
      h('span', { class: `tag ${row.outcome}` }, OUTCOME_LABEL[row.outcome]),
      h('strong', {}, `${row.parts}`),
      h('span', { class: 'small muted' }, `${row.customer} \u00b7 ${a.request} \u00b7 end of week ${a.turn - 1}`)),
    a.winning && row.outcome !== 'won' ? priceBar(row.winner, a.winning, row.scale, 'theirs') : null,
    a.winning && row.outcome !== 'won' ? partsLine(a.winning) : null,
    a.mine ? priceBar('The shop', a.mine, row.scale, 'mine') : null,
    a.mine ? partsLine(a.mine) : null);
}

export function boardTab(view: ShopView, ts: BoardTabState, submit: Submit, priceBid: PriceBid, rerender: () => void): HTMLElement {
  const rows = requestRows(view);
  if (!ts.request || !rows.some(r => r.request.id === ts.request)) { ts.request = rows[0]?.request.id ?? null; ts.price = ''; ts.promise = ''; }
  const row = rows.find(r => r.request.id === ts.request);
  // A request the shop has bid on opens with its bid in the form.
  if (row?.bid && ts.price === '' && ts.promise === '') { ts.price = String(row.bid.pricePerPart); ts.promise = String(row.bid.promiseDay); }
  const pick = (id: string) => () => { ts.request = id; ts.price = ''; ts.promise = ''; rerender(); };
  const awards = awardRows(view);
  const rivals = view.rivals ?? [];

  return h('div', { class: 'board' },
    topStrip(view, submit),
    h('div', { class: 'quote' },
      h('div', { class: 'offers', role: 'listbox', 'aria-label': 'Requests on the board' },
        rows.length ? rows.map(r => requestCard(r, r.request.id === ts.request, pick(r.request.id))) : h('p', { class: 'muted', id: 'noreq' }, 'No requests in reach.')),
      row ? bidPanel(view, row, ts, submit, priceBid, rerender) : h('div', {})),
    h('div', { class: 'cols boardlow' },
      h('section', { class: 'col' },
        h('h2', { title: TIP.evaluated }, 'Awards'),
        awards.length ? h('div', { class: 'awards' }, awards.map(awardCard)) : h('p', { class: 'muted' }, 'No awards yet.')),
      h('section', { class: 'col' },
        h('h2', {}, 'Other shops'),
        rivals.length
          ? h('div', { class: 'rivals' }, rivals.map(rv => h('div', { class: 'rival', 'data-shop': rv.id },
              h('strong', {}, rv.name),
              h('span', { class: 'small muted' }, rv.processes.map(processName).join(' \u00b7 ')),
              h('span', { class: 'rscore', title: 'Share of its last jobs delivered by the promised date.' }, pct(rv.deliveryScore)))))
          : h('p', { class: 'muted' }, 'None.'))));
}
