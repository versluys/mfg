// Where the sim finds a scenario's game data. Owned by the Sim agent.
//
// The contract's StartingShop holds the opening position only. Wages, hire options, customer profiles
// and payment terms are Designer data kept beside it in src/data/. createGame(start, seed) looks them
// up here by the StartingShop object, so the UI's createGame(optionA, seed) gets Option A's data with
// no change to the contract. Any other StartingShop (a test shop, a modified copy) gets none unless
// the caller passes its own as the third argument. Listed in docs/sim-spec.md as a request for the Lead.
import { optionA, optionABoard, optionABuyerProfiles, optionABuyers, optionACrew, optionACustomerProfiles, optionAHireOptions, optionAHirePool, optionARivals, optionASettings, optionAWages } from '../data/index';
import type { StartingShop } from '../shared/game';
import type { ScenarioRules } from './types';

/** Net-30: customers pay 30 days after delivery (design 4 and 7). Used when a scenario states no terms. */
export const NET_DAYS = 30;

/** A shop with no scenario data: nobody is paid a wage, so the shift premium and overtime rate price nothing, and no customer posts offers. */
export const noRules = (): ScenarioRules => ({ wages: {}, hireOptions: [], customerProfiles: [], paymentTermsDays: NET_DAYS, secondShiftPremium: 0, overtimeRate: 1 });

export function rulesFor(start: StartingShop): ScenarioRules {
  if (start === optionA) {
    return {
      wages: optionAWages,
      hireOptions: optionAHireOptions,
      customerProfiles: optionACustomerProfiles,
      paymentTermsDays: optionASettings.paymentTermsDays,
      secondShiftPremium: optionASettings.secondShiftPremium,
      overtimeRate: optionASettings.overtimeRate,
      defectLoadRise: optionASettings.defectLoadRise,
      changeoverDefectFactor: optionASettings.changeoverDefectFactor,
      escapeReportDays: optionASettings.escapeReportDays,
      crew: optionACrew,
      board: { settings: optionABoard, buyers: optionABuyers, buyerProfiles: optionABuyerProfiles, rivals: optionARivals },
      hirePool: optionAHirePool,
    };
  }
  return noRules();
}
