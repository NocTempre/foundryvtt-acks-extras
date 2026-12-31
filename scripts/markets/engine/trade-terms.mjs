// @ts-check
/**
 * What one trader gets of one good in one market beyond the market's own
 * figures: the lift and the better price of their steady trade route (RR p. 41,
 * p. 375), a charter of monopoly over the realm (RR p. 346), and the good a
 * market offers only at an extreme of demand (RR p. 374).
 */
import { LANG } from "../constants.mjs";
import * as services from "../../lib/services.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { networkOptions, pickNetworkOption, solicitedStones } from "../rules/arbitrage.mjs";
import { routeStanding, scarceWays } from "../rules/steady-route.mjs";
import { demandFor } from "./merchandise.mjs";
import { networkSteps } from "./network.mjs";
import { scarceDemand } from "./printed-trade.mjs";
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

/** @typedef {{volume: number, steps: number, name: string}} CharterTerms */

/**
 * What a trader's charter of monopoly gives them in a good here, null with none.
 * @param {{uuid: string}} location
 * @param {Holder} actor
 * @param {string} good its catalogue key
 * @returns {CharterTerms | null}
 */
function charterAt(location, actor, good) {
  const { of: ask } = /** @type {{of?: (location: {uuid: string}, actor: Holder, good: string) => CharterTerms | null}} */ (services.get("trade-charters") ?? {});
  return ask?.(location, actor, good) ?? null;
}

/**
 * The printed table a solicitation of this good needs and the world has not read, or "".
 * @param {Place} location
 * @param {Holder} actor
 * @param {Good} good
 * @returns {string}
 */
export function unreadFor(location, actor, good) {
  if (good.scarceIn.includes(true) && !scarceDemand()) return "scarceDemandProse";
  const steady = steadyRouteOf(actor, { marketUuid: location.uuid, category: good.key });
  if (!steady) return "";
  if (steady.impact === null) return "steadyRouteProse";
  return steady.steps === null ? "routePriceProse" : "";
}

/** @type {(ways: {buy: boolean, sell: boolean} | null) => string} The one way a scarce good trades, "" for neither. */
function wayOf(ways) {
  if (ways?.buy) return "buy";
  return ways?.sell ? "sell" : "";
}

/**
 * What a trader may be told of a day of asking before it is spent, by whether each standing open to them offers the
 * good only at an extreme of demand: where some do and some do not, the one taken gives the demand away.
 * @param {boolean[]} scarceAt
 * @returns {"stones" | "extreme" | ""}
 */
function toldOf(scarceAt) {
  if (!scarceAt.includes(true)) return "stones";
  return scarceAt.includes(false) ? "" : "extreme";
}

/**
 * What a day of soliciting opens for this trader at the best standing they may
 * trade at: the venture's own or their network's (RR p. 371), lifted by their
 * steady route in the good, and as many times that as their charter over the
 * good gives. The price stays the market's own.
 * @param {Place} location
 * @param {Holder} actor
 * @param {{good: Good, venture: Venture, known: boolean, use?: {cls: number | null, imp: number | null}}} o `use` a class or impact typed over the worked one
 * @returns {{gained: number, scarce: boolean, way: string, told: ReturnType<typeof toldOf>, used: string, lines: string, at: Standing}} `lines` is the card's, one for each thing that counted; `way` the one way a scarce good opened
 */
export function solicitDay(location, actor, { good, venture, known, use = { cls: null, imp: null } }) {
  const trueClass = location.system.marketClass;
  const base = { cls: venture.effectiveClass || trueClass, imp: venture.impact };
  const cap = venture.impactCap || base.imp;
  const steady = steadyRouteOf(actor, { marketUuid: location.uuid, category: good.key });
  const add = steady?.impact ?? null;
  const charter = charterAt(location, actor, good.key);
  const times = charter?.volume ?? 1;
  const edge = scarceDemand();
  const ways = edge && scarceWays(demandAt(location, good), edge);
  const lifted = (/** @type {Standing} */ at) => (steady && add !== null ? routeStanding(at, { add, overCap: steady.overCap, cap }) : at);
  const scarce = (/** @type {Standing} */ at) => good.scarceIn[at.cls - 1] === true;
  const opened = (/** @type {Standing} */ at) => (!scarce(at) || ways?.buy === true || ways?.sell === true ? times * solicitedStones({ baseStones: good.dailyStones[at.cls - 1] ?? 0, impact: at.imp }) : 0);
  const stonesAt = (/** @type {number} */ cls, /** @type {number} */ imp) => opened(lifted({ cls, imp }));
  const steps = known ? /** @type {{classStep: number, impactStep: number}} */ (networkSteps(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor)))) : { classStep: 0, impactStep: 0 };
  const options = networkOptions({ impact: base.imp, effectiveClass: base.cls, rawImpact: venture.rawImpact, trueClass, cap, ...steps });
  const standings = [base, options.classOption, options.impactOption].filter((option) => option !== null);
  const told = toldOf(standings.map((option) => scarce(lifted(option))));
  const pick = pickNetworkOption({ base, ...options, mode: venture.networkMode, stonesAt });
  const worked = lifted(pick);
  const at = { cls: use.cls ?? worked.cls, imp: use.imp ?? worked.imp };
  const lines = [
    pick.used === "base" ? "" : loc(`ventures.network.used.${pick.used}`, { cls: pick.cls, imp: pick.imp }),
    steady && add !== null ? loc("ventures.route.used", { name: foundry.utils.escapeHTML(steady.route.name), from: pick.imp, level: steady.level, ...worked }) : "",
    charter && times !== 1 ? loc("ventures.charter.volume", { name: foundry.utils.escapeHTML(charter.name), n: times }) : "",
    use.cls === null && use.imp === null ? "" : loc("board.byHand", at),
  ];
  return { gained: opened(at), scarce: scarce(at), way: scarce(at) ? wayOf(ways) : "", told, used: pick.used, at, lines: lines.filter(Boolean).map((line) => `<br>${line}`).join("") };
}

/**
 * Whether what a solicitation opened trades this way: a good offered only at
 * an extreme of demand is sold to the market at one end and bought from it at the other.
 * @param {Place} location
 * @param {Good} good
 * @param {string} direction
 * @param {string} [gathered] the way the stones open were solicited, where one is known
 * @returns {"" | "scarceBuy" | "scarceSell"} the refusal's code
 */
export function scarceRefusal(location, good, direction, gathered = "") {
  const edge = scarceDemand();
  const ways = edge ? scarceWays(demandAt(location, good), edge) : { buy: false, sell: false };
  const open = !gathered || gathered === direction;
  if (direction === "buy") return ways.buy && open ? "" : "scarceBuy";
  return ways.sell && open ? "" : "scarceSell";
}

/**
 * The price steps this trader's steady route and charter move a good by, and the card's lines saying so.
 * @param {{uuid: string}} location
 * @param {Holder} actor
 * @param {{key: string}} good
 * @returns {{favour: number, line: string, route: string, charter: string}} `favour` 0 with neither, or while their figures are not imported; `route` and `charter` name what counts here
 */
export function tradeFavour(location, actor, { key }) {
  const steady = steadyRouteOf(actor, { marketUuid: location.uuid, category: key });
  const charter = charterAt(location, actor, key);
  const [byRoute, byCharter] = [steady?.steps ?? 0, charter?.steps ?? 0];
  const named = (/** @type {string} */ line, /** @type {string} */ name, /** @type {number} */ steps) => (steps > 0 ? loc(line, { name: foundry.utils.escapeHTML(name), steps }) : "");
  return {
    favour: byRoute + byCharter, route: steady?.route.name ?? "", charter: charter?.name ?? "",
    line: [named("ventures.route.price", steady?.route.name ?? "", byRoute), named("ventures.charter.price", charter?.name ?? "", byCharter)].filter(Boolean).join("<br>"),
  };
}
