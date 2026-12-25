// @ts-check
/**
 * Haggling over a good a solicitation opened (RR ch. 8, Arbitrage, step 5):
 * the reaction roll, what it leaves standing for the character this month
 * (`goods.haggles`), the answer to a concession, and the Judge's clearing of
 * a row. The trade reads the row; this module only writes it.
 */
import { LANG } from "../constants.mjs";
import { registerHandler, judgeDeclares, requesterOf, senderOwns } from "../../lib/sockets.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";
import { actorAt, makeLoc } from "../../lib/util.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { inVenture, negotiationOutcome } from "../rules/arbitrage.mjs";
import { canHaggle, haggleOf, haggleResult } from "../rules/haggle.mjs";
import { askHaggle, haggleCard, haggleParts, throwHaggle } from "./haggle-throw.mjs";
import { merchandiseFor } from "./merchandise.mjs";
import { negotiation, printedError } from "./printed.mjs";
import { postCard } from "./receipt.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { awayFromMarket, marketMonthStart } from "./trade.mjs";
import { dispatchVenture, ventureFor } from "./ventures.mjs";

/**
 * @typedef {import("../rules/haggle.mjs").Haggle} Haggle
 * @typedef {{actorUuid: string, category: string, direction?: string, answer?: "" | "accept" | "decline" | "clear", modifier?: number, by?: number | null, requestUserId?: string | null}} HagglePayload
 * @typedef {{error: string, [detail: string]: unknown} | {ok: true, state: string}} HaggleAnswer
 * @typedef {{cha: number, wil?: number | null, ranks: number}} Merchant
 * @typedef {{common: Merchant, precious: Merchant, extraRankDie: string | null, extraRanks: number, rankStep: number, priceSteps: number, bands: Array<{min: number | null, max: number | null}>}} Printed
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
 * What a reaction roll is made from as the talks stand: the good, the merchant met and the printed figures.
 * @param {Market} location
 * @param {string} category
 * @returns {{error: HaggleAnswer} | {good: {tier: string, label: string}, merchant: Merchant, printed: Printed}}
 */
function dealtWith(location, category) {
  /** @type {unknown} */
  const read = negotiation();
  const printed = /** @type {Printed | null} */ (read);
  if (!printed) return { error: printedError("negotiationProse") };
  if (location.system.marketClass === null) return { error: err("noCharacteristics") };
  const good = /** @type {{tier: string, label: string} | null} */ (merchandiseFor(category));
  if (!good) return { error: err("noCategory") };
  return { good, merchant: good.tier === "precious" ? printed.precious : printed.common, printed };
}

/**
 * The override board of a haggle about to be made. The die that finds a harder merchant is thrown
 * with the talks, so a first board is worked out without it.
 * @param {Market} location
 * @param {Trader} actor
 * @param {{category: string, modifier: number}} offer
 * @param {unknown} event the press: a click asks nothing
 * @returns {Promise<{by: number | null} | null>} null when nothing is to be rolled
 */
export async function askHaggling(location, actor, { category, modifier }, event) {
  const dealt = dealtWith(location, category);
  const row = haggleOf(location.system.market.goods.haggles, { actorUuid: actor.uuid, category, monthStart: marketMonthStart() });
  const parts = "error" in dealt ? null : haggleParts({ actor, ...dealt, extraRank: row?.extraRank === true, again: row?.state === "continue", modifier });
  // What cannot be worked out is refused by the haggle itself, which says why.
  return "error" in dealt || parts === null ? { by: null } : askHaggle(actor, { label: dealt.good.label, parts }, event);
}

/**
 * Roll the merchant's reaction and keep what it leaves.
 * @param {Talks} talks
 * @param {{direction: string, modifier: number, by: number | null}} offer
 * @returns {Promise<HaggleAnswer>}
 */
async function rollReaction(talks, { direction, modifier, by }) {
  const { location, actor, category, monthStart, row } = talks;
  const dealt = dealtWith(location, category);
  if ("error" in dealt) return dealt.error;
  if (!canHaggle(row)) return err("haggleClosed");
  const { good, printed } = dealt;
  // The merchant met when the talks opened is the one who goes on with them.
  if (row === null && !printed.extraRankDie) return printedError("negotiationProse");
  const extraRank = row?.extraRank ?? await rolled(printed.extraRankDie ?? "") > Number(location.system.marketClass);
  const parts = haggleParts({ actor, ...dealt, extraRank, again: row?.state === "continue", modifier });
  if (parts === null) return printedError("negotiationProse");
  const thrown = await throwHaggle(actor, parts, by);
  const outcome = negotiationOutcome(thrown.total, thrown.natural, printed.bands) ?? "continue";
  const left = haggleResult(outcome, { direction, priceSteps: printed.priceSteps });
  await keepRow(talks, { actorUuid: actor.uuid, category, monthStartTime: monthStart, extraRank, ...left });
  await postCard(location, actor, haggleCard(actor, {
    label: good.label, parts, thrown,
    outcome: loc(`ventures.haggle.state.${left.state}`), line: loc(`ventures.negotiation.${outcome}`, { steps: printed.priceSteps }),
  }));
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
async function writeHaggle(location, { actorUuid, category, direction = "buy", answer = "", modifier = 0, by = null, requestUserId = null }) {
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
  return rollReaction(talks, { direction, modifier: judge ? Math.trunc(modifier) : 0, by: Number.isInteger(by) && mayEditThrows(requesterOf(requestUserId)) ? by : null });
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
