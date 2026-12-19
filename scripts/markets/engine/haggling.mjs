// @ts-check
/**
 * Haggling over a good a solicitation opened (RR ch. 8, Arbitrage, step 5):
 * the reaction roll, what it leaves standing for the character this month
 * (`goods.haggles`), the answer to a concession, and the Judge's clearing of
 * a row. The trade reads the row; this module only writes it.
 */
import { LANG } from "../constants.mjs";
import { abilityMod } from "../../lib/actor-read.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { registerHandler, judgeDeclares, senderOwns } from "../../lib/sockets.mjs";
import { actorAt, makeLoc } from "../../lib/util.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { inVenture, negotiationOutcome } from "../rules/arbitrage.mjs";
import { canHaggle, haggleOf, haggleResult } from "../rules/haggle.mjs";
import { merchandiseFor } from "./merchandise.mjs";
import { negotiation, printedError } from "./printed.mjs";
import { postCard } from "./receipt.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { awayFromMarket, marketMonthStart } from "./trade.mjs";
import { dispatchVenture, ventureFor } from "./ventures.mjs";

/**
 * @typedef {import("../rules/haggle.mjs").Haggle} Haggle
 * @typedef {{actorUuid: string, category: string, direction?: string, answer?: "" | "accept" | "decline" | "clear", modifier?: number, requestUserId?: string | null}} HagglePayload
 * @typedef {{error: string, [detail: string]: unknown} | {ok: true, state: string}} HaggleAnswer
 * @typedef {{cha: number, wil?: number | null, ranks: number}} Merchant
 * @typedef {{common: Merchant, precious: Merchant, extraRanks: number, rankStep: number, priceSteps: number, bands: Array<{min: number | null, max: number | null}>}} Printed
 * @typedef {{stones: number, partyId: string, entrantUuid: string, category: string, monthStartTime: number}} Solicitation
 * @typedef {{uuid: string, name: string, system: {marketClass: number | null, market: {goods: {haggles: Array<Haggle & {toObject?: () => Haggle}>, solicitations: Solicitation[]}}}, update: (changes: object) => Promise<unknown>}} Market
 * @typedef {{uuid: string, name: string} & NonNullable<import("../../lib/capabilities.mjs").AbilityHolder> & NonNullable<import("../../lib/sockets.mjs").OwnableDoc>} Trader
 * @typedef {{location: Market, actor: Trader, category: string, monthStart: number, row: Haggle | null}} Talks
 */

const loc = makeLoc(LANG);

/**
 * @param {string} error
 * @param {Record<string, unknown>} [detail]
 * @returns {HaggleAnswer}
 */
const err = (error, detail = {}) => ({ error, ...detail });

/**
 * The sum of a roll.
 * @param {string} formula
 * @returns {Promise<number>}
 */
async function rolled(formula) {
  const roll = await new Roll(formula).evaluate();
  return roll.total;
}

/**
 * Keep the character's row for the good, or drop it where `next` is null;
 * rows of an earlier month go with the write.
 * @param {Talks} talks
 * @param {Haggle | null} next
 * @returns {Promise<void>}
 */
async function keepRow({ location, actor, category, monthStart }, next) {
  const rows = location.system.market.goods.haggles
    .map((row) => row.toObject?.() ?? row)
    .filter((row) => row.monthStartTime === monthStart && !(row.actorUuid === actor.uuid && row.category === category));
  await location.update({ "system.market.goods.haggles": next ? [...rows, next] : rows });
}

/**
 * The reaction roll's modifier: each side's Charisma and Bargaining, each
 * side's Will beside them once the talks have gone on, and the Judge's own
 * adjustment. Null where the merchant's Will is needed and unread.
 * @param {Talks & {merchant: Merchant, printed: Printed, extraRank: boolean, modifier: number}} talks
 * @returns {number | null}
 */
function reactionModifier({ actor, merchant, printed, extraRank, modifier, row }) {
  const ranks = abilityRank(actor, "Bargaining") - merchant.ranks - (extraRank ? printed.extraRanks : 0);
  const open = abilityMod(actor, "cha") - merchant.cha + printed.rankStep * ranks + modifier;
  if (row?.state !== "continue") return open;
  const will = merchant.wil ?? null;
  return will === null ? null : open + abilityMod(actor, "wil") - will;
}

/**
 * Roll the merchant's reaction and keep what it leaves.
 * @param {Talks} talks
 * @param {{direction: string, modifier: number}} offer
 * @returns {Promise<HaggleAnswer>}
 */
async function rollReaction(talks, { direction, modifier }) {
  const { location, actor, category, monthStart, row } = talks;
  /** @type {unknown} */
  const read = negotiation();
  const printed = /** @type {Printed | null} */ (read);
  if (!printed) return printedError("negotiationProse");
  const { marketClass } = location.system;
  if (marketClass === null) return err("noCharacteristics");
  if (!canHaggle(row)) return err("haggleClosed");
  const good = /** @type {{tier: string, label: string} | null} */ (merchandiseFor(category));
  if (!good) return err("noCategory");
  const merchant = good.tier === "precious" ? printed.precious : printed.common;
  // The merchant met when the talks opened is the one who goes on with them.
  const extraRank = row?.extraRank ?? await rolled("1d6") > marketClass;
  const bonus = reactionModifier({ ...talks, merchant, printed, extraRank, modifier });
  if (bonus === null) return printedError("negotiationProse");
  const natural = await rolled("2d6");
  const outcome = negotiationOutcome(natural + bonus, natural, printed.bands) ?? "continue";
  const left = haggleResult(outcome, { direction, priceSteps: printed.priceSteps });
  await keepRow(talks, { actorUuid: actor.uuid, category, monthStartTime: monthStart, extraRank, ...left });
  const title = loc("ventures.haggle.line", { name: foundry.utils.escapeHTML(actor.name), label: foundry.utils.escapeHTML(good.label) });
  await postCard(location, actor, `<strong>${title}</strong><br>${loc(`ventures.negotiation.${outcome}`, { steps: printed.priceSteps })}`);
  return { ok: true, state: left.state };
}

/**
 * Answer the concession a merchant asks for: accepted, the price they named
 * stands; declined, the talks go on.
 * @param {Talks} talks
 * @param {boolean} accepted
 * @returns {Promise<HaggleAnswer>}
 */
async function answerConcession(talks, accepted) {
  if (talks.row?.state !== "grudging") return err("haggleClosed");
  const state = accepted ? "agreed" : "continue";
  await keepRow(talks, { ...talks.row, state, steps: accepted ? talks.row.steps : 0 });
  return { ok: true, state };
}

/**
 * `haggle` run inside the market's write chain.
 * @param {Market} location
 * @param {HagglePayload} payload
 * @returns {Promise<HaggleAnswer>}
 */
async function writeHaggle(location, { actorUuid, category, direction = "buy", answer = "", modifier = 0, requestUserId = null }) {
  await ensureMarketClass(/** @type {Actor} */ (/** @type {unknown} */ (location)));
  const actor = /** @type {Trader | null} */ (await actorAt(actorUuid));
  if (!actor) return err("noBuyer");
  if (!senderOwns(requestUserId, actor)) return err("notYours");
  const monthStart = marketMonthStart();
  const { goods } = location.system.market;
  const talks = { location, actor, category, monthStart, row: haggleOf(goods.haggles, { actorUuid: actor.uuid, category, monthStart }) };
  const judge = judgeDeclares(requestUserId);
  if (answer === "clear") {
    if (!judge) return err("gmOnly");
    await keepRow(talks, null);
    return { ok: true, state: "" };
  }
  /** @type {unknown} */
  const refusal = awayFromMarket(actor, location, requestUserId);
  const away = /** @type {HaggleAnswer | null} */ (refusal);
  if (away) return away;
  if (answer) return answerConcession(talks, answer === "accept");
  /** @type {unknown} */
  const found = ventureFor(location, actor, monthStart);
  const venture = /** @type {{entered: boolean, partyId: string, entrantUuid: string} | undefined} */ (found);
  if (!venture?.entered) return err("notEntered");
  const open = goods.solicitations.find((s) => inVenture(s, venture) && s.category === category && s.monthStartTime === monthStart);
  if (Math.floor(open?.stones ?? 0) < 1) return err("notSolicited", { remaining: 0 });
  return rollReaction(talks, { direction, modifier: judge ? Math.trunc(modifier) : 0 });
}

/** Haggle over a good, answer a concession (`answer`: accept or decline) or, for the Judge, clear what stands (`clear`). */
export const haggle = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["trade"]).command(
  /** @type {(location: Market, payload: HagglePayload) => Promise<HaggleAnswer>} */
  ((location, payload) => /** @type {Promise<HaggleAnswer>} */ (serializeMarketWrite(location, () => writeHaggle(location, payload)))),
  { refuse: refuseAnswer },
);

registerHandler("marketsHaggle", async (/** @type {HagglePayload & {locationUuid: string}} */ { locationUuid, ...payload }) => {
  const location = /** @type {Market | null} */ (await actorAt(locationUuid));
  return location ? haggle(location, payload) : err("noMarket");
});

/**
 * Local-first dispatch for a negotiation.
 * @param {Market} location
 * @param {HagglePayload} payload
 * @returns {Promise<HaggleAnswer | undefined>}
 */
export async function performHaggle(location, payload) {
  /** @type {unknown} */
  const answer = await dispatchVenture("marketsHaggle", haggle, location, payload);
  return /** @type {HaggleAnswer | undefined} */ (answer);
}
