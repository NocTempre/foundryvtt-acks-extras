// @ts-check
/**
 * The contract of carriage's roll (RR pp. 379-380), hosted by the influence
 * page as the assessment's is (`assessment.mjs`): the page rolls it, and the
 * listener here keeps its result on the offer it was made for.
 */
import { MODULE_ID } from "../constants.mjs";
import { monthlyWageForHD } from "../../influence/actor-data.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { actorAt } from "../../lib/util.mjs";
import { assessmentPageBands } from "../rules/arbitrage.mjs";
import { CONTRACT_RESULTS } from "../rules/carriage.mjs";
import { performCarriage } from "./carriage.mjs";
import { contractBands } from "./printed.mjs";
import { contractBribeWage } from "./printed-trade.mjs";
import { refusalText } from "./refusal.mjs";

const MODE = "carriageContract";

/** The most hit dice the wage ladder is searched to for the bribe's wage. */
const LADDER_TOP = 20;

/**
 * @typedef {{module?: string, locationUuid: string, tripId: string, offerId: string, passes?: boolean}} ContractContext
 * @typedef {{mode: string, outcome: string | null, total: number, bribe?: {fee: number} | null, context?: ContractContext}} RollPayload
 */

/**
 * What the influence page opens the contract on, or null while its bands are not imported.
 * @param {{uuid: string, name: string, img?: string}} location
 * @param {{tripId: string, offerId: string, passes?: boolean}} offer `passes` where the Judge opened it past a rule
 * @returns {object | null}
 */
export function contractPage(location, offer) {
  const bands = assessmentPageBands(contractBands(), /** @type {never} */ (CONTRACT_RESULTS));
  const wage = contractBribeWage();
  if (!bands) return null;
  const basis = Array.from({ length: LADDER_TOP + 1 }, (_, hd) => hd).find((hd) => monthlyWageForHD(hd) === wage);
  return {
    mode: MODE,
    targetActor: location,
    ctx: { bands, targetName: location.name, targetImg: location.img, ...(basis === undefined ? {} : { bribeBasisHd: basis }) },
    context: { module: MODULE_ID, locationUuid: location.uuid, ...offer },
  };
}

/**
 * Keep a finished contract on its offer. A roll delivered twice finds the offer answered, and is dropped.
 * @param {RollPayload & {context: ContractContext}} payload
 */
async function keepContract({ outcome, total, bribe, context: { locationUuid, tripId, offerId, passes } }) {
  const location = /** @type {{sheet?: {rendered: boolean, render: () => unknown} | null} | null} */ (/** @type {unknown} */ (await actorAt(locationUuid)));
  if (!location || !outcome) return;
  const answer = await performCarriage(location, "contract", { tripId, offerId, result: outcome, total, bribeGp: bribe?.fee ?? 0, passes });
  if (!answer) return;
  if (!("error" in answer)) {
    if (location.sheet?.rendered) location.sheet.render();
    return;
  }
  const text = answer.error === "notPending" ? "" : refusalText(String(answer.error), answer);
  if (text) notifyGuidance("warn", text);
}

/** Listen for the contract's roll; every other roll is someone else's. */
export function registerContractListener() {
  const heard = (/** @type {RollPayload} */ payload) => {
    const { context, mode } = payload;
    if (mode !== MODE || context?.module !== MODULE_ID) return;
    keepContract({ ...payload, context }).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | keeping a contract of carriage failed`, error);
    });
  };
  Hooks.on(/** @type {never} */ ("acksExtras.influenceRollComplete"), /** @type {never} */ (heard));
}
