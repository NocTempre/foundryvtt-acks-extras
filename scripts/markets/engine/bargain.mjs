// @ts-check
/**
 * Whose Bargaining a trade's price takes (RR 40, 107): the trader's, the merchant's, or by a throw where both have it.
 * Goods always; magic items and services while their switches are on.
 */
import { automationOn } from "../../lib/automations.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { LANG } from "../constants.mjs";
import { bargainWinner, swungCp } from "../rules/pricing.mjs";
import { opposedBargain } from "./by-hand.mjs";
import { bargaining, printedError } from "./printed.mjs";

const TERMS_PREFIX = `${LANG}.terms`;
const loc = makeLoc(TERMS_PREFIX);

/** @typedef {"goods" | "magic" | "service"} Kind what is traded */
/** @typedef {{buyPct: number, sellPct: number, rankBonus: number}} Swing */
/** @typedef {{partyRanks: number, merchantRanks: number, swing: Swing | null, missing: boolean, opposed: boolean, winner: "party" | "merchant" | null}} Bargain `missing` where goods need the printed swing and it is not imported */

/** @type {(kind: Kind) => boolean} */
const covers = (kind) => kind === "goods" || automationOn(kind === "magic" ? "marketsMagicBargaining" : "marketsServiceBargaining");

/**
 * How a trade stands before anything is thrown.
 * @param {{actor: unknown, kind: Kind, merchantRanks?: number}} trade
 * @returns {Bargain}
 */
export function bargainAt({ actor, kind, merchantRanks: theirs = 0 }) {
  const counts = covers(kind);
  const partyRanks = counts ? abilityRank(/** @type {never} */ (actor), "Bargaining") : 0;
  const merchantRanks = counts ? theirs : 0;
  const any = partyRanks > 0 || merchantRanks > 0;
  const swing = any ? /** @type {Swing | null} */ (bargaining()) : null;
  const opposed = swing !== null && partyRanks > 0 && merchantRanks > 0;
  return { partyRanks, merchantRanks, swing, missing: kind === "goods" && any && !swing, opposed, winner: swing && !opposed ? bargainWinner({ partyRanks, merchantRanks }) : null };
}

/**
 * Settle a trade's Bargaining, thrown for where both sides have it.
 * @param {{trader: unknown, kind: Kind, merchantRanks: number, merchantCha: number | null, payload: unknown, dice?: import("../../lib/market-acts.mjs").Turn["dice"]}} trade `dice` keeps the throw of a press that is refused
 * @returns {Promise<{error: string} | {error?: undefined, bargain: "party" | "merchant" | null, opposed: {detail: string} | null}>}
 */
export async function settleBargain({ trader, kind, merchantRanks, merchantCha, payload, dice = (_slot, roll) => roll() }) {
  const at = bargainAt({ actor: trader, kind, merchantRanks });
  if (at.missing) return printedError("bargainingProse");
  if (!at.opposed || !at.swing) return { bargain: at.winner, opposed: null };
  const { partyRanks, merchantRanks: theirs, swing: { rankBonus } } = at;
  const { uuid } = /** @type {{uuid: string}} */ (trader);
  const { bargainBy = 0, requestUserId = null } = /** @type {{bargainBy?: number, requestUserId?: string | null}} */ (payload);
  // Only a Judge's figure counts in the throw, so a player's opens no new one.
  const by = judgeDeclares(requestUserId) ? bargainBy : 0;
  const opposed = await dice(["bargain", uuid, theirs, merchantCha, by].join("|"), () => opposedBargain({ trader, partyRanks, merchantRanks: theirs, merchantCha, rankBonus, payload }));
  return { bargain: opposed.winner, opposed };
}

/**
 * What a service's price says of the one who pays: that their Bargaining is in it, or nothing.
 * @param {{name: string} | null} buyer
 * @returns {string}
 */
export const serviceNote = (buyer) => (buyer && bargainAt({ actor: buyer, kind: "service" }).winner ? loc("withTrader", { name: buyer.name }) : "");

/**
 * A listed fee with its payer's or its earner's Bargaining in it, not rounded.
 * @param {unknown} actor
 * @param {number} gp
 * @param {"buy" | "sell"} [direction] "sell" where the actor earns it
 * @returns {number}
 */
export function serviceGp(actor, gp, direction = "buy") {
  const { swing, winner } = bargainAt({ actor, kind: "service" });
  return swing && winner ? swungCp(gp * 100, { direction, bargain: winner, bargainPct: { buy: swing.buyPct, sell: swing.sellPct } }) / 100 : gp;
}
