// Designer checks on Option A: labels, structure and the ratios the cast is meant to teach.
// These test the numbers, not the rules. Sim's queueing, yield and cash rules are tested elsewhere.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { StartingShop } from '../shared/game';
import {
  optionA,
  optionABoard,
  optionABuyerProfiles,
  optionABuyers,
  optionACrew,
  optionACustomerProfiles,
  optionAHireOptions,
  optionAHirePool,
  optionAOpeningOffers,
  optionAPlates,
  optionARivals,
  optionASettings,
  optionAWages,
} from './index';

const shop: StartingShop = optionA;
const profiles = optionACustomerProfiles;
const stationFor = (process: string) => shop.stations.find((s) => s.process === process);

/** Average weekly demand in parts per family, from the customer cadences. */
function weeklyDemand(): Record<string, number> {
  const d: Record<string, number> = {};
  for (const p of profiles) d[p.family] = (d[p.family] ?? 0) + p.quantity / p.everyTurns;
  return d;
}

/** Hours per week each station needs for a given weekly demand, excluding family-change setups. */
function stationHours(demand: Record<string, number>): Record<string, number> {
  const h: Record<string, number> = {};
  for (const f of shop.families) {
    const qty = demand[f.id] ?? 0;
    for (const step of f.route) {
      const st = stationFor(step.process)!;
      const perPart =
        st.cycleHours !== undefined ? st.cycleHours / (step.partsPerLoad ?? st.batchSize) : step.hoursPerPart;
      h[st.id] = (h[st.id] ?? 0) + qty * perPart;
    }
  }
  return h;
}

const utilization = (hours: Record<string, number>) =>
  Object.fromEntries(shop.stations.map((s) => [s.id, (hours[s.id] ?? 0) / s.hoursPerTurn]));

/**
 * Station hours with shared people counted once: a station with no people of its own (the bandsaw,
 * crewFrom) puts its hours on the station whose people run it, because they are the same person's hours.
 */
function peopleHours(hours: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of shop.stations) {
    const to = s.crewFrom ?? s.id;
    out[to] = (out[to] ?? 0) + (hours[s.id] ?? 0);
  }
  return out;
}
const peopleStations = shop.stations.filter((s) => s.needsOperator && s.crewFrom === undefined);
/** Families printed on a build plate, and the one cut from bar. */
const printed = shop.families.filter((f) => f.partsPerPlate !== undefined);
const billet = shop.families.filter((f) => f.partsPerPlate === undefined);
const only = (demand: Record<string, number>, fams: typeof shop.families) =>
  Object.fromEntries(Object.entries(demand).filter(([id]) => fams.some((f) => f.id === id)));

describe('Option A data', () => {
  it('labels every number as tuning or sourced', () => {
    for (const file of ['option-a.ts']) {
      const src = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
      src.split('\n').forEach((line, i) => {
        // Strip string literals (names like '3-axis mill' or '316L'), then comments.
        const code = (line.replace(/'[^']*'/g, "''").split('//')[0] ?? '');
        if (/^\s*(\/\*|\*)/.test(line)) return; // block comment prose
        if (/\b\d[\d_]*(\.\d+)?\b/.test(code)) {
          expect(line, `${file}:${i + 1} has an unlabeled number`).toMatch(/\/\/ .*\b(tuning|sourced)\b/);
        }
      });
    }
  });

  it('gives every route step a station and valid indices', () => {
    for (const f of shop.families) {
      f.route.forEach((step) => {
        const st = stationFor(step.process);
        expect(st, `${f.id}: no station runs ${step.process}`).toBeDefined();
        if (step.onDefect === 'rework') {
          expect(step.reworkToStep).toBeGreaterThanOrEqual(0);
          expect(step.reworkToStep).toBeLessThan(f.route.length);
        }
        if (st!.kind === 'inspection') expect(step.catchRate).toBeGreaterThan(0);
        if (st!.cycleHours !== undefined) expect(step.partsPerLoad).toBe(optionAPlates[f.id]!.partsPerPlate);
        // A station run by another's people names a station that has people.
        if (st!.crewFrom !== undefined) expect(shop.crew[st!.crewFrom]).toBeGreaterThan(0);
        expect(step.baseDefectRate).toBeGreaterThanOrEqual(0);
        expect(step.baseDefectRate).toBeLessThan(1);
      });
    }
    for (const id of Object.keys(shop.crew)) expect(shop.stations.some((s) => s.id === id)).toBe(true);
    for (const id of Object.keys(optionAWages)) expect(shop.crew[id]).toBeGreaterThan(0);
    for (const id of Object.keys(optionASettings.inspectionSampling))
      expect(shop.stations.find((s) => s.id === id)?.kind).toBe('inspection');
    for (const f of printed) {
      expect(optionAPlates[f.id]).toBeDefined();
      expect(f.partsPerPlate, `${f.id}: contract partsPerPlate`).toBe(optionAPlates[f.id]!.partsPerPlate);
    }
    for (const f of billet) expect(optionAPlates[f.id], `${f.id}: no plate`).toBeUndefined();
    for (const p of profiles) {
      expect(shop.families.some((f) => f.id === p.family)).toBe(true);
      expect(shop.customers.some((c) => c.id === p.customer)).toBe(true);
    }
  });

  it('printed work: the technician is the busiest person and the printer is about half full', () => {
    // The steady book of printed parts. The technician's hours are the bench's and the bandsaw's together.
    const u = utilization(peopleHours(stationHours(only(weeklyDemand(), printed))));
    const busiest = Object.entries(u).sort((a, b) => b[1] - a[1])[0]![0];
    expect(busiest).toBe('bench');
    expect(u.printer).toBeGreaterThan(0.45);
    expect(u.printer).toBeLessThan(0.6);
    expect(u.bench).toBeGreaterThan(0.75);
    expect(u.bench).toBeLessThan(1);
    expect(u.mill).toBeLessThan(0.6);
  });

  it('billet work (Eric, Dec 18): cut from bar, milled and inspected, and it fills the mill', () => {
    expect(billet.map((f) => f.id)).toEqual(['portblock']);
    const fam = billet[0]!;
    expect(fam.route.map((r) => r.process)).toEqual(['saw', 'machining', 'inspection']);
    expect(fam.route.some((r) => r.process === 'print' || r.process === 'stress-relief' || r.process === 'bench')).toBe(false);
    // Taken on top of the printed book, the billet client's orders put the mill over a week of its
    // one machinist, while the printer and the furnace see none of it.
    const printedOnly = utilization(peopleHours(stationHours(only(weeklyDemand(), printed))));
    const all = utilization(peopleHours(stationHours(weeklyDemand())));
    expect(all.mill).toBeGreaterThan(1);
    expect(all.mill! - printedOnly.mill!).toBeGreaterThan(0.4);
    expect(all.printer).toBe(printedOnly.printer);
    expect(all.furnace).toBe(printedOnly.furnace);
    // The technician gives it only the minutes at the saw.
    expect(all.bench! - printedOnly.bench!).toBeLessThan(0.1);
    // One client buys it, and that client buys nothing else.
    const buyers = profiles.filter((p) => p.family === fam.id).map((p) => p.customer);
    expect(buyers).toEqual(['fluidpower']);
    expect(profiles.filter((p) => p.customer === 'fluidpower').map((p) => p.family)).toEqual([fam.id]);
    expect(shop.jobs.some((j) => j.family === fam.id)).toBe(false);
  });

  it('the bandsaw (Eric, Dec 18) is its own station, run by the bench\u2019s people, and every printed part is cut off there', () => {
    const saw = stationFor('saw')!;
    expect(saw).toMatchObject({ id: 'saw', crewFrom: 'bench', peoplePerShift: 1, needsOperator: true });
    expect(saw.hoursPerTurn).toBe(stationFor('bench')!.hoursPerTurn);
    // No people, wage or hire option of its own.
    expect(shop.crew.saw).toBeUndefined();
    expect(optionAWages.saw).toBeUndefined();
    expect(optionAHireOptions.some((o) => o.station === 'saw')).toBe(false);
    for (const f of printed) {
      const cut = f.route.find((r) => r.label === 'saw off plate')!;
      expect(cut.process, f.id).toBe('saw');
      // After stress relief, before support removal.
      const at = f.route.indexOf(cut);
      expect(f.route[at - 1]!.process).toBe('stress-relief');
      expect(f.route[at + 1]!.process).toBe('bench');
    }
    expect(stationFor('bench')!.name).not.toMatch(/saw/i);
  });

  it('full printer, even mix: every people station is over capacity before the printer is', () => {
    const perPartPrint = printed.map((f) => f.route[0]!.hoursPerPart);
    const each = stationFor('print')!.hoursPerTurn / perPartPrint.reduce((a, b) => a + b, 0);
    const u = utilization(peopleHours(stationHours(Object.fromEntries(printed.map((f) => [f.id, each])))));
    for (const s of peopleStations) expect(u[s.id], s.id).toBeGreaterThan(1);
    expect(u.furnace).toBeLessThan(1);
  });

  it('shifts (Eric, Dec 18): every people station has room for at least one, and the starting crew fits the day shift', () => {
    for (const st of shop.stations) {
      if (!st.needsOperator) {
        expect(st.peoplePerShift, `${st.id} needs no operator`).toBeUndefined();
        continue;
      }
      expect(st.peoplePerShift, `${st.id} people per shift`).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(st.peoplePerShift)).toBe(true);
      expect(shop.crew[st.id] ?? 0, `${st.id} starting crew`).toBeLessThanOrEqual(st.peoplePerShift!);
    }
    const room = Object.fromEntries(shop.stations.filter((s) => s.needsOperator).map((s) => [s.id, s.peoplePerShift]));
    expect(room).toEqual({ saw: 1, bench: 2, mill: 1, inspection: 1 });
  });

  it('second shift pays 20% more and overtime one and a half times (Eric, Dec 18; FLSA floor)', () => {
    expect(optionASettings.secondShiftPremium).toBe(0.2);
    expect(optionASettings.overtimeRate).toBe(1.5);
    // A second-shift machinist: $2,040 a week. Their Saturday: $612.
    const machinist = optionAHireOptions.find((o) => o.station === 'mill')!.wagePerTurn;
    const second = machinist * (1 + optionASettings.secondShiftPremium);
    expect(second).toBeCloseTo(2_040, 6);
    expect((second / 5) * optionASettings.overtimeRate).toBeCloseTo(612, 6);
    // Per hour a second-shift hire is cheaper than overtime; overtime is for work that will not last.
    const mill = shop.stations.find((s) => s.id === 'mill')!;
    expect(second / mill.hoursPerTurn).toBeLessThan((machinist / mill.hoursPerTurn) * optionASettings.overtimeRate);
  });

  it('the crew by name (Eric, Dec 18): one named person for each starting person, and seven to hire for each role', () => {
    for (const [station, n] of Object.entries(shop.crew)) {
      expect(optionACrew[station]?.length ?? 0, `${station} starting people`).toBe(n);
    }
    expect(optionACrew.inspection![0]).toMatchObject({ owner: true });
    for (const opt of optionAHireOptions) {
      const pool = optionAHirePool[opt.station] ?? [];
      expect(pool.length, `${opt.role} pool`).toBeGreaterThanOrEqual(7);
      for (const p of pool) expect(p.role).toBe(opt.role);
    }
    const everyone = [...Object.values(optionACrew).flat(), ...Object.values(optionAHirePool).flat()];
    const names = everyone.map((p) => p.name);
    expect(new Set(names).size, 'names are unique').toBe(names.length);
    for (const p of everyone) {
      expect(p.name.trim().length).toBeGreaterThan(0);
      expect(Number.isInteger(p.yearsExperience) && p.yearsExperience >= 0 && p.yearsExperience <= 45, `${p.name} years`).toBe(true);
    }
    // Only the owner is the owner, and nobody can hire another one.
    expect(everyone.filter((p) => p.owner).length).toBe(1);
  });

  it('yield numbers (issue #76): rates rise with load and changeovers, and what can be reworked is', () => {
    expect(optionASettings.defectLoadRise).toBeGreaterThan(0);
    expect(optionASettings.changeoverDefectFactor).toBeGreaterThan(1);
    expect(optionASettings.escapeReportDays).toBeGreaterThan(0);
    for (const fam of shop.families) {
      for (const [i, step] of fam.route.entries()) {
        // Even a station worked flat out, straight after a changeover, leaves most parts good.
        const worst = step.baseDefectRate * (1 + optionASettings.defectLoadRise) * optionASettings.changeoverDefectFactor;
        expect(worst, `${fam.id} ${step.label}`).toBeLessThan(0.25);
        if (step.onDefect === 'rework') {
          // Rework returns to the same step or an earlier one, never forward past the defect.
          expect(step.reworkToStep, `${fam.id} ${step.label}`).toBeDefined();
          expect(step.reworkToStep!).toBeLessThanOrEqual(i);
        }
        // Truth 3: no inspection finds everything.
        if (step.catchRate !== undefined) expect(step.catchRate).toBeLessThan(1);
      }
      // A printed defect and a machined one cannot be put right: metal is missing or in the wrong place.
      expect(fam.route.find((r) => r.process === 'machining')!.onDefect).toBe('scrap');
      if (fam.partsPerPlate === undefined) continue;
      expect(fam.route.find((r) => r.process === 'print')!.onDefect).toBe('scrap');
      // Support removal leaves marks a technician can dress out by hand.
      expect(fam.route.find((r) => r.label === 'support removal and hand finish')!.onDefect).toBe('rework');
    }
  });

  it('clients have company names (Eric, Dec 18), each with what the company makes beside it', () => {
    const names = shop.customers.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const c of shop.customers) {
      expect(c.name.trim().length, `${c.id} name`).toBeGreaterThan(0);
      expect(c.business?.trim().length ?? 0, `${c.id} business`).toBeGreaterThan(0);
      expect(c.name).not.toBe(c.business);
    }
  });

  it('opening book clears fixed costs and material, but the cash cushion is thin before net-30 receipts', () => {
    const d = weeklyDemand();
    let revenue = 0;
    let material = 0;
    for (const p of profiles) revenue += (p.quantity / p.everyTurns) * p.maxPricePerPart;
    for (const f of shop.families) material += (d[f.id] ?? 0) * f.materialCostPerPart;
    const fixed =
      shop.overheadPerTurn +
      shop.stations.reduce((a, s) => a + s.costPerTurn, 0) +
      Object.entries(shop.crew).reduce((a, [id, n]) => a + n * (optionAWages[id] ?? 0), 0);
    expect(revenue - material - fixed).toBeGreaterThan(0);
    // Weeks of fixed burn the starting cash covers: under 10, while the first receipt comes near week 7.
    expect(shop.cash / (fixed + material)).toBeLessThan(10);
  });

  it('opening book: 3 to 5 won jobs of known families and customers, due in weeks 2 to 6', () => {
    // Week n is days 7(n-1) to 7n-1, so weeks 2 to 6 are days 7 to 41.
    expect(shop.jobs.length).toBeGreaterThanOrEqual(3);
    expect(shop.jobs.length).toBeLessThanOrEqual(5);
    for (const j of shop.jobs) {
      expect(j.status).toBe('won');
      expect(shop.families.some((f) => f.id === j.family), `${j.id}: unknown family ${j.family}`).toBe(true);
      expect(shop.customers.some((c) => c.id === j.customer), `${j.id}: unknown customer ${j.customer}`).toBe(true);
      expect(j.promiseDay).toBeGreaterThanOrEqual(7);
      expect(j.promiseDay).toBeLessThanOrEqual(41);
      expect(j.quantity % optionAPlates[j.family]!.partsPerPlate, `${j.id}: not whole plates`).toBe(0);
      const offer = optionAOpeningOffers.find((o) => o.id === j.offer);
      expect(offer, `${j.id}: no offer ${j.offer}`).toBeDefined();
      expect(offer!.needDay).toBe(j.promiseDay);
      expect(j.needDay, `${j.id}: needDay on the job`).toBe(offer!.needDay);
      expect(offer!.family).toBe(j.family);
      expect(offer!.quantity).toBe(j.quantity);
      expect(shop.offers.some((o) => o.id === j.offer), 'opening offers stay off the board').toBe(false);
    }
    expect(new Set(shop.jobs.map((j) => j.id)).size).toBe(shop.jobs.length);
  });

  it('opening book: loads the bench about 1.6 times as hard as the printer, like the steady book', () => {
    const demand: Record<string, number> = {};
    for (const j of shop.jobs) demand[j.family] = (demand[j.family] ?? 0) + j.quantity;
    // The technician's hours: the bench and the bandsaw together.
    const h = peopleHours(stationHours(demand));
    const ratio = h.bench! / stationFor('bench')!.hoursPerTurn / (h.printer! / stationFor('print')!.hoursPerTurn);
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(1.9);
  });

  describe('the board (Eric, Dec 18; design 5.7)', () => {
    const famIds = shop.families.map((f) => f.id);

    it('buyers are not clients: none is in the starting customers, and each has a name and a business', () => {
      expect(optionABuyers.length).toBeGreaterThanOrEqual(3);
      for (const b of optionABuyers) {
        expect(b.buyer, b.id).toBe(true);
        expect(shop.customers.some((c) => c.id === b.id || c.name === b.name), `${b.id} is already a client`).toBe(false);
        expect(b.name.trim().length).toBeGreaterThan(0);
        expect(b.business?.trim().length ?? 0).toBeGreaterThan(0);
        expect(b.deliveryScore).toBe(optionABoard.newShopScore);
      }
      expect(new Set(optionABuyers.map((b) => b.name)).size).toBe(optionABuyers.length);
    });

    it('every buyer asks for a family the shop makes, and every request has another shop that can bid', () => {
      expect(optionABuyerProfiles.map((p) => p.customer).sort()).toEqual(optionABuyers.map((b) => b.id).sort());
      for (const p of optionABuyerProfiles) {
        expect(famIds, p.customer).toContain(p.family);
        expect(optionARivals.some((r) => r.families.includes(p.family)), `nobody else makes ${p.family}`).toBe(true);
        expect(p.openTurns).toBeGreaterThanOrEqual(1);
        expect(p.everyTurns).toBeGreaterThanOrEqual(1);
        expect(p.dailyCostOfDelay).toBeGreaterThan(0);
        expect(p.quantityRange[0]).toBeLessThanOrEqual(p.quantity);
        expect(p.quantityRange[1]).toBeGreaterThanOrEqual(p.quantity);
        // Printed families are asked for in whole plates.
        const plate = shop.families.find((f) => f.id === p.family)!.partsPerPlate;
        if (plate) expect(p.quantity % plate, `${p.customer}: not whole plates`).toBe(0);
        // Bids stay open for less time than the buyer can wait.
        expect(p.needAfterDays).toBeGreaterThan(p.openTurns * 7);
      }
    });

    it('selling brings buyers into reach one at a time: one at the start, all of them at full reach', () => {
      const knows = optionABuyerProfiles.map((p) => p.knowsAt).sort((a, b) => a - b);
      expect(new Set(knows).size).toBe(knows.length);
      expect(knows.filter((k) => k <= optionABoard.startReach)).toHaveLength(1);
      expect(knows.at(-1)).toBeLessThan(1);
      expect(optionABoard.startReach).toBeLessThan(knows[1]!);
      expect(optionABoard.reachPerSellingHour).toBeGreaterThan(0);
      expect(optionABoard.reachLostPerIdleWeek).toBeGreaterThan(0);
      // The owner's whole 15 hours, every week, cannot reach everyone in one week.
      const owner = shop.stations.find((s) => s.id === 'inspection')!.hoursPerTurn;
      expect(optionABoard.startReach + owner * optionABoard.reachPerSellingHour * (1 - optionABoard.startReach)).toBeLessThan(knows.at(-1)!);
    });

    it('the other shops are described, not named as companies, and each number is a rate or a share', () => {
      expect(optionARivals.length).toBeGreaterThanOrEqual(2);
      for (const r of optionARivals) {
        expect(r.families.length).toBeGreaterThan(0);
        for (const f of r.families) {
          expect(famIds, r.id).toContain(f);
          expect(r.hoursPerPart[f], `${r.id} hours for ${f}`).toBeGreaterThan(0);
          expect(r.basePricePerPart[f], `${r.id} price for ${f}`).toBeGreaterThan(0);
        }
        for (const p of r.processes) expect(shop.stations.some((s) => s.process === p), `${r.id}: ${p}`).toBe(true);
        expect(r.reliability).toBeGreaterThan(0);
        expect(r.reliability).toBeLessThan(1);
        expect(r.otherWork[0]).toBeLessThanOrEqual(r.otherWork[1]);
        expect(r.otherWork[1]).toBeLessThan(1);
        expect(r.lateDays[0]).toBeLessThanOrEqual(r.lateDays[1]);
        expect(r.waitDaysAtHalf).toBeGreaterThan(0);
      }
      // No shop name is also a customer's or a buyer's.
      const companies = [...shop.customers, ...optionABuyers].map((c) => c.name);
      for (const r of optionARivals) expect(companies).not.toContain(r.name);
    });

    it('a bid at a buyer\u2019s ceiling can lose to the cheapest shop on price and beat it on record', () => {
      // The award rule (design 5.2) on the data's own numbers: the cheapest shop for each buyer's
      // family, empty and on time, against a bid at what the buyer would pay as a client.
      for (const p of optionABuyerProfiles) {
        const cheapest = optionARivals.filter((r) => r.families.includes(p.family)).sort((a, b) => a.basePricePerPart[p.family]! - b.basePricePerPart[p.family]!)[0]!;
        const evaluated = (price: number, score: number) => price * (1 + optionABoard.riskMarkup * (1 - score));
        // An empty rival with its starting record beats the ceiling: the buyer is not giving work away.
        expect(evaluated(cheapest.basePricePerPart[p.family]!, cheapest.deliveryScore), p.customer).toBeLessThan(evaluated(p.maxPricePerPart, optionABoard.newShopScore));
        // A full rival (its price risen) loses to that same bid from a shop with a perfect record.
        const full = cheapest.basePricePerPart[p.family]! * (1 + cheapest.priceRise);
        expect(evaluated(full, cheapest.deliveryScore), p.customer).toBeGreaterThan(evaluated(p.maxPricePerPart, 1));
      }
    });

    it('earned: a perfect record brings bigger orders and a poor one smaller, inside the stated range', () => {
      const size = (score: number) => Math.min(optionABoard.earnedSizeRange[1], Math.max(optionABoard.earnedSizeRange[0], 1 + optionABoard.earnedSize * (score - optionABoard.newShopScore)));
      expect(size(optionABoard.newShopScore)).toBe(1);
      expect(size(1)).toBeCloseTo(1.5, 9);
      expect(size(0.6)).toBeCloseTo(0.5, 9);
      expect(size(0)).toBe(0.5);
      expect(optionABoard.earnedSoonerAt).toBeGreaterThan(optionABoard.newShopScore);
      expect(optionABoard.earnedSlowerBelow).toBeLessThan(optionABoard.newShopScore);
    });
  });
});
