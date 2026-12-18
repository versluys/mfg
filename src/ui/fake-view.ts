// STAND-IN. Delete this file once the sim engine (#4) lands and src/ui/source.ts points at it.
//
// A hand-written shop plus a tiny local stepper, so the live floor can be built and watched before
// the sim exists. It follows Option A in docs/design/2026-12-17-starting-shop.md, opening at the
// review of week 4 with the printer about half busy and the support removal and finishing bench
// holding more work than it can do in a week. Every number is a tuning value copied or derived from
// that doc, not a measured figure. None of the logic below is a game rule: there are no defects, every
// quote is won, and stations work in a fixed hourly pattern. The real sim decides all of this.
import type {
  Job, JobOffer, LedgerEntry, Lot, PartFamily, Receivable, ShopMove, ShopView, Station, StationLoad,
} from '../shared/game';
import { TICKS_PER_WEEK } from '../shared/game';
import { weeklyHours } from './quote-math';

const HOURS_PER_WEEK = TICKS_PER_WEEK;

const stations: Station[] = [
  { id: 'printer', name: 'LPBF printer', kind: 'machine', process: 'print', hoursPerTurn: 140, setupHours: 3, batchSize: 1, needsOperator: false, costPerTurn: 2800, purchasePrice: 25000 },
  { id: 'depowder', name: 'Depowder', kind: 'bench', process: 'depowder', hoursPerTurn: 8, setupHours: 0.5, batchSize: 1, needsOperator: true, costPerTurn: 0 },
  { id: 'furnace', name: 'Stress relief furnace', kind: 'furnace', process: 'stress-relief', hoursPerTurn: 50, setupHours: 0.5, batchSize: 12, cycleHours: 10, needsOperator: false, costPerTurn: 150, purchasePrice: 25000 },
  { id: 'saw', name: 'Bandsaw', kind: 'bench', process: 'saw', hoursPerTurn: 8, setupHours: 0.5, batchSize: 1, needsOperator: true, costPerTurn: 0 },
  { id: 'bench', name: 'Support removal and finishing bench', kind: 'bench', process: 'finish', hoursPerTurn: 40, setupHours: 0, batchSize: 1, needsOperator: true, costPerTurn: 1500, purchasePrice: 2000 },
  { id: 'mill', name: '3-axis mill', kind: 'machine', process: 'machine', hoursPerTurn: 40, setupHours: 2, batchSize: 1, needsOperator: true, costPerTurn: 2300, purchasePrice: 15000 },
  { id: 'inspection', name: 'Inspection', kind: 'inspection', process: 'inspect', hoursPerTurn: 15, setupHours: 0.25, batchSize: 1, needsOperator: true, costPerTurn: 0, purchasePrice: 3000 },
];

function route(print: [number, number], saw: number, finish: [number, number], mill: [number, number], inspect: number): PartFamily['route'] {
  return [
    { process: 'print', hoursPerPart: print[0], baseDefectRate: print[1], onDefect: 'scrap', required: true },
    { process: 'depowder', hoursPerPart: 0.1, baseDefectRate: 0, onDefect: 'scrap', required: true },
    { process: 'stress-relief', hoursPerPart: 0, baseDefectRate: 0, onDefect: 'scrap', required: true },
    { process: 'saw', hoursPerPart: saw, baseDefectRate: 0.01, onDefect: 'scrap', required: true },
    { process: 'finish', hoursPerPart: finish[0], baseDefectRate: finish[1], onDefect: 'rework', reworkToStep: 4, required: true },
    { process: 'machine', hoursPerPart: mill[0], baseDefectRate: mill[1], onDefect: 'scrap', required: true },
    { process: 'inspect', hoursPerPart: inspect, baseDefectRate: 0, onDefect: 'scrap', required: true },
  ];
}

const families: PartFamily[] = [
  { id: 'manifold', name: 'Manifold block', materialCostPerPart: 45, route: route([5.0, 0.03], 0.25, [0.75, 0.02], [2.0, 0.04], 0.5) },
  { id: 'bracket', name: 'Topology bracket', materialCostPerPart: 25, route: route([2.5, 0.05], 0.15, [1.75, 0.04], [0.5, 0.02], 0.4) },
  { id: 'nozzle', name: 'Fluid nozzle', materialCostPerPart: 30, route: route([3.2, 0.04], 0.15, [1.25, 0.03], [1.0, 0.03], 0.75) },
];

/** Offers the stand-in cycles through, one table row per new offer. */
const OFFER_TABLE: Omit<JobOffer, 'id' | 'needDay' | 'expiresTurn' | 'maxPricePerPart'>[] = [
  { customer: 'industrial', family: 'bracket', quantity: 24 },
  { customer: 'process', family: 'nozzle', quantity: 10 },
  { customer: 'hydraulic', family: 'manifold', quantity: 12 },
  { customer: 'industrial', family: 'bracket', quantity: 36 },
];

interface FakeState {
  view: ShopView;
  progress: Record<string, number>;
  worked: Record<string, number>;
  /** Shift hours already used this week, per operator station. */
  shiftUsed: Record<string, number>;
  queueAtWeekStart: Record<string, number>;
  cashAtWeekStart: number;
  weekNotes: string[];
  nextId: number;
  hired: number;
}

function familyOf(v: ShopView, job: string): PartFamily | undefined {
  return v.families.find(f => f.id === v.jobs.find(j => j.id === job)?.family);
}

function lotHours(v: ShopView, lot: Lot, st: Station): number {
  const step = familyOf(v, lot.job)?.route[lot.step];
  if (!step) return 0;
  if (st.cycleHours !== undefined && st.batchSize > 1) return st.setupHours + Math.ceil(lot.quantity / st.batchSize) * st.cycleHours;
  return Math.max(0.5, st.setupHours + lot.quantity * step.hoursPerPart);
}

function computeLoads(s: FakeState): StationLoad[] {
  const v = s.view;
  return v.stations.map(st => {
    let queueHours = 0;
    for (const lot of v.lots.filter(l => l.station === st.id)) queueHours += lotHours(v, lot, st) - (s.progress[lot.id] ?? 0);
    const prev = v.loads.find(l => l.station === st.id);
    return { station: st.id, queueHours: Math.max(0, queueHours), utilization: prev?.utilization ?? 0 };
  });
}

function bottleneckOf(v: ShopView): string | null {
  let best: string | null = null, ratio = 0;
  for (const l of v.loads) {
    const st = v.stations.find(x => x.id === l.station);
    const cap = st ? weeklyHours(v, st) : 0;
    if (!st || cap <= 0) continue;
    const r = l.queueHours / cap;
    if (r > ratio) { ratio = r; best = st.id; }
  }
  return best;
}

function pickStation(v: ShopView, process: string): Station | undefined {
  const options = v.stations.filter(st => st.process === process);
  let best = options[0];
  for (const st of options) {
    const q = v.loads.find(l => l.station === st.id)?.queueHours ?? 0;
    const qb = v.loads.find(l => l.station === best?.id)?.queueHours ?? 0;
    if (q < qb) best = st;
  }
  return best;
}

/** Whether a station works during the hour starting at tick. A fixed pattern, not a rule. */
function works(s: FakeState, st: Station, tick: number): boolean {
  const hpt = st.hoursPerTurn;
  if (hpt <= 0) return false;
  if (!st.needsOperator) {
    const t = tick % HOURS_PER_WEEK;
    return Math.floor(((t + 1) * hpt) / HOURS_PER_WEEK) > Math.floor((t * hpt) / HOURS_PER_WEEK);
  }
  const hourOfWeek = tick % HOURS_PER_WEEK;
  const dow = Math.floor(hourOfWeek / 24), hod = hourOfWeek % 24;
  if (dow >= 5 || hod < 8 || hod >= 16) return false;
  const k = dow * 8 + (hod - 8);
  const used = s.shiftUsed[st.id] ?? 0;
  return used < hpt && Math.floor(((k + 1) * hpt) / 40) > Math.floor((k * hpt) / 40);
}

function moveOn(s: FakeState, lot: Lot): void {
  const v = s.view;
  const fam = familyOf(v, lot.job);
  v.lots = v.lots.filter(l => l.id !== lot.id);
  delete s.progress[lot.id];
  if (!fam) return;
  const step = lot.step + 1;
  const day = Math.floor(v.tick / 24);
  if (step >= fam.route.length) {
    if (v.lots.some(l => l.job === lot.job)) return;
    const job = v.jobs.find(j => j.id === lot.job);
    if (!job) return;
    job.status = 'shipped';
    job.shippedDay = day;
    const amount = job.quantity * job.pricePerPart;
    v.receivables = [...v.receivables, { job: job.id, amount, dueDay: day + 30 }];
    const diff = job.promiseDay - day;
    const when = diff > 0 ? `${diff} days before promise day ${job.promiseDay}` : diff === 0 ? `on promise day ${job.promiseDay}` : `${-diff} days after promise day ${job.promiseDay}`;
    s.weekNotes.push(`Job ${job.id} shipped ${job.quantity} ${fam.name.toLowerCase()} parts on day ${day}, ${when}. $${amount.toLocaleString('en-US')} is due on day ${day + 30} (net-30).`);
    return;
  }
  const next = pickStation(v, fam.route[step]?.process ?? '');
  v.lots = [...v.lots, { ...lot, step, station: next?.id ?? null }];
}

function endWeek(s: FakeState): void {
  const v = s.view;
  const turn = v.turn;
  const entries: LedgerEntry[] = [];
  for (const st of v.stations) {
    if (st.costPerTurn > 0) entries.push({ turn, kind: st.needsOperator && st.kind === 'bench' ? 'labor' : 'station', amount: -st.costPerTurn, note: st.name });
  }
  entries.push({ turn, kind: 'station', amount: -v.overheadPerTurn, note: 'Overhead: rent and utilities' });
  if (s.hired > 0) entries.push({ turn, kind: 'labor', amount: -1500 * s.hired, note: 'Hired people' });
  const weekEndDay = Math.floor(v.tick / 24);
  const due = v.receivables.filter(r => r.dueDay <= weekEndDay);
  for (const r of due) {
    entries.push({ turn, kind: 'receipt', amount: r.amount, job: r.job });
    const job = v.jobs.find(j => j.id === r.job);
    if (job) job.status = 'paid';
    s.weekNotes.push(`Received $${r.amount.toLocaleString('en-US')} for job ${r.job}, due day ${r.dueDay}.`);
  }
  v.receivables = v.receivables.filter(r => !due.includes(r));
  v.ledger = [...v.ledger, ...entries];
  v.cash += entries.reduce((a, e) => a + e.amount, 0);

  const loads = computeLoads(s).map(l => {
    const st = v.stations.find(x => x.id === l.station);
    const cap = st ? weeklyHours(v, st) : 0;
    return { ...l, utilization: cap > 0 ? Math.min(1, (s.worked[l.station] ?? 0) / cap) : 0 };
  });
  v.loads = loads;
  const events: string[] = [];
  for (const st of v.stations) {
    const w = s.worked[st.id] ?? 0, q = loads.find(l => l.station === st.id)?.queueHours ?? 0;
    const q0 = s.queueAtWeekStart[st.id] ?? 0;
    const cap = weeklyHours(v, st);
    events.push(`${st.name} worked ${w} of ${cap} h (${cap ? Math.round((w / cap) * 100) : 0}%). Queue ${q0.toFixed(1)} h at week start, ${q.toFixed(1)} h at week end.`);
  }
  events.push(...s.weekNotes);
  const out = entries.filter(e => e.amount < 0).reduce((a, e) => a + e.amount, 0);
  const material = v.ledger.filter(e => e.turn === turn && e.kind === 'material').reduce((a, e) => a + e.amount, 0);
  const change = v.cash - s.cashAtWeekStart;
  events.push(`Cash ${change < 0 ? 'fell' : 'rose'} $${Math.abs(change).toLocaleString('en-US')}, from $${s.cashAtWeekStart.toLocaleString('en-US')} to $${v.cash.toLocaleString('en-US')}. Weekly costs $${(-out).toLocaleString('en-US')}${material ? `; material $${Math.abs(material).toLocaleString('en-US')}` : ''}.`);
  v.lastTurnEvents = events;

  v.turn = turn + 1;
  v.day = weekEndDay;
  v.phase = 'week-review';
  v.offers = v.offers.filter(o => o.expiresTurn >= v.turn);
  for (let i = 0; i < 2; i++) {
    const row = OFFER_TABLE[(v.turn * 2 + i) % OFFER_TABLE.length];
    if (row) v.offers.push({ ...row, id: `O${s.nextId++}`, needDay: v.day + 35 + i * 7, expiresTurn: v.turn + 1 });
  }
  v.bottleneck = bottleneckOf(v);
  s.worked = {};
  s.shiftUsed = {};
  s.weekNotes = [];
  s.cashAtWeekStart = v.cash;
  s.queueAtWeekStart = Object.fromEntries(loads.map(l => [l.station, l.queueHours]));
}

function stepHour(s: FakeState): void {
  const v = s.view;
  for (const st of v.stations) {
    if (!works(s, st, v.tick)) continue;
    const head = v.lots.find(l => l.station === st.id);
    if (!head) continue;
    // Each person at an operator station adds an hour of work per shift hour; no crew, no work.
    const people = st.needsOperator ? Math.max(0, v.crew[st.id] ?? 0) : 1;
    if (people === 0) continue;
    s.worked[st.id] = (s.worked[st.id] ?? 0) + people;
    if (st.needsOperator) s.shiftUsed[st.id] = (s.shiftUsed[st.id] ?? 0) + 1;
    s.progress[head.id] = (s.progress[head.id] ?? 0) + people;
    if ((s.progress[head.id] ?? 0) >= lotHours(v, head, st)) moveOn(s, head);
  }
  v.tick += 1;
  v.day = Math.floor(v.tick / 24);
  v.loads = computeLoads(s);
  v.bottleneck = bottleneckOf(v);
  if (v.tick % HOURS_PER_WEEK === 0) endWeek(s);
}

function initial(): FakeState {
  const jobs: Job[] = [
    { id: 'J1', offer: 'O1', customer: 'hydraulic', family: 'manifold', quantity: 12, pricePerPart: 650, promiseDay: 35, status: 'shipped', shippedDay: 26 },
    { id: 'J2', offer: 'O2', customer: 'industrial', family: 'bracket', quantity: 24, pricePerPart: 380, promiseDay: 28, status: 'released' },
    { id: 'J3', offer: 'O3', customer: 'hydraulic', family: 'manifold', quantity: 12, pricePerPart: 650, promiseDay: 49, status: 'released' },
    { id: 'J4', offer: 'O4', customer: 'process', family: 'nozzle', quantity: 10, pricePerPart: 520, promiseDay: 42, status: 'released' },
    { id: 'J5', offer: 'O5', customer: 'industrial', family: 'bracket', quantity: 24, pricePerPart: 380, promiseDay: 49, status: 'released' },
    { id: 'J6', offer: 'O6', customer: 'process', family: 'nozzle', quantity: 10, pricePerPart: 520, promiseDay: 70, status: 'won' },
  ];
  const lots: Lot[] = [
    { id: 'L2', job: 'J2', step: 4, quantity: 24, station: 'bench', knownDefects: 0 },
    { id: 'L4', job: 'J4', step: 4, quantity: 10, station: 'bench', knownDefects: 0 },
    { id: 'L3', job: 'J3', step: 5, quantity: 12, station: 'mill', knownDefects: 0 },
    { id: 'L5', job: 'J5', step: 0, quantity: 24, station: 'printer', knownDefects: 0 },
  ];
  const ledger: LedgerEntry[] = [];
  for (let turn = 1; turn <= 4; turn++) {
    ledger.push(
      { turn, kind: 'station', amount: -2800, note: 'LPBF printer' },
      { turn, kind: 'station', amount: -150, note: 'Stress relief furnace' },
      { turn, kind: 'station', amount: -2300, note: '3-axis mill and machinist' },
      { turn, kind: 'station', amount: -1200, note: 'Overhead: rent and utilities' },
      { turn, kind: 'labor', amount: -1500, note: 'Support removal and finishing bench' },
    );
  }
  ledger.push(
    { turn: 1, kind: 'material', amount: -540, job: 'J1' },
    { turn: 1, kind: 'material', amount: -600, job: 'J2' },
    { turn: 2, kind: 'material', amount: -300, job: 'J4' },
    { turn: 3, kind: 'material', amount: -540, job: 'J3' },
    { turn: 4, kind: 'material', amount: -600, job: 'J5' },
  );
  const receivables: Receivable[] = [{ job: 'J1', amount: 7800, dueDay: 56 }];
  const utilization: Record<string, number> = { printer: 0.55, depowder: 0.35, furnace: 0.4, saw: 0.5, bench: 1, mill: 0.75, inspection: 0.6 };
  const view: ShopView = {
    turn: 5, day: 28, tick: 4 * HOURS_PER_WEEK, phase: 'week-review', seed: 20261217,
    cash: 70000 + ledger.reduce((a, e) => a + e.amount, 0),
    stations: stations.map(st => ({ ...st })), crew: { depowder: 1, saw: 1, bench: 1, mill: 1, inspection: 1 }, overheadPerTurn: 1200, families,
    offers: [
      { id: 'O7', customer: 'industrial', family: 'bracket', quantity: 24, needDay: 63, expiresTurn: 6 },
      { id: 'O8', customer: 'hydraulic', family: 'manifold', quantity: 12, needDay: 70, expiresTurn: 6 },
    ],
    jobs, lots,
    loads: stations.map(st => ({ station: st.id, queueHours: 0, utilization: utilization[st.id] ?? 0 })),
    bottleneck: null,
    inspectionSampling: { inspection: 1 },
    customers: [
      { id: 'hydraulic', name: 'Hydraulic equipment builder', deliveryScore: 1 },
      { id: 'industrial', name: 'Industrial equipment maker', deliveryScore: 0.8 },
      { id: 'process', name: 'Process equipment maker', deliveryScore: 0.8 },
    ],
    ledger, receivables,
    lastTurnEvents: [
      'Support removal and finishing bench worked 40 of 40 h (100%). Queue 31.5 h at week start, 54.5 h at week end.',
      'LPBF printer worked 77 of 140 h (55%). Queue 0.0 h at week start, 63.0 h at week end.',
      '3-axis mill worked 30 of 40 h (75%). Queue 0.0 h at week start, 26.0 h at week end.',
      'Job J1 shipped 12 manifold block parts on day 26, 9 days before promise day 35. $7,800 is due on day 56 (net-30).',
      'Released job J5: 24 topology brackets. Material paid: $600.',
      'Cash fell $8,550, from $44,170 to $35,620. Weekly costs $7,950; material $600.',
    ],
  };
  const s: FakeState = { view, progress: {}, worked: {}, shiftUsed: {}, queueAtWeekStart: {}, cashAtWeekStart: view.cash, weekNotes: [], nextId: 10, hired: 0 };
  view.loads = computeLoads(s);
  view.bottleneck = bottleneckOf(view);
  s.queueAtWeekStart = Object.fromEntries(view.loads.map(l => [l.station, l.queueHours]));
  return s;
}

const state = initial();
const moves: ShopMove[] = [];

function apply(s: FakeState, move: ShopMove): void {
  const v = s.view;
  switch (move.type) {
    case 'quote': {
      // Stand-in only: every quote is won at once. The real sim decides awards.
      const offer = v.offers.find(o => o.id === move.offer);
      if (!offer) return;
      v.offers = v.offers.filter(o => o.id !== offer.id);
      v.jobs = [...v.jobs, { id: `J${s.nextId++}`, offer: offer.id, customer: offer.customer, family: offer.family, quantity: offer.quantity, pricePerPart: move.pricePerPart, promiseDay: move.promiseDay, status: 'won' }];
      return;
    }
    case 'release': {
      const job = v.jobs.find(j => j.id === move.job);
      const fam = families.find(f => f.id === job?.family);
      if (!job || !fam || job.status !== 'won') return;
      job.status = 'released';
      const first = pickStation(v, fam.route[0]?.process ?? '');
      let left = job.quantity;
      while (left > 0) {
        const q = Math.min(left, Math.max(1, move.lotSize));
        v.lots = [...v.lots, { id: `L${s.nextId++}`, job: job.id, step: 0, quantity: q, station: first?.id ?? null, knownDefects: 0 }];
        left -= q;
      }
      const amount = job.quantity * fam.materialCostPerPart;
      v.ledger = [...v.ledger, { turn: v.turn, kind: 'material', amount: -amount, job: job.id }];
      v.cash -= amount;
      s.weekNotes.push(`Released job ${job.id}: ${job.quantity} ${fam.name.toLowerCase()} parts. Material paid: $${amount.toLocaleString('en-US')}.`);
      break;
    }
    case 'set-sampling':
      v.inspectionSampling = { ...v.inspectionSampling, [move.station]: move.share };
      return;
    case 'reorder-queue': {
      const at = v.lots.filter(l => l.station === move.station);
      const rest = v.lots.filter(l => l.station !== move.station);
      const ordered = move.lots.map(id => at.find(l => l.id === id)).filter((l): l is Lot => !!l);
      v.lots = [...rest, ...ordered, ...at.filter(l => !move.lots.includes(l.id))];
      break;
    }
    case 'buy-station': {
      const st = { ...move.station, id: `${move.station.id}-${s.nextId++}` };
      v.stations = [...v.stations, st];
      v.loads = [...v.loads, { station: st.id, queueHours: 0, utilization: 0 }];
      const price = st.purchasePrice ?? 0;
      v.ledger = [...v.ledger, { turn: v.turn, kind: 'purchase', amount: -price, note: st.name }];
      v.cash -= price;
      s.weekNotes.push(`Bought ${st.name} for $${price.toLocaleString('en-US')}.`);
      break;
    }
    case 'hire-operator': {
      v.crew = { ...v.crew, [move.station]: (v.crew[move.station] ?? 0) + 1 };
      s.hired += 1;
      const st = v.stations.find(x => x.id === move.station);
      s.weekNotes.push(`Hired a person for ${st?.name ?? move.station} at $1,500 a week.`);
      break;
    }
    case 'end-turn':
      v.phase = 'running';
      return;
  }
  v.loads = computeLoads(s);
  v.bottleneck = bottleneckOf(v);
}

export const fakeSource = {
  standIn: true as const,
  view: (): ShopView => state.view,
  submit(move: ShopMove): void {
    moves.push(move);
    apply(state, move);
  },
  step(hours: number): void {
    for (let i = 0; i < hours && state.view.phase === 'running'; i++) stepHour(state);
  },
  moves: (): readonly ShopMove[] => moves,
};
