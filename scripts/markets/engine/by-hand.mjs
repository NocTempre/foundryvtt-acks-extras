// @ts-check
/**
 * Figures a hand types over worked ones at a market, and the opposed
 * Bargaining throw with the change a hand makes to it.
 */
import { LANG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { judgeDeclares, requesterOf } from "../../lib/sockets.mjs";
import { editedThrow, mayEditThrows, savedChange } from "../../lib/throw-dialog.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { secondsPerDay } from "../../lib/world-time.mjs";

/** The id a trader's saved change to the opposed Bargaining throw is kept under. */
export const BARGAIN_THROW = "bargain";

const loc = makeLoc(LANG);

/**
 * A figure typed by the asking seat, null where none was or the seat may not edit results.
 * @param {unknown} value
 * @param {string | null} requestUserId
 * @returns {number | null}
 */
export const byHand = (value, requestUserId) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && mayEditThrows(requesterOf(requestUserId)) ? value : null);

/**
 * A sum in gp typed over the figured one, where the asking seat may edit results.
 * @param {unknown} gp
 * @param {number} figured coppers
 * @param {string | null} requestUserId
 * @returns {number} coppers
 */
export function typedCp(gp, figured, requestUserId) {
  const typed = byHand(gp, requestUserId);
  return typed === null ? figured : Math.round(typed * 100);
}

/**
 * What a request typed under one name, or undefined.
 * @param {unknown} payload
 * @param {string} key
 * @returns {unknown}
 */
const typedIn = (payload, key) => (payload !== null && typeof payload === "object" ? /** @type {unknown} */ (Reflect.get(payload, key)) : undefined);

/**
 * Who sent a request, null for the seat's own act.
 * @param {unknown} payload
 * @returns {string | null}
 */
function senderOf(payload) {
  const sender = typedIn(payload, "requestUserId");
  return typeof sender === "string" && sender ? sender : null;
}

/**
 * A price with the unit a hand typed (`unitGp`) standing over it as its last stage; a price no table supports takes the typed one alone.
 * @template {{unitCp?: number, exactCp?: number, breakdown?: Array<{label: string, cp: number}>, error?: string, missing?: string | null}} Priced
 * @param {Priced} priced
 * @param {unknown} payload the trade's request
 * @returns {Priced}
 */
export function pricedByHand(priced, payload) {
  const typed = byHand(typedIn(payload, "unitGp"), senderOf(payload));
  if (typed === null) return priced;
  const { error: _error, ...rest } = priced;
  const cp = Math.round(typed * 100);
  return /** @type {Priced} */ ({ ...rest, ...("missing" in rest ? { missing: null } : {}), unitCp: cp, exactCp: cp, breakdown: [...(priced.breakdown ?? []), { label: "hand", cp }] });
}

/**
 * An import's wait with the days a hand typed (`waitDays`) in place of the rolled ones; what was lost stays lost.
 * @template {{arrivalTime: number, detail: string}} Wait
 * @param {Wait} plan
 * @param {unknown} payload the order's request
 * @param {number} placedTime
 * @returns {Wait}
 */
export function waitByHand(plan, payload, placedTime) {
  const days = byHand(typedIn(payload, "waitDays"), senderOf(payload));
  return days === null ? plan : { ...plan, arrivalTime: placedTime + days * secondsPerDay(), detail: `${plan.detail}; ${days} days by hand` };
}

/**
 * Opposed Bargaining: 2d6, Charisma and the printed bonus a rank on each side, a tie moving nothing. The trader's
 * modifier takes what a Judge typed (`bargainBy`), else the change the trader keeps.
 * @param {{trader: unknown, partyRanks: number, merchantRanks: number, merchantCha: number | null, rankBonus: number, payload: unknown}} talks
 * @returns {Promise<{winner: "party" | "merchant" | null, detail: string}>}
 */
export async function opposedBargain({ trader, partyRanks, merchantRanks, merchantCha, rankBonus, payload }) {
  const [cha, ranks] = [adapter.getChaMod(trader), rankBonus * partyRanks];
  const by = typedIn(payload, "bargainBy");
  const edit = typeof by === "number" && judgeDeclares(senderOf(payload)) ? { modifier: cha + ranks + by } : null;
  const thrown = editedThrow({ modifier: cha + ranks, target: null }, edit, savedChange(trader, BARGAIN_THROW));
  const [mine, theirs] = [await new Roll("2d6").evaluate(), await new Roll("2d6").evaluate()];
  const [total, against] = [mine.total + thrown.modifier, theirs.total + (merchantCha ?? 0) + rankBonus * merchantRanks];
  const parts = [loc("trade.opposed.dice", { dice: mine.total }), loc("trade.opposed.cha", { mod: signed(cha) }), loc("trade.opposed.ranks", { mod: signed(ranks) })];
  if (thrown.by !== 0) parts.push(loc("trade.opposed.hand", { mod: signed(thrown.by) }));
  const ahead = total > against ? "party" : "merchant";
  return { winner: total === against ? null : ahead, detail: loc("trade.opposed.line", { total, against, parts: parts.join(", ") }) };
}
