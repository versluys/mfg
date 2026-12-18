// Cash and customers: shipping, net-30 receipts, wages, scripted offers, quoting and the delivery
// record (design 4, truth 7; issue #6). Owned by the Sim agent. Rules are in docs/sim-spec.md 8 and 8a.
import { TICKS_PER_WEEK, type CustomerId, type Day, type FamilyId, type Job, type JobId, type JobOffer, type Station, type Usd } from '../shared/game';
import type { CustomerProfile } from '../data/types';
import { familyOfLot, round } from './flow';
import { nextRandom } from './rng';
import { MoveError, type SimState } from './types';

/** Deliveries a customer's record looks back over (design 7: delivery score window, last 10 jobs). */
export const SCORE_WINDOW = 10;

const EPS = 1e-9;
/** Dollars with thousands separators, written out by hand so the text is the same in every runtime. */
function money(x: Usd): string {
  const cents = Math.round(Math.abs(x) * 100);
  const whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = cents % 100;
  return `${x < 0 ? '-' : ''}$${whole}${frac ? `.${String(frac).padStart(2, '0')}` : ''}`;
}
export { money };
const customerName = (s: SimState, id: CustomerId): string => s.customers.find(c => c.id === id)?.name ?? id;
const familyName = (s: SimState, id: FamilyId): string => s.families.find(f => f.id === id)?.name ?? id;

function draw(s: SimState): number {
  const r = nextRandom(s.rngState);
  s.rngState = r.state;
  return r.value;
}

// ---------- Wages ----------

/** The weekly wage of the next person hired for a station: the scenario's hire option for its process. */
export function hireWage(s: SimState, st: Station): Usd {
  const options = s.office.rules.hireOptions;
  if (options.length === 0) return 0;
  const processOf = (id: string): string | undefined => s.stations.find(x => x.id === id)?.process;
  const opt = options.find(o => o.station === st.id) ?? options.find(o => processOf(o.station) === st.process);
  if (!opt) throw new MoveError(`This scenario has nobody to hire for ${st.name}.`);
  return opt.wagePerTurn;
}

/**
 * Put one more person on a station's payroll. Their first week is paid now (ledger kind 'hire'), so
 * hiring costs cash at once; from the next week on they are paid with everyone else at the week's end.
 */
export function addHire(s: SimState, st: Station): Usd {
  const wage = hireWage(s, st);
  (s.office.payroll[st.id] ??= []).push({ wage, paidThrough: s.turn });
  if (wage > 0) {
    s.cash -= wage;
    s.ledger.push({ turn: s.turn, kind: 'hire', amount: -wage, note: `First week's wage, ${st.name}` });
  }
  return wage;
}

/** Pay everyone for the week that just ended, one ledger entry per station. Returns the total. */
export function payWages(s: SimState, week: number): Usd {
  let total = 0;
  for (const st of s.stations) {
    const due = (s.office.payroll[st.id] ?? []).filter(p => p.paidThrough < week);
    const sum = due.reduce((n, p) => n + p.wage, 0);
    for (const p of due) p.paidThrough = week;
    if (sum <= 0) continue;
    s.cash -= sum;
    s.ledger.push({ turn: week, kind: 'labor', amount: -sum, note: `Wages, ${st.name}` });
    total += sum;
  }
  return total;
}

// ---------- Shipping and receipts ----------

/**
 * Ship every released job whose parts have all finished the route (truth 1: nothing ships with a step
 * missing). A job ships whole, in the hour its last lot finishes. Shipping records the day, bills the
 * customer on the scenario's payment terms, moves the job's undetected defects to the customer, takes
 * its lots off the floor and marks the delivery on the customer's record.
 */
export function shipFinishedJobs(s: SimState): void {
  for (const job of s.jobs) {
    if (job.status !== 'released') continue;
    const lots = s.lots.filter(l => l.job === job.id);
    if (lots.length === 0) continue;
    if (!lots.every(l => l.step >= familyOfLot(s, l).route.length)) continue;
    const parts = lots.reduce((n, l) => n + l.quantity, 0);
    const amount = round(parts * job.pricePerPart);
    const dueDay = s.day + s.office.rules.paymentTermsDays;
    job.status = 'shipped';
    job.shippedDay = s.day;
    s.receivables.push({ job: job.id, amount, dueDay });
    let escapes = 0;
    for (const l of lots) {
      escapes += s.hiddenDefects[l.id] ?? 0;
      delete s.hiddenDefects[l.id];
      delete s.flow.queuedAt[l.id];
    }
    if (escapes > 0) s.hiddenEscapes[job.id] = (s.hiddenEscapes[job.id] ?? 0) + escapes;
    s.lots = s.lots.filter(l => l.job !== job.id);
    const late = s.day - job.promiseDay;
    const when = late > 0 ? `${late} day${late === 1 ? '' : 's'} after the promised day ${job.promiseDay}` : late < 0 ? `${-late} day${late === -1 ? '' : 's'} ahead of the promised day ${job.promiseDay}` : `on the promised day`;
    s.flow.events.push(`Shipped ${job.id} on day ${s.day}, ${when}: ${parts} ${familyName(s, job.family)} parts to ${customerName(s, job.customer)}. Invoice ${money(amount)}, due day ${dueDay}.`);
    recordDelivery(s, job.customer, late <= 0);
  }
}

/** Collect every receivable whose due day has come: cash in, ledger kind 'receipt', job paid. */
export function collectReceipts(s: SimState): void {
  const due = s.receivables.filter(r => r.dueDay <= s.day);
  if (due.length === 0) return;
  s.receivables = s.receivables.filter(r => r.dueDay > s.day);
  const turn = Math.floor(s.tick / TICKS_PER_WEEK) + 1;
  for (const r of due) {
    s.cash += r.amount;
    s.ledger.push({ turn, kind: 'receipt', amount: r.amount, job: r.job });
    const job = s.jobs.find(j => j.id === r.job);
    if (job) job.status = 'paid';
    s.flow.events.push(`Day ${s.day}: ${job ? customerName(s, job.customer) : 'A customer'} paid ${money(r.amount)} for ${r.job}${job?.shippedDay !== undefined ? `, shipped day ${job.shippedDay}` : ''}.`);
  }
}

// ---------- The delivery record and the hidden maximum price ----------

/**
 * A customer's delivery record: the share of its last 10 deliveries that shipped on or before the
 * promise day. Until there are 10, the missing ones count at the record the customer started with
 * (design 5.2: a shop with no record starts at 0.80).
 */
export function deliveryScore(start: number, deliveries: boolean[]): number {
  const recent = deliveries.slice(-SCORE_WINDOW);
  const good = recent.filter(Boolean).length;
  return round((start * (SCORE_WINDOW - recent.length) + good) / SCORE_WINDOW);
}

function recordDelivery(s: SimState, customer: CustomerId, onTime: boolean): void {
  const rec = s.customers.find(c => c.id === customer);
  if (!rec) return;
  const list = (s.office.deliveries[customer] ??= []);
  list.push(onTime);
  if (list.length > SCORE_WINDOW) list.splice(0, list.length - SCORE_WINDOW);
  const before = rec.deliveryScore;
  rec.deliveryScore = deliveryScore(s.office.startScore[customer] ?? before, list);
  s.flow.events.push(`${rec.name}: delivery record ${before.toFixed(2)} to ${rec.deliveryScore.toFixed(2)}.`);
  // The price this customer will accept moves with its record, on offers already open too.
  for (const o of s.offers) {
    if (o.customer !== customer) continue;
    const p = profileOf(s, o.customer, o.family);
    if (p) o.maxPricePerPart = maxPrice(s, p);
  }
}

const profileOf = (s: SimState, customer: CustomerId, family: FamilyId): CustomerProfile | undefined =>
  s.office.rules.customerProfiles.find(p => p.customer === customer && p.family === family);

/**
 * The most a customer will pay per part right now: its starting maximum, lowered by priceSensitivity
 * for each point of delivery record lost since the start (a record of 0.60 against a start of 0.80 is
 * 0.20 lost). A record above the start does not raise it. Hidden from the player.
 */
export function maxPrice(s: SimState, p: CustomerProfile): Usd {
  const rec = s.customers.find(c => c.id === p.customer);
  const start = s.office.startScore[p.customer] ?? rec?.deliveryScore ?? 0;
  const lost = Math.max(0, start - (rec?.deliveryScore ?? start));
  return round(p.maxPricePerPart * Math.max(0, 1 - p.priceSensitivity * lost));
}

// ---------- Scripted offers ----------

/**
 * The week review's offer board: offers past their last open week close, then each scripted customer
 * whose turn it is posts one. Weeks are counted from 0 at the start of the game, as the scenario data
 * counts them, so a profile with firstOfferTurn 0 is on the board before the clock first runs.
 */
export function refreshOffers(s: SimState): void {
  const closed = s.offers.filter(o => o.expiresTurn < s.turn);
  if (closed.length > 0) {
    s.offers = s.offers.filter(o => o.expiresTurn >= s.turn);
    for (const o of closed) s.flow.events.push(`Offer ${o.id} from ${customerName(s, o.customer)} closed without a quote.`);
  }
  const week = Math.floor(s.tick / TICKS_PER_WEEK);
  for (const p of s.office.rules.customerProfiles) {
    const every = Math.max(1, Math.floor(p.everyTurns));
    if (week < p.firstOfferTurn || (week - p.firstOfferTurn) % every !== 0) continue;
    const fam = s.families.find(f => f.id === p.family);
    if (!fam) continue;
    s.office.nextOffer += 1;
    const offer: JobOffer = {
      id: `j-${s.office.nextOffer}`,
      customer: p.customer,
      family: p.family,
      quantity: drawQuantity(s, p, fam.partsPerPlate),
      needDay: s.day + p.needAfterDays,
      maxPricePerPart: maxPrice(s, p),
      expiresTurn: s.turn + Math.max(1, p.openTurns) - 1,
    };
    s.offers.push(offer);
    s.flow.events.push(`${customerName(s, p.customer)} asks for a quote, ${offer.id}: ${offer.quantity} ${fam.name} parts needed by day ${offer.needDay}. Open through the week ${offer.expiresTurn} review.`);
  }
}

/** One seeded draw per offer: whole build plates inside the profile's range when the family has a plate, else any whole number in it. */
function drawQuantity(s: SimState, p: CustomerProfile, partsPerPlate: number | undefined): number {
  const u = draw(s);
  const [lo, hi] = p.quantityRange;
  if (partsPerPlate !== undefined && partsPerPlate >= 1) {
    const minPlates = Math.ceil(lo / partsPerPlate);
    const maxPlates = Math.floor(hi / partsPerPlate);
    if (maxPlates >= minPlates) return (minPlates + Math.floor(u * (maxPlates - minPlates + 1))) * partsPerPlate;
  }
  if (hi >= lo) return Math.round(lo) + Math.floor(u * (Math.round(hi) - Math.round(lo) + 1));
  return p.quantity;
}

// ---------- Quoting ----------

/**
 * Answer a quote at once. The customer accepts when the price per part is at or below its hidden
 * maximum and the promise day is on or before its need day; otherwise the quote is lost. Either way
 * the offer leaves the board: one quote per offer. Returns the new job.
 */
export function quote(s: SimState, offerId: JobId, pricePerPart: Usd, promiseDay: Day): Job {
  const offer = s.offers.find(o => o.id === offerId);
  if (!offer) throw new MoveError(`No open offer ${offerId}.`);
  if (!(Number.isFinite(pricePerPart) && pricePerPart > 0)) throw new MoveError('The price per part must be above zero.');
  if (!Number.isInteger(promiseDay) || promiseDay < s.day) throw new MoveError(`The promise day must be a whole day, day ${s.day} or later.`);
  if (offer.maxPricePerPart === undefined) throw new MoveError(`Offer ${offerId} states no maximum price in the scenario data, so it cannot be answered.`);
  const priceOk = pricePerPart <= offer.maxPricePerPart + EPS;
  const dateOk = promiseDay <= offer.needDay;
  const won = priceOk && dateOk;
  const job: Job = {
    id: offer.id,
    offer: offer.id,
    customer: offer.customer,
    family: offer.family,
    quantity: offer.quantity,
    pricePerPart,
    needDay: offer.needDay,
    promiseDay,
    status: won ? 'won' : 'lost',
  };
  s.jobs.push(job);
  s.offers = s.offers.filter(o => o !== offer);
  const who = customerName(s, offer.customer);
  const what = `${offer.quantity} ${familyName(s, offer.family)} parts at ${money(pricePerPart)} each, promised day ${promiseDay}`;
  if (won) {
    s.flow.events.push(`${who} accepted the quote for ${offer.id}: ${what}.`);
  } else {
    const why = [
      dateOk ? '' : `the promise is after its need day ${offer.needDay}`,
      priceOk ? '' : 'the price is more than it will pay',
    ].filter(Boolean).join(' and ');
    s.flow.events.push(`${who} turned down the quote for ${offer.id} (${what}): ${why}.`);
  }
  return job;
}
