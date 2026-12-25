// @ts-check
/**
 * What one trader gets of one good in one market beyond the market's own
 * figures: the lift and the better price of their steady trade route (RR p. 41,
 * p. 375), and the good a market offers only at an extreme of demand (RR p. 374).
 */
import { LANG } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { networkOptions, pickNetworkOption, solicitedStones } from "../rules/arbitrage.mjs";
import { routeStanding, scarceWays } from "../rules/steady-route.mjs";
import { demandFor } from "./merchandise.mjs";
import { networkSteps } from "./network.mjs";
import { routePriceSteps, scarceDemand, steadyRouteWorth } from "./printed-trade.mjs";
import { steadyRouteOf } from "./steady-routes.mjs";

const loc = makeLoc(LANG);

/**
 * @typedef {import("../rules/steady-route.mjs").Standing} Standing
 * @typedef {{key: string, label: string, dailyStones: Array<number | null>, scarceIn: boolean[]}} Good
 * @typedef {{uuid: string, system: {marketClass: number, market: {goods: object}}}} Place
 * @typedef {{impact: number, effectiveClass: number, rawImpact: number, impactCap: number, networkMode: string}} Venture
 * @typedef {import("./steady-routes.mjs").Holder} Holder
 */

/**
 * The demand modifier a good stands at in the market.
 * @param {Place} location
 * @param {Good} good
 * @returns {number}
 */
const demandAt = (location, good) => /** @type {number} */ (demandFor(location.system.market.goods, good.key));

/**
 * The printed table a solicitation of this good needs and the world has not read, or "".
 * @param {Place} location
 * @param {Holder} actor
 * @param {Good} good
 * @returns {string}
 */
export function unreadFor(location, actor, good) {
  if (good.scarceIn.includes(true) && !scarceDemand()) return "scarceDemandProse";
  if (!steadyRouteOf(actor, { marketUuid: location.uuid, category: good.key })) return "";
  if (!steadyRouteWorth()) return "steadyRouteProse";
  return routePriceSteps() === null ? "routePriceProse" : "";
}

/**
 * What a day of soliciting opens for this trader at the best standing they may
 * trade at: the venture's own or their network's (RR p. 371), lifted by their
 * steady route in the good. The price stays the market's own.
 * @param {Place} location
 * @param {Holder} actor
 * @param {{good: Good, venture: Venture, known: boolean, use?: {cls: number | null, imp: number | null}}} o `use` a class or impact typed over the worked one
 * @returns {{gained: number, scarce: boolean, used: string, lines: string, at: Standing}} `lines` is the card's, one for each thing that counted
 */
export function solicitDay(location, actor, { good, venture, known, use = { cls: null, imp: null } }) {
  const trueClass = location.system.marketClass;
  const base = { cls: venture.effectiveClass || trueClass, imp: venture.impact };
  const cap = venture.impactCap || base.imp;
  const steady = steadyRouteOf(actor, { marketUuid: location.uuid, category: good.key });
  const worth = steady && steadyRouteWorth();
  const edge = scarceDemand();
  const ways = edge && scarceWays(demandAt(location, good), edge);
  const lifted = (/** @type {Standing} */ at) => (worth ? routeStanding(at, { level: steady.level, share: worth.levelShare, overCap: worth.overCap, cap }) : at);
  const scarce = (/** @type {Standing} */ at) => good.scarceIn[at.cls - 1] === true;
  const opened = (/** @type {Standing} */ at) => (!scarce(at) || ways?.buy === true || ways?.sell === true ? solicitedStones({ baseStones: good.dailyStones[at.cls - 1] ?? 0, impact: at.imp }) : 0);
  const stonesAt = (/** @type {number} */ cls, /** @type {number} */ imp) => opened(lifted({ cls, imp }));
  const steps = known ? /** @type {{classStep: number, impactStep: number}} */ (networkSteps(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor)))) : { classStep: 0, impactStep: 0 };
  const options = networkOptions({ impact: base.imp, effectiveClass: base.cls, rawImpact: venture.rawImpact, trueClass, cap, ...steps });
  const pick = pickNetworkOption({ base, ...options, mode: venture.networkMode, stonesAt });
  const worked = lifted(pick);
  const at = { cls: use.cls ?? worked.cls, imp: use.imp ?? worked.imp };
  const lines = [
    pick.used === "base" ? "" : loc(`ventures.network.used.${pick.used}`, { cls: pick.cls, imp: pick.imp }),
    steady && worth ? loc("ventures.route.used", { name: foundry.utils.escapeHTML(steady.route.name), from: pick.imp, level: steady.level, ...worked }) : "",
    use.cls === null && use.imp === null ? "" : loc("board.byHand", at),
  ];
  return { gained: opened(at), scarce: scarce(at), used: pick.used, at, lines: lines.filter(Boolean).map((line) => `<br>${line}`).join("") };
}

/**
 * Whether what a solicitation opened trades this way: a good offered only at
 * an extreme of demand is sold to the market at one end and bought from it at the other.
 * @param {Place} location
 * @param {Good} good
 * @param {string} direction
 * @returns {"" | "scarceBuy" | "scarceSell"} the refusal's code
 */
export function scarceRefusal(location, good, direction) {
  const edge = scarceDemand();
  const ways = edge ? scarceWays(demandAt(location, good), edge) : { buy: false, sell: false };
  if (direction === "buy") return ways.buy ? "" : "scarceBuy";
  return ways.sell ? "" : "scarceSell";
}

/**
 * The price steps a steady route moves for this trader, and the card's line saying so.
 * @param {Place} location
 * @param {Holder} actor
 * @param {Good} good
 * @returns {{favour: number, line: string}} `favour` 0 with no route, or while its price is not imported
 */
export function routeFavour(location, actor, good) {
  const steady = steadyRouteOf(actor, { marketUuid: location.uuid, category: good.key });
  const favour = steady ? routePriceSteps() ?? 0 : 0;
  return { favour, line: steady && favour > 0 ? loc("ventures.route.price", { name: foundry.utils.escapeHTML(steady.route.name), steps: favour }) : "" };
}
