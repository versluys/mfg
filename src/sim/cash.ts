// Cash and customers: shipping, net-30 receipts, wages, scripted offers, quoting and the delivery
// record (design 4, truth 7; issue #6). Owned by the Sim agent. Rules are in docs/sim-spec.md 8 and 8a.
import { TICKS_PER_WEEK, type CustomerId, type Day, type DeliveryMark, type FamilyId, type Job, type JobId, type JobOffer, type OvertimeDays, type Person, type PersonId, type Station, type StationLabor, type Tick, type Usd } from '../shared/game';
import type { CrewMember, CustomerProfile, HireOption } from '../data/types';
import { isCrewed, maxCrew, personHours, shiftCrew, SHIFT_DAYS } from './calendar';
import { familyOfLot, longestWait, round } from './flow';
import { draw } from './rng';
import { noteShopDelivery, spoilShopDelivery } from './board';
import { MoveError, type PayrollEntry, type SimState } from './types';
import { yieldOf } from './yield';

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

// ---------- Wages ----------

/**
 * The scenario's hire option for a station: its own, or the one for a station of the same process (a
 * second mill hires machinists like the first). Undefined in a shop with no scenario data.
 */
function findOption(s: SimState, st: Station): HireOption | undefined {
  const options = s.office.rules.hireOptions;
  const processOf = (id: string): string | undefined => s.stations.find(x => x.id === id)?.process;
  return options.find(o => o.station === st.id) ?? options.find(o => processOf(o.station) === st.process);
}
function hireOption(s: SimState, st: Station): HireOption | undefined {
  if (s.office.rules.hireOptions.length === 0) return undefined;
  const opt = findOption(s, st);
  if (!opt) throw new MoveError(`This scenario has nobody to hire for ${st.name}.`);
  return opt;
}

/** What the scenario calls the people who work a station ("Machinist"), if it says. */
export const roleAt = (s: SimState, st: Station): string | undefined => findOption(s, st)?.role;

/** The weekly day-shift wage of the next person hired for a station. */
export function hireWage(s: SimState, st: Station): Usd {
  return hireOption(s, st)?.wagePerTurn ?? 0;
}

// ---------- People (Eric, Dec 18; design 4; issue #65) ----------

/** The people at a station, longest-serving first. */
const peopleAt = (s: SimState, st: Station): PayrollEntry[] => s.office.payroll[st.id] ?? [];

/**
 * The shift of the person in place `index` at a station. Seniority decides: the longest-serving
 * people hold the day shift, up to the station's room, and the next hold the second.
 */
export function shiftAt(st: Station, index: number): 'day' | 'second' {
  return st.peoplePerShift === undefined || index < st.peoplePerShift ? 'day' : 'second';
}

/** What the person in place `index` is paid a week: their base wage, plus the premium on the second shift. */
export function wageAt(s: SimState, st: Station, index: number): Usd {
  const p = peopleAt(s, st)[index];
  return p ? shiftWage(s, p.baseWage, shiftAt(st, index)) : 0;
}

/** What a station's whole crew is paid a week. */
const crewWages = (s: SimState, st: Station): Usd => peopleAt(s, st).reduce((n, _p, i) => n + wageAt(s, st, i), 0);

/**
 * Put a person on a station's payroll, behind everyone already there. `named` is who they are from the
 * scenario's lists; without it they get a plain name and no years: the role and a number ("Machinist
 * 9"), or the station's name and a number ("Bench 1") where the scenario names no role.
 * `joinedTurn` is the week they joined: 0 for the starting crew, who are owed the first week's wage at
 * its end; the current week for a hire, whose first week is paid on hiring.
 */
export function addPerson(s: SimState, st: Station, baseWage: Usd, named: CrewMember | undefined, joinedTurn: number): PayrollEntry {
  const o = s.office;
  const joined = (o.joined[st.id] = (o.joined[st.id] ?? 0) + 1);
  const role = roleAt(s, st);
  const person: PayrollEntry = {
    id: `P${++o.nextPerson}`,
    name: named?.name ?? `${role ?? st.name} ${joined}`,
    role: named?.role ?? role ?? 'Operator',
    yearsExperience: named?.yearsExperience ?? 0,
    baseWage,
    sinceTurn: joinedTurn,
    paidThrough: joinedTurn,
  };
  if (named?.owner) person.owner = true;
  (o.payroll[st.id] ??= []).push(person);
  return person;
}

/** Everyone on the payroll, in the order they joined, for the player's view. */
export function people(s: SimState): Person[] {
  const out: (Person & { n: number })[] = [];
  for (const st of s.stations) {
    peopleAt(s, st).forEach((p, i) => {
      const person: Person & { n: number } = {
        n: Number(p.id.slice(1)),
        id: p.id,
        name: p.name,
        role: p.role,
        station: st.id,
        shift: shiftAt(st, i),
        yearsExperience: p.yearsExperience,
        wagePerTurn: wageAt(s, st, i),
        sinceTurn: p.sinceTurn,
      };
      if (p.owner) person.owner = true;
      out.push(person);
    });
  }
  // The owner, while a hired person runs the owner's station: on no shift, paid nothing.
  const off = s.office.ownerOff;
  if (off) out.push({ n: Number(off.entry.id.slice(1)), id: off.entry.id, name: off.entry.name, role: off.entry.role, station: off.station, shift: 'day', yearsExperience: off.entry.yearsExperience, wagePerTurn: 0, sinceTurn: off.entry.sinceTurn, owner: true, off: true });
  return out.sort((a, b) => a.n - b.n).map(({ n: _n, ...person }) => person);
}

/**
 * Let a person go (week review only; the engine checks the phase). They leave at once: nothing already
 * paid comes back, and they are not paid for the week ahead. Everyone behind them at the station moves
 * up one place, so the longest-serving person on the second shift takes an open day-shift place and
 * loses the premium from the next payday. A lot they had in work stays at the station. When the last
 * person leaves a station its overtime switches off. The owner cannot be let go.
 */
export function letGo(s: SimState, id: PersonId): void {
  if (s.office.ownerOff?.entry.id === id) throw new MoveError('The owner cannot be let go.');
  for (const st of s.stations) {
    const list = peopleAt(s, st);
    const at = list.findIndex(p => p.id === id);
    if (at < 0) continue;
    const person = list[at]!;
    if (person.owner) throw new MoveError('The owner cannot be let go.');
    const before = list.map((_p, i) => shiftAt(st, i));
    list.splice(at, 1);
    s.crew[st.id] = list.length;
    const split = shiftCrew(st, list.length);
    let text = `Let ${person.name} go from ${st.name}: crew of ${list.length}, ${(split.day + split.second) * st.hoursPerTurn} h a week.`;
    list.forEach((p, i) => {
      // Places from the one that opened onward held the next person along before.
      if (i >= at && before[i + 1] === 'second' && shiftAt(st, i) === 'day') {
        text += ` ${p.name} moves to the day shift` + (p.baseWage > 0 ? ` at ${money(wageAt(s, st, i))} a week.` : '.');
      }
    });
    if (list.length === 0 && (s.overtime[st.id] ?? 0) > 0) {
      delete s.overtime[st.id];
      text += ` Overtime at ${st.name} is off: nobody works there.`;
    }
    // The last hired person has left the owner's station: the owner steps back on (issue #100).
    const off = s.office.ownerOff;
    if (list.length === 0 && off && off.station === st.id) {
      (s.office.payroll[st.id] ??= []).push(off.entry);
      st.hoursPerTurn = off.hours;
      s.crew[st.id] = 1;
      delete s.office.ownerOff;
      text += ` The owner is back at ${st.name}, ${off.hours} h a week.`;
    }
    s.flow.events.push(text);
    return;
  }
  throw new MoveError(`Nobody on the payroll has the id ${id}.`);
}

/** The shift the next person hired for a station would work, or null when both shifts are full. */
export function nextShift(s: SimState, st: Station): 'day' | 'second' | null {
  // At the station the owner works part time, the first hire takes the owner's place (issue #100),
  // so the owner does not count toward the room.
  const ownerLeaves = st.hiredHoursPerTurn !== undefined && (s.office.payroll[st.id] ?? []).some(p => p.owner);
  const crew = (s.crew[st.id] ?? 0) - (ownerLeaves ? 1 : 0);
  if (crew >= maxCrew(st)) return null;
  return st.peoplePerShift === undefined || crew < st.peoplePerShift ? 'day' : 'second';
}

/** A wage on a shift: the day wage, or the day wage plus the scenario's premium on the second shift. */
export function shiftWage(s: SimState, dayWage: Usd, shift: 'day' | 'second'): Usd {
  return shift === 'second' ? round(dayWage * (1 + s.office.rules.secondShiftPremium)) : dayWage;
}

/**
 * Put one more person on a station's payroll, on the shift that has room (call before the crew count
 * goes up). They are the next unused name on the scenario's list for that role, so the same game
 * always hires the same people. Their first week is paid now (ledger kind 'hire'), so hiring costs
 * cash at once; from the next week on they are paid with everyone else at the week's end.
 */
/**
 * A hire at the station the owner works part time takes the owner's place (Eric, Dec 19; issue
 * #100): the owner steps off, the hire takes the day shift, and the station works a hired person's
 * hours from now on. Returns true if the owner stepped off. Nothing happens at any other station,
 * or where the scenario gives no hired hours.
 */
export function stepOwnerOff(s: SimState, st: Station): boolean {
  const list = s.office.payroll[st.id] ?? [];
  const at = list.findIndex(p => p.owner);
  if (at < 0 || st.hiredHoursPerTurn === undefined) return false;
  const [entry] = list.splice(at, 1);
  s.office.ownerOff = { station: st.id, hours: st.hoursPerTurn, entry: entry! };
  st.hoursPerTurn = st.hiredHoursPerTurn;
  s.crew[st.id] = list.length;
  return true;
}

/** The owner's own hours a week: at the owner's station, or kept aside while a hired person runs it. Zero with no owner. */
export function ownerHours(s: SimState): number {
  if (s.office.ownerOff) return s.office.ownerOff.hours;
  for (const st of s.stations) if ((s.office.payroll[st.id] ?? []).some(p => p.owner)) return st.hoursPerTurn;
  return 0;
}

export function addHire(s: SimState, st: Station): { person: PayrollEntry; wage: Usd } {
  const shift = nextShift(s, st);
  if (shift === null) {
    const room = st.peoplePerShift ?? 0;
    throw new MoveError(`${st.name} has ${room} ${room === 1 ? 'person' : 'people'} on each of its two shifts. There is no room for another.`);
  }
  const opt = hireOption(s, st);
  const o = s.office;
  let named: CrewMember | undefined;
  if (opt) {
    const used = o.poolUsed[opt.station] ?? 0;
    named = o.rules.hirePool?.[opt.station]?.[used];
    if (named) o.poolUsed[opt.station] = used + 1;
  }
  const person = addPerson(s, st, opt?.wagePerTurn ?? 0, named, s.turn);
  const wage = shiftWage(s, person.baseWage, shift);
  if (wage > 0) {
    s.cash -= wage;
    s.ledger.push({ turn: s.turn, kind: 'hire', amount: -wage, note: `First week's wage, ${person.name}, ${st.name}` });
  }
  return { person, wage };
}

/** Pay everyone for the week that just ended, one ledger entry per station. Returns the total. */
export function payWages(s: SimState, week: number): Usd {
  let total = 0;
  for (const st of s.stations) {
    // Each person is paid for the shift they hold at the week's end (issue #65).
    let sum = 0;
    peopleAt(s, st).forEach((p, i) => {
      if (p.paidThrough >= week) return;
      sum += wageAt(s, st, i);
      p.paidThrough = week;
    });
    if (sum <= 0) continue;
    s.cash -= sum;
    s.ledger.push({ turn: week, kind: 'labor', amount: -sum, note: `Wages, ${st.name}` });
    total += sum;
  }
  return total;
}

// ---------- Overtime (Eric, Dec 18; design 4; issue #54) ----------

/**
 * Switch a station's weekend overtime: 0 none, 1 Saturday, 2 Saturday and Sunday. The station's
 * weekday crew works their own shift hours on those days.
 */
export function setOvertime(s: SimState, st: Station, days: OvertimeDays): void {
  if (days !== 0 && days !== 1 && days !== 2) throw new MoveError('Overtime is 0 (none), 1 (Saturday) or 2 (Saturday and Sunday).');
  if (!isCrewed(st)) throw new MoveError(`${st.name} needs nobody to run it, so it has no overtime.`);
  if (st.crewFrom !== undefined) {
    const host = s.stations.find(x => x.id === st.crewFrom);
    throw new MoveError(`${host?.name ?? st.crewFrom}'s people run ${st.name}. Its overtime is set at ${host?.name ?? st.crewFrom}.`);
  }
  if (days > 0 && (s.crew[st.id] ?? 0) <= 0) throw new MoveError(`Nobody works ${st.name}, so nobody can work overtime there.`);
  const before = s.overtime[st.id] ?? 0;
  if (days === 0) delete s.overtime[st.id];
  else s.overtime[st.id] = days;
  if (before === days) return;
  const what = days === 0 ? 'off' : days === 1 ? 'on for Saturday' : 'on for Saturday and Sunday';
  s.flow.events.push(`Overtime at ${st.name} ${what}.` + (days > 0 ? ` One day costs ${money(overtimePerDay(s, st))}.` : ''));
}

/** What one weekend day of overtime costs for a station's whole crew: a day's pay each, at the overtime rate. */
export function overtimePerDay(s: SimState, st: Station): Usd {
  return round(crewWages(s, st) / SHIFT_DAYS * s.office.rules.overtimeRate);
}

/**
 * Earn the overtime pay for one weekend hour (call once per station per tick, before the clock moves
 * on). Each person in on overtime is paid for the hours of their shift that fall in this hour, at
 * the overtime rate times their own hourly rate (their weekly wage over the station's base hours).
 * People are paid for being in, whether or not work was waiting. Nothing is earned on a weekday.
 */
export function accrueOvertime(s: SimState, st: Station, tick: Tick): void {
  const days = s.overtime[st.id] ?? 0;
  if (days === 0 || !isCrewed(st) || st.hoursPerTurn <= 0) return;
  const hourOfWeek = ((tick % TICKS_PER_WEEK) + TICKS_PER_WEEK) % TICKS_PER_WEEK;
  if (Math.floor(hourOfWeek / 24) < SHIFT_DAYS) return;
  const each = personHours(st, days, tick);
  if (each.day <= 0 && each.second <= 0) return;
  const split = shiftCrew(st, s.crew[st.id] ?? 0);
  let due = 0;
  peopleAt(s, st).forEach((_p, i) => {
    const hours = i < split.day ? each.day : i < split.day + split.second ? each.second : 0;
    due += hours * (wageAt(s, st, i) / st.hoursPerTurn) * s.office.rules.overtimeRate;
  });
  if (due > 0) s.office.overtimeDue[st.id] = (s.office.overtimeDue[st.id] ?? 0) + due;
}

/** Pay the overtime earned in the week that just ended, one 'labor' entry per station. Returns the total. */
export function payOvertime(s: SimState, week: number): Usd {
  let total = 0;
  for (const st of s.stations) {
    const due = round(s.office.overtimeDue[st.id] ?? 0);
    if (due <= 0) continue;
    s.cash -= due;
    s.ledger.push({ turn: week, kind: 'labor', amount: -due, note: `Overtime, ${st.name}` });
    total += due;
  }
  s.office.overtimeDue = {};
  return total;
}

/** Who works each crewed station on which shift and what they cost, for the player's view. */
export function stationLabor(s: SimState): StationLabor[] {
  // A station worked by another station's people has no labor of its own (issue #77).
  return s.stations.filter(st => isCrewed(st) && st.crewFrom === undefined).map(st => {
    const split = shiftCrew(st, s.crew[st.id] ?? 0);
    const line: StationLabor = {
      station: st.id,
      dayShift: split.day,
      secondShift: split.second,
      wagesPerTurn: round(crewWages(s, st)),
      overtimePerDay: overtimePerDay(s, st),
    };
    const shift = nextShift(s, st);
    if (shift !== null) {
      try {
        line.nextHire = { shift, wagePerTurn: shiftWage(s, hireWage(s, st), shift) };
      } catch {
        // The scenario has nobody to hire for this station, so the view offers no next hire.
      }
    }
    return line;
  });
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
    if (!lots.every(l => l.step >= familyOfLot(s, l).route.length)) continue;
    const good = lots.reduce((n, l) => n + l.quantity, 0);
    if (good >= job.quantity) {
      ship(s, job, false);
      continue;
    }
    // Scrap has left the job short (Eric, Dec 18): it waits for the player to ship it short or remake.
    job.status = 'short';
    const scrapped = job.scrappedParts ?? 0;
    s.flow.events.push(
      `${job.id} is short: ${good} of ${job.quantity} ${familyName(s, job.family)} parts are good and at the dock` +
        (scrapped > 0 ? `, ${scrapped} scrapped` : '') + '. It waits to be shipped short or remade.',
    );
  }
}

/**
 * Ship a job with the good parts it has. The customer is invoiced for the parts that ship. A delivery
 * is good on the record only when it is on time and complete; a short one counts against it like a
 * late one. Defects nobody found go with the parts, and the customer reports them later.
 */
function ship(s: SimState, job: Job, short: boolean): void {
  const lots = s.lots.filter(l => l.job === job.id);
  const parts = lots.reduce((n, l) => n + l.quantity, 0);
  const amount = round(parts * job.pricePerPart);
  const dueDay = s.day + s.office.rules.paymentTermsDays;
  job.status = 'shipped';
  job.shippedDay = s.day;
  job.shippedQuantity = parts;
  if (amount > 0) s.receivables.push({ job: job.id, amount, dueDay });
  let escapes = 0;
  for (const l of lots) {
    escapes += s.hiddenDefects[l.id] ?? 0;
    delete s.hiddenDefects[l.id];
    delete s.flow.hidden[l.id];
    delete s.flow.queuedAt[l.id];
    delete s.flow.reworkReturn[l.id];
  }
  if (escapes > 0) {
    s.hiddenEscapes[job.id] = (s.hiddenEscapes[job.id] ?? 0) + escapes;
    s.flow.escapeDue[job.id] = s.day + (s.office.rules.escapeReportDays ?? 10);
  }
  s.lots = s.lots.filter(l => l.job !== job.id);
  if (s.office.yieldBy[job.family] || parts > 0) yieldOf(s, job.family).shipped += parts;
  const late = s.day - job.promiseDay;
  const when = late > 0 ? `${late} day${late === 1 ? '' : 's'} after the promised day ${job.promiseDay}` : late < 0 ? `${-late} day${late === -1 ? '' : 's'} ahead of the promised day ${job.promiseDay}` : `on the promised day`;
  const what = short ? `${parts} of the ${job.quantity} ${familyName(s, job.family)} parts ordered` : `${parts} ${familyName(s, job.family)} parts`;
  s.flow.events.push(
    `Shipped ${job.id}${short ? ' short' : ''} on day ${s.day}, ${when}: ${what} to ${customerName(s, job.customer)}.` +
      (amount > 0 ? ` Invoice ${money(amount)}, due day ${dueDay}.` : ' Nothing to invoice.'),
  );
  recordDelivery(s, job, late <= 0 && !short, short);
}

/** The player's choice to ship a short job as it is (Eric, Dec 18). Refused unless the job is short. */
export function shipShort(s: SimState, jobId: string): void {
  const job = s.jobs.find(j => j.id === jobId);
  if (!job) throw new MoveError(`No job ${jobId}.`);
  if (job.status !== 'short') throw new MoveError(`Job ${jobId} is ${job.status}; only a job that is short at the dock can be shipped short.`);
  ship(s, job, true);
}

/**
 * Customers report the defective parts they received (truth 3: some defects get past every
 * inspection). Called once a game day. Each reported part is credited back at its price: off the
 * invoice if it is still unpaid, else refunded (ledger kind 'credit'). The delivery counts against
 * the record from now on. A customer whose profile says so skips its next order.
 */
export function reportEscapes(s: SimState): void {
  for (const jobId of Object.keys(s.flow.escapeDue)) {
    if ((s.flow.escapeDue[jobId] ?? Infinity) > s.day) continue;
    delete s.flow.escapeDue[jobId];
    const n = s.hiddenEscapes[jobId] ?? 0;
    delete s.hiddenEscapes[jobId];
    const job = s.jobs.find(j => j.id === jobId);
    if (!job || n <= 0) continue;
    job.escapesReported = (job.escapesReported ?? 0) + n;
    yieldOf(s, job.family).escapesReported += n;
    const credit = round(n * job.pricePerPart);
    const open = s.receivables.find(r => r.job === jobId);
    const name = customerName(s, job.customer);
    let how: string;
    if (open) {
      const taken = Math.min(open.amount, credit);
      open.amount = round(open.amount - taken);
      how = `${money(taken)} comes off the invoice, now ${money(open.amount)}`;
      if (open.amount <= 0) s.receivables = s.receivables.filter(r => r !== open);
    } else {
      s.cash -= credit;
      s.ledger.push({ turn: s.turn, kind: 'credit', amount: -credit, job: jobId, note: `${n} defective part${n === 1 ? '' : 's'} returned` });
      how = `${money(credit)} refunded`;
    }
    s.flow.events.push(`Day ${s.day}: ${name} reports ${n} defective part${n === 1 ? '' : 's'} in ${jobId}, shipped day ${job.shippedDay}. ${how}.`);
    const jobs = s.office.deliveryJobs[job.customer] ?? [];
    const at = jobs.indexOf(jobId);
    const list = s.office.deliveries[job.customer] ?? [];
    if (at >= 0 && list[at] === true) {
      list[at] = false;
      rescore(s, job.customer);
    }
    spoilShopDelivery(s, jobId);
    const mark = s.office.marks.find(m => m.job === jobId);
    if (mark) {
      mark.good = false;
      if (!mark.faults.includes('escape')) mark.faults.push('escape');
    }
    if (profileOf(s, job.customer, job.family)?.escapeCostsNextOrder) {
      s.office.skipOffers[job.customer] = (s.office.skipOffers[job.customer] ?? 0) + 1;
    }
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

function recordDelivery(s: SimState, job: Job, good: boolean, short: boolean): void {
  const customer = job.customer;
  const wait = longestWait(s, job.id);
  // Outside a projection the job's waits are done with; a projection reads them after its run.
  if (s.flow.waitFrom === undefined) delete s.flow.waited[job.id];
  if (!s.customers.some(c => c.id === customer)) return;
  // The mark this delivery leaves on the shop's record, with why if it is a bad one (issue #96).
  const daysLate = Math.max(0, (job.shippedDay ?? s.day) - job.promiseDay);
  const mark: DeliveryMark = { job: job.id, customer, day: job.shippedDay ?? s.day, good, faults: [], daysLate };
  if (daysLate > 0) mark.faults.push('late');
  if (short) mark.faults.push('short');
  if (wait) { mark.waitedAt = wait.station; mark.waitedHours = wait.hours; }
  s.office.marks.push(mark);
  if (s.office.marks.length > SCORE_WINDOW) s.office.marks.splice(0, s.office.marks.length - SCORE_WINDOW);
  if (!good) {
    const why = [daysLate > 0 ? `${daysLate} day${daysLate === 1 ? '' : 's'} late` : '', short ? 'short' : ''].filter(Boolean).join(' and ');
    const where = wait ? ` Its longest wait was at ${s.stations.find(st => st.id === wait.station)?.name ?? wait.station}: ${(wait.hours / 24).toFixed(1)} days.` : '';
    s.flow.events.push(`${job.id} counts against the record: shipped ${why}.${where}`);
  }
  const list = (s.office.deliveries[customer] ??= []);
  const jobs = (s.office.deliveryJobs[customer] ??= []);
  list.push(good);
  jobs.push(job.id);
  noteShopDelivery(s, job, good);
  if (list.length > SCORE_WINDOW) {
    const drop = list.length - SCORE_WINDOW;
    list.splice(0, drop);
    jobs.splice(0, drop);
  }
  rescore(s, customer);
}

/** Work a customer's record out again from its deliveries, and move the prices it will accept. */
function rescore(s: SimState, customer: CustomerId): void {
  const rec = s.customers.find(c => c.id === customer);
  if (!rec) return;
  const before = rec.deliveryScore;
  rec.deliveryScore = deliveryScore(s.office.startScore[customer] ?? before, s.office.deliveries[customer] ?? []);
  s.flow.events.push(`${rec.name}: delivery record ${before.toFixed(2)} to ${rec.deliveryScore.toFixed(2)}.`);
  // The price this customer will accept moves with its record, on offers already open too.
  for (const o of s.offers) {
    if (o.customer !== customer) continue;
    const p = profileOf(s, o.customer, o.family);
    if (p) o.maxPricePerPart = maxPrice(s, p);
  }
}

const profileOf = (s: SimState, customer: CustomerId, family: FamilyId): CustomerProfile | undefined =>
  allProfiles(s).find(p => p.customer === customer && p.family === family);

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
  const board = s.office.board;
  const earned = s.office.rules.board?.settings;
  for (const p of allProfiles(s)) {
    const every = Math.max(1, Math.floor(p.everyTurns));
    if (board && earned) {
      // Earned (design 5.7): a client with a strong record orders a week sooner, one with a poor
      // record a week later. With the record where it started the cadence is the profile's own.
      const key = `${p.customer}|${p.family}`;
      if (week < (board.nextOfferWeek[key] ?? p.firstOfferTurn)) continue;
      const score = s.customers.find(c => c.id === p.customer)?.deliveryScore ?? earned.newShopScore;
      const shift = score >= earned.earnedSoonerAt ? -1 : score < earned.earnedSlowerBelow ? 1 : 0;
      board.nextOfferWeek[key] = week + Math.max(1, every + shift);
    } else if (week < p.firstOfferTurn || (week - p.firstOfferTurn) % every !== 0) continue;
    const fam = s.families.find(f => f.id === p.family);
    if (!fam) continue;
    if ((s.office.skipOffers[p.customer] ?? 0) > 0) {
      // No draw is made for an order that is not placed.
      s.office.skipOffers[p.customer] = (s.office.skipOffers[p.customer] ?? 0) - 1;
      s.flow.events.push(`${customerName(s, p.customer)} places no order this time, after the defective parts it reported.`);
      continue;
    }
    s.office.nextOffer += 1;
    const offer: JobOffer = {
      id: `j-${s.office.nextOffer}`,
      customer: p.customer,
      family: p.family,
      quantity: earnedQuantity(s, p, drawQuantity(s, p, fam.partsPerPlate), fam.partsPerPlate),
      needDay: s.day + p.needAfterDays,
      maxPricePerPart: maxPrice(s, p),
      expiresTurn: s.turn + Math.max(1, p.openTurns) - 1,
    };
    s.offers.push(offer);
    s.flow.events.push(`${customerName(s, p.customer)} asks for a quote, ${offer.id}: ${offer.quantity} ${fam.name} parts needed by day ${offer.needDay}. Open through the week ${offer.expiresTurn} review.`);
  }
}

/** Every client's order pattern: the scenario's customers, then buyers who have become clients. */
export function allProfiles(s: SimState): CustomerProfile[] {
  const more = s.office.board?.clientProfiles ?? [];
  return more.length > 0 ? [...s.office.rules.customerProfiles, ...more] : s.office.rules.customerProfiles;
}

/**
 * Earned (design 5.7): a client's order grows with its record with the shop and shrinks with it.
 * Size = 1 + earnedSize x (record - the starting record), kept inside the scenario's range, in whole
 * build plates where the family has one. Unchanged in a shop with no board, or at the starting record.
 */
function earnedQuantity(s: SimState, p: CustomerProfile, quantity: number, partsPerPlate: number | undefined): number {
  const set = s.office.rules.board?.settings;
  if (!s.office.board || !set) return quantity;
  const score = s.customers.find(c => c.id === p.customer)?.deliveryScore ?? set.newShopScore;
  const size = Math.min(set.earnedSizeRange[1], Math.max(set.earnedSizeRange[0], 1 + set.earnedSize * (score - set.newShopScore)));
  if (Math.abs(size - 1) < 1e-9) return quantity;
  if (partsPerPlate !== undefined && partsPerPlate >= 1) return Math.max(1, Math.round((quantity * size) / partsPerPlate)) * partsPerPlate;
  return Math.max(1, Math.round(quantity * size));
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
