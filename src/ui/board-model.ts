// What the Board tab shows, as plain data read from the view (issue #91). No game rules here: every
// evaluated price is the sim's own (the award notices in the view, and GameSource.priceBid for a bid
// not yet sent). This file only names things, picks what is on screen and sizes the bars.
import type { BoardAward, BoardBid, BoardRfq, EvaluatedBid, ShopView } from '../shared/game';
import { partsNoun, shortName } from './palette';

const customerName = (view: ShopView, id: string): string => view.customers.find(c => c.id === id)?.name ?? id;

/** "18 manifold blocks": the quantity and the family's short name. */
export function partsText(view: ShopView, familyId: string, quantity: number): string {
  const fam = view.families.find(f => f.id === familyId);
  return `${quantity} ${partsNoun(fam, quantity)}`;
}

export interface RequestRow {
  request: BoardRfq;
  customer: string;
  business?: string;
  parts: string;
  /** The shop's sealed bid on it, if it has one. */
  bid?: BoardBid;
  /** True at the last review a bid can be placed: the award is made at the next one. */
  lastCall: boolean;
}

/** Open requests the shop can see, soonest to close first, then in the order they were posted. */
export function requestRows(view: ShopView): RequestRow[] {
  const rows = (view.board ?? []).map((request): RequestRow => {
    const c = view.customers.find(x => x.id === request.customer);
    const bid = view.bids?.find(b => b.request === request.id);
    const row: RequestRow = { request, customer: c?.name ?? request.customer, parts: partsText(view, request.family, request.quantity), lastCall: request.closingTurn - view.turn <= 1 };
    if (c?.business) row.business = c.business;
    if (bid) row.bid = bid;
    return row;
  });
  return rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.request.closingTurn - b.r.request.closingTurn || a.i - b.i).map(x => x.r);
}

/** One segment of an evaluated price: the bid itself, the cost of days past the need date, or the risk markup. */
export interface BarPart {
  key: 'bid' | 'late' | 'risk';
  amount: number;
  /** Share of the bar's full width, 0 to 1. */
  share: number;
}

/** The three parts of an evaluated price (design 5.2), sized against `scale` dollars for the full width. */
export function barParts(e: EvaluatedBid, scale: number = e.evaluated): BarPart[] {
  const full = Math.max(scale, e.evaluated, 1);
  const part = (key: BarPart['key'], amount: number): BarPart => ({ key, amount, share: Math.max(0, amount) / full });
  return [part('bid', e.bid), part('late', e.delayCost), part('risk', e.riskMarkup)];
}

/** 'won' the shop won; 'lost' it bid and another shop won; 'nobid' another shop won and it did not bid; 'none' nobody bid. */
export type Outcome = 'won' | 'lost' | 'nobid' | 'none';

export interface AwardRow {
  award: BoardAward;
  customer: string;
  parts: string;
  outcome: Outcome;
  /** The winning shop's name: "The shop" when the player won, empty when nobody bid. */
  winner: string;
  /** Dollars for a full-width bar, so both bids of one award are drawn to the same scale. */
  scale: number;
}

export function awardRows(view: ShopView): AwardRow[] {
  return (view.awards ?? []).map((award): AwardRow => {
    const outcome: Outcome = award.winner === 'player' ? 'won' : award.winner === null ? 'none' : award.mine ? 'lost' : 'nobid';
    const winner = award.winner === 'player' ? 'The shop' : award.winner === null ? '' : view.rivals?.find(r => r.id === award.winner)?.name ?? award.winner;
    return { award, customer: customerName(view, award.customer), parts: partsText(view, award.family, award.quantity), outcome, winner, scale: Math.max(award.winning?.evaluated ?? 0, award.mine?.evaluated ?? 0, 1) };
  });
}

export const OUTCOME_LABEL: Record<Outcome, string> = { won: 'Won', lost: 'Lost', nobid: 'No bid', none: 'No award' };

export interface SellingFacts {
  hours: number;
  max: number;
  /** The owner's station, by its short name. Empty if the shop has no owner. */
  station: string;
  /** Hours a week the owner still works at that station. */
  left: number;
  reach: number;
}

export function sellingFacts(view: ShopView): SellingFacts | null {
  const sell = view.selling;
  if (!sell) return null;
  const st = view.stations.find(x => x.id === sell.station);
  return { hours: sell.hoursPerWeek, max: sell.maxHours, station: st ? shortName(st.name) : '', left: Math.max(0, sell.maxHours - sell.hoursPerWeek), reach: sell.reach };
}

/** A process id as words: "stress-relief" reads "stress relief". */
export function processName(process: string): string {
  return process.replace(/-/g, ' ');
}
