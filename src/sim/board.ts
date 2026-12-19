// The board, first slice (Eric, Dec 18: "Pull the phase 2 board forward. Sales and earned are both on
// the table"; design 5.2, 5.3 and 5.7; issue #90). Owned by the Sim agent.
//
// Buyers post requests. The player bids, sealed; the other shops bid at closing by fixed rules. The
// award goes to the lowest evaluated price. A buyer the shop delivers to cleanly becomes a client
// (found). The owner's selling hours raise the shop's reach (sold). How clients' orders move with
// their record (earned) is in cash.ts, beside the offers it changes.
//
// The board draws from its own seeded stream, kept in the board state, so nothing here changes the
// draws for offers or defects. A shop whose scenario has no board data has no board at all.
import type { BuyerProfile, CustomerProfile, RivalProfile } from '../data/types';
import { TICKS_PER_WEEK, type BoardAward, type BoardBid, type BoardRfq, type CustomerId, type CustomerRecord, type Day, type EvaluatedBid, type FamilyId, type Job, type RivalShop, type Selling, type ShopId, type Station, type Usd } from '../shared/game';
import { deliveryScore, money, ownerHours } from './cash';
import { round } from './flow';
import { draw } from './rng';
import { MoveError, type BoardState, type RivalState, type SimState } from './types';

/** A seed for the board's own stream, well away from the game's. */
const BOARD_STREAM = 0x9e3779b9;

const nameOf = (s: SimState, id: CustomerId): string => s.customers.find(c => c.id === id)?.name ?? id;
const familyName = (s: SimState, id: FamilyId): string => s.families.find(f => f.id === id)?.name ?? id;

// ---------- The award rule (design 5.2) ----------

/**
 * A bid as the buyer prices it:
 *
 *   evaluated = bid + days promised past the need date x daily cost of delay + bid x risk markup
 *   risk markup = k x (1 - the bidder's delivery score), k = 0.5 in the design
 *
 * Pure, and exported so a screen can show a bid this way before it is sent.
 */
export function evaluateBid(bid: Usd, promiseDay: Day, needDay: Day, dailyCostOfDelay: Usd, score: number, k = 0.5): EvaluatedBid {
  const daysLate = Math.max(0, promiseDay - needDay);
  const delayCost = round(daysLate * dailyCostOfDelay);
  const riskMarkup = round(bid * k * (1 - score));
  return { bid: round(bid), daysLate, delayCost, deliveryScore: score, riskMarkup, evaluated: round(bid + delayCost + riskMarkup) };
}

// ---------- Setting up ----------

/** The board's state for a new game, or undefined for a scenario with no board data. */
export function newBoard(s: SimState): BoardState | undefined {
  const data = s.office.rules.board;
  if (!data) return undefined;
  const rivals: Record<ShopId, RivalState> = {};
  for (const r of data.rivals) rivals[r.id] = { committed: 0, otherWork: (r.otherWork[0] + r.otherWork[1]) / 2, deliveries: [], score: r.deliveryScore, pending: [] };
  return {
    rngState: (s.seed ^ BOARD_STREAM) >>> 0,
    requests: [],
    bids: {},
    awards: [],
    rivals,
    reach: data.settings.startReach,
    sellingHours: 0,
    known: [],
    nextRequest: 0,
    nextRequestWeek: Object.fromEntries(data.buyerProfiles.map(p => [p.customer, p.firstRequestTurn])),
    shopDeliveries: [],
    shopDeliveryJobs: [],
    found: {},
    clientProfiles: [],
    nextOfferWeek: {},
  };
}

// ---------- The shop's own record ----------

/** The shop's record as board buyers see it: its last jobs for any customer (design 5.2). */
export function shopScore(s: SimState): number {
  const b = s.office.board;
  const data = s.office.rules.board;
  if (!b || !data) return 0;
  return deliveryScore(data.settings.newShopScore, b.shopDeliveries.slice(-data.settings.scoreWindow));
}

/** Note a delivery on the shop's own record. Called by cash.ts when any job ships. */
export function noteShopDelivery(s: SimState, job: Job, good: boolean): void {
  const b = s.office.board;
  const data = s.office.rules.board;
  if (!b || !data) return;
  b.shopDeliveries.push(good);
  b.shopDeliveryJobs.push(job.id);
  // A board job for a company that is still a buyer: whether it becomes a client is settled once the
  // time for it to report defects has passed.
  const rec = s.customers.find(c => c.id === job.customer);
  if (rec?.buyer && good) b.found[job.id] = (job.shippedDay ?? s.day) + (s.office.rules.escapeReportDays ?? 10) + 1;
}

/** A delivery the customer has since reported defects in turns bad on the shop's record too. */
export function spoilShopDelivery(s: SimState, jobId: string): void {
  const b = s.office.board;
  if (!b) return;
  const at = b.shopDeliveryJobs.indexOf(jobId);
  if (at >= 0) b.shopDeliveries[at] = false;
  delete b.found[jobId];
}

// ---------- Selling and reach (design 5.7, "sold") ----------

/** The station the owner works, or null in a shop with no owner. */
export function ownerStation(s: SimState): Station | null {
  for (const st of s.stations) if ((s.office.payroll[st.id] ?? []).some(p => p.owner)) return st;
  return null;
}

/** Hours a week the owner spends selling, and the station they come out of. Nothing in a shop with no board. */
export function sellingOf(s: SimState): { hours: number; station: Station | null } {
  const b = s.office.board;
  if (!b || b.sellingHours <= 0) return { hours: 0, station: null };
  return { hours: b.sellingHours, station: ownerStation(s) };
}

export function setSelling(s: SimState, hours: number): void {
  const b = s.office.board;
  if (!b) throw new MoveError('This shop has no board to sell on.');
  const st = ownerStation(s);
  // While a hired person runs the owner's station the owner still has the same hours a week to
  // sell, and they come out of no station (Eric, Dec 19: "Cap at 15"; issue #100).
  const off = s.office.ownerOff;
  if (!st && !off) throw new MoveError('This shop has no owner to sell.');
  if (!Number.isInteger(hours) || hours < 0) throw new MoveError('Selling hours must be a whole number, zero or more.');
  const max = ownerHours(s);
  if (hours > max) throw new MoveError(st ? `The owner has ${max} h a week at ${st.name}. Selling cannot take more than that.` : `The owner has ${max} h a week. Selling cannot take more than that.`);
  b.sellingHours = hours;
  s.flow.events.push(
    st
      ? hours > 0
        ? `The owner will sell ${hours} h a week and work ${st.hoursPerTurn - hours} h at ${st.name}.`
        : `The owner stops selling and works all ${st.hoursPerTurn} h at ${st.name}.`
      : hours > 0 ? `The owner will sell ${hours} h a week.` : 'The owner stops selling.',
  );
}

/** A week of selling, or of none, moves the shop's reach. Then requests from buyers now in reach are seen. */
function moveReach(s: SimState, b: BoardState): void {
  const set = s.office.rules.board!.settings;
  const before = b.reach;
  if (b.sellingHours > 0) b.reach = Math.min(1, b.reach + b.sellingHours * set.reachPerSellingHour * (1 - b.reach));
  // A week with no selling loses some of what selling won, never what the shop started with: the
  // buyers who knew the shop on day one do not forget it (issue #90; open for Eric in the PR).
  else b.reach = Math.max(Math.min(before, set.startReach), b.reach - set.reachLostPerIdleWeek);
  b.reach = round(b.reach);
  if (b.reach.toFixed(2) !== before.toFixed(2)) s.flow.events.push(`Reach ${before.toFixed(2)} to ${b.reach.toFixed(2)}` + (b.sellingHours > 0 ? ` after ${b.sellingHours} h of selling.` : ' after a week with no selling.'));
}

export function markSeen(s: SimState, b: BoardState): void {
  const profiles = s.office.rules.board!.buyerProfiles;
  for (const r of b.requests) {
    if (r.seen) continue;
    const p = profiles.find(x => x.customer === r.customer);
    if (!p || b.reach + 1e-9 < p.knowsAt) continue;
    r.seen = true;
    if (!b.known.includes(r.customer)) b.known.push(r.customer);
    s.flow.events.push(`On the board, ${r.id}: ${nameOf(s, r.customer)} asks for ${r.quantity} ${familyName(s, r.family)} parts by day ${r.needDay}. A late day costs it ${money(r.dailyCostOfDelay)}. The award is made at the end of week ${r.closingTurn - 1}.`);
  }
}

/**
 * The shop's bid on an open request as the buyer will price it today, with the shop's own record
 * and the scenario's risk markup. For the screens, so they hold no rule. Null with no board, or for
 * a request that is not open or not seen.
 */
export function priceBid(s: SimState, requestId: string, pricePerPart: Usd, promiseDay: Day): EvaluatedBid | null {
  const b = s.office.board;
  const data = s.office.rules.board;
  const req = b?.requests.find(r => r.id === requestId && r.seen);
  if (!b || !data || !req) return null;
  return evaluateBid(pricePerPart * req.quantity, promiseDay, req.needDay, req.dailyCostOfDelay, shopScore(s), data.settings.riskMarkup);
}

// ---------- The other shops (design 5.3) ----------

/** How full a shop is: its other customers' share of its hours plus the board work it has won. */
function utilization(r: RivalProfile, st: RivalState): number {
  return Math.min(0.99, st.otherWork + st.committed / Math.max(1, r.capacityPerTurn));
}

/** A week passes at another shop: it works off board jobs, its other work changes, and due jobs ship. */
function rivalWeek(s: SimState, b: BoardState, r: RivalProfile): void {
  const st = b.rivals[r.id];
  if (!st) return;
  st.committed = Math.max(0, round(st.committed - r.capacityPerTurn * (1 - st.otherWork)));
  st.otherWork = round(r.otherWork[0] + draw(b) * (r.otherWork[1] - r.otherWork[0]));
  const due = st.pending.filter(p => p.day <= s.day);
  if (due.length === 0) return;
  st.pending = st.pending.filter(p => p.day > s.day);
  const window = s.office.rules.board!.settings.scoreWindow;
  for (const p of due) st.deliveries.push(p.good);
  if (st.deliveries.length > window) st.deliveries.splice(0, st.deliveries.length - window);
  const before = st.score;
  st.score = deliveryScore(r.deliveryScore, st.deliveries);
  if (st.score !== before) s.flow.events.push(`${r.name}: delivery record ${before.toFixed(2)} to ${st.score.toFixed(2)}.`);
}

interface Bid { shop: ShopId | 'player'; pricePerPart: Usd; promiseDay: Day; hours: number; priced: EvaluatedBid }

/**
 * What another shop bids on a request, or null if it does not: the part is not one it makes, or it is
 * above 95% load. Its price rises as it fills and its promise date grows as u / (1 - u).
 */
function rivalBid(s: SimState, b: BoardState, r: RivalProfile, req: BoardRfq): Bid | null {
  const st = b.rivals[r.id];
  const hpp = r.hoursPerPart[req.family];
  const base = r.basePricePerPart[req.family];
  if (!st || !r.families.includes(req.family) || hpp === undefined || base === undefined) return null;
  const u = utilization(r, st);
  if (u > 0.95) return null;
  const hours = req.quantity * hpp;
  const pricePerPart = Math.round(base * (1 + r.priceRise * u));
  const processDays = Math.ceil((hours / r.capacityPerTurn) * 7);
  const wait = Math.round(r.waitDaysAtHalf * (u / (1 - u)));
  const promiseDay = s.day + processDays + wait;
  const k = s.office.rules.board!.settings.riskMarkup;
  return { shop: r.id, pricePerPart, promiseDay, hours, priced: evaluateBid(pricePerPart * req.quantity, promiseDay, req.needDay, req.dailyCostOfDelay, st.score, k) };
}

// ---------- Awards ----------

function award(s: SimState, b: BoardState, req: BoardState['requests'][number]): void {
  const data = s.office.rules.board!;
  const bids: Bid[] = [];
  // The player first, so a dead tie goes to the shop.
  const mine = b.bids[req.id];
  if (mine) bids.push({ shop: 'player', pricePerPart: mine.pricePerPart, promiseDay: mine.promiseDay, hours: 0, priced: evaluateBid(mine.pricePerPart * req.quantity, mine.promiseDay, req.needDay, req.dailyCostOfDelay, shopScore(s), data.settings.riskMarkup) });
  for (const r of data.rivals) {
    const bid = rivalBid(s, b, r, req);
    if (bid) bids.push(bid);
  }
  delete b.bids[req.id];
  let best: Bid | null = null;
  for (const x of bids) if (!best || x.priced.evaluated < best.priced.evaluated - 1e-9) best = x;
  const notice: BoardAward = { request: req.id, customer: req.customer, family: req.family, quantity: req.quantity, needDay: req.needDay, turn: s.turn, winner: best ? best.shop : null };
  if (best) notice.winning = best.priced;
  const myBid = bids.find(x => x.shop === 'player');
  if (myBid) notice.mine = myBid.priced;
  const what = `${req.quantity} ${familyName(s, req.family)} parts for ${nameOf(s, req.customer)}`;
  if (!best) {
    if (req.seen) s.flow.events.push(`Board, ${req.id}: nobody bid on ${what}.`);
  } else if (best.shop === 'player') {
    const job: Job = { id: req.id, offer: req.id, customer: req.customer, family: req.family, quantity: req.quantity, pricePerPart: best.pricePerPart, needDay: req.needDay, promiseDay: best.promiseDay, status: 'won' };
    s.jobs.push(job);
    notice.job = job.id;
    const next = bids.filter(x => x.shop !== 'player').sort((a, c) => a.priced.evaluated - c.priced.evaluated)[0];
    s.flow.events.push(`Board, ${req.id}: the shop won ${what} at ${money(best.pricePerPart)} each, promised day ${best.promiseDay}. Evaluated ${money(best.priced.evaluated)}` + (next ? `; the next bid was ${money(next.priced.evaluated)}.` : '; nobody else bid.'));
  } else {
    const r = data.rivals.find(x => x.id === best!.shop)!;
    const st = b.rivals[r.id]!;
    st.committed = round(st.committed + best.hours);
    const good = draw(b) < r.reliability;
    const late = good ? 0 : r.lateDays[0] + Math.floor(draw(b) * (r.lateDays[1] - r.lateDays[0] + 1));
    st.pending.push({ day: best.promiseDay + late, good });
    if (req.seen) s.flow.events.push(`Board, ${req.id}: ${r.name} won ${what}. Evaluated ${money(best.priced.evaluated)}` + (myBid ? ` against the shop's ${money(myBid.priced.evaluated)}.` : '; the shop did not bid.'));
  }
  if (req.seen) {
    b.awards.unshift(notice);
    if (b.awards.length > data.settings.awardsKept) b.awards.length = data.settings.awardsKept;
  }
}

/** One seeded draw: whole build plates inside the range when the family has a plate, else any whole number in it. */
function drawRequestQuantity(b: BoardState, p: BuyerProfile, partsPerPlate: number | undefined): number {
  const u = draw(b);
  const [lo, hi] = p.quantityRange;
  if (partsPerPlate !== undefined && partsPerPlate >= 1) {
    const minPlates = Math.ceil(lo / partsPerPlate);
    const maxPlates = Math.floor(hi / partsPerPlate);
    if (maxPlates >= minPlates) return (minPlates + Math.floor(u * (maxPlates - minPlates + 1))) * partsPerPlate;
  }
  if (hi >= lo) return Math.round(lo) + Math.floor(u * (Math.round(hi) - Math.round(lo) + 1));
  return p.quantity;
}

// ---------- The week and the day ----------

/**
 * The board's week boundary, after the week's own accounts: the other shops' week passes, requests
 * whose bids close at this review are awarded, reach moves, buyers post new requests, and requests
 * from buyers now in reach are seen. Awards come before reach moves, so a request the shop could not
 * see while it was open is never shown and awarded in the same review.
 */
export function boardWeek(s: SimState): void {
  const b = s.office.board;
  const data = s.office.rules.board;
  if (!b || !data) return;
  for (const r of data.rivals) rivalWeek(s, b, r);
  const closing = b.requests.filter(r => r.closingTurn <= s.turn);
  b.requests = b.requests.filter(r => r.closingTurn > s.turn);
  for (const req of closing) award(s, b, req);
  moveReach(s, b);
  postRequests(s, b);
  markSeen(s, b);
}

/** Buyers whose turn it is post a request. A buyer that has become a client posts no more. */
export function postRequests(s: SimState, b: BoardState): void {
  const data = s.office.rules.board!;
  const week = Math.floor(s.tick / TICKS_PER_WEEK);
  for (const p of data.buyerProfiles) {
    const rec = s.customers.find(c => c.id === p.customer);
    if (!rec?.buyer) continue;
    if (week < (b.nextRequestWeek[p.customer] ?? p.firstRequestTurn)) continue;
    const fam = s.families.find(f => f.id === p.family);
    if (!fam) continue;
    b.nextRequestWeek[p.customer] = week + Math.max(1, Math.floor(p.everyTurns));
    b.nextRequest += 1;
    b.requests.push({
      id: `r-${b.nextRequest}`,
      customer: p.customer,
      family: p.family,
      quantity: drawRequestQuantity(b, p, fam.partsPerPlate),
      needDay: s.day + p.needAfterDays,
      closingTurn: s.turn + Math.max(1, Math.floor(p.openTurns)),
      dailyCostOfDelay: p.dailyCostOfDelay,
      seen: false,
    });
  }
}

/**
 * Once a game day: a buyer whose board job the shop delivered on time and in full, and who has reported
 * no defect in it by now, becomes a client (design 5.7, "found"). It leaves the board and sends its
 * orders to the shop directly from the next week.
 */
export function boardDay(s: SimState): void {
  const b = s.office.board;
  const data = s.office.rules.board;
  if (!b || !data) return;
  for (const jobId of Object.keys(b.found)) {
    if ((b.found[jobId] ?? Infinity) > s.day) continue;
    delete b.found[jobId];
    const job = s.jobs.find(j => j.id === jobId);
    const rec = job && s.customers.find(c => c.id === job.customer);
    const p = job && data.buyerProfiles.find(x => x.customer === job.customer);
    if (!job || !rec?.buyer || !p) continue;
    delete rec.buyer;
    const profile: CustomerProfile = {
      customer: p.customer,
      family: p.family,
      firstOfferTurn: Math.floor(s.tick / TICKS_PER_WEEK) + 1,
      everyTurns: p.everyTurns,
      quantity: p.quantity,
      quantityRange: p.quantityRange,
      needAfterDays: p.needAfterDays,
      openTurns: p.openTurns,
      maxPricePerPart: p.maxPricePerPart,
      priceSensitivity: p.priceSensitivity,
      escapeCostsNextOrder: p.escapeCostsNextOrder,
    };
    b.clientProfiles.push(profile);
    // Requests it still has open are withdrawn: it deals with the shop directly now.
    const open = b.requests.filter(r => r.customer === rec.id);
    b.requests = b.requests.filter(r => r.customer !== rec.id);
    for (const r of open) delete b.bids[r.id];
    s.flow.events.push(`Day ${s.day}: ${rec.name} is now a client. ${jobId} shipped on time, in full, and it has reported no defects. It will send its orders to the shop directly.`);
  }
}

// ---------- Bidding ----------

export function bid(s: SimState, requestId: string, pricePerPart: Usd, promiseDay: Day): void {
  const b = s.office.board;
  if (!b) throw new MoveError('This shop has no board to bid on.');
  const req = b.requests.find(r => r.id === requestId && r.seen);
  if (!req) throw new MoveError(`No open request ${requestId} on the board.`);
  if (!(Number.isFinite(pricePerPart) && pricePerPart > 0)) throw new MoveError('The price per part must be above zero.');
  if (!Number.isInteger(promiseDay) || promiseDay < s.day) throw new MoveError(`The promise day must be a whole day, day ${s.day} or later.`);
  const had = b.bids[requestId] !== undefined;
  b.bids[requestId] = { request: requestId, pricePerPart, promiseDay, turn: s.turn };
  s.flow.events.push(`${had ? 'Changed the bid' : 'Bid'} on ${requestId}: ${req.quantity} ${familyName(s, req.family)} parts for ${nameOf(s, req.customer)} at ${money(pricePerPart)} each, promised day ${promiseDay}. The award is made at the end of week ${req.closingTurn - 1}.`);
}

// ---------- The player's view ----------

export interface BoardView {
  board: BoardRfq[];
  bids: BoardBid[];
  awards: BoardAward[];
  rivals: RivalShop[];
  selling: Selling;
  deliveryScore: number;
}

/** What the player can see of the board. No other shop's load, price or bid is in it before an award. */
export function boardView(s: SimState): BoardView | null {
  const b = s.office.board;
  const data = s.office.rules.board;
  if (!b || !data) return null;
  const owner = ownerStation(s);
  return {
    board: b.requests.filter(r => r.seen).map(({ seen: _seen, ...r }) => r),
    bids: Object.values(b.bids),
    awards: b.awards,
    rivals: data.rivals.map(r => ({ id: r.id, name: r.name, processes: r.processes, deliveryScore: b.rivals[r.id]?.score ?? r.deliveryScore })),
    selling: { hoursPerWeek: b.sellingHours, station: owner?.id ?? null, maxHours: ownerHours(s), reach: b.reach },
    deliveryScore: shopScore(s),
  };
}

/** The companies the player knows: clients, and buyers whose requests the shop has seen. */
export function knownCustomers(s: SimState): CustomerRecord[] {
  const b = s.office.board;
  if (!b) return s.customers;
  return s.customers.filter(c => !c.buyer || b.known.includes(c.id));
}
