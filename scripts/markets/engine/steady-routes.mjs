// @ts-check
/**
 * The steady trade routes a character holds, read from their own Items, and
 * what one is worth to them in a market (RR p. 41, p. 375).
 */
import { ITEM_FLAG, MODULE_ID, ROUTE_TYPE } from "../constants.mjs";
import { classForActor } from "../../classes/registry.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { abilitiesNamed } from "../../lib/capabilities.mjs";
import { numOrNull } from "../../lib/util.mjs";
import { routeFor, routeImpact, routesAllowed } from "../rules/steady-route.mjs";
import { routePriceSteps, steadyRouteLevels, steadyRouteWorth } from "./printed-trade.mjs";

/** The cookbook id of the class power that establishes a route. */
const ROUTE_POWER = "def.power.steadyTradeRoute";

/**
 * @typedef {import("../rules/steady-route.mjs").SteadyRoute} SteadyRoute
 * @typedef {{id: string, type: string, name: string, system: {markets: string[], goods: string[], impact: number | null, priceSteps: number | null}}} RouteItem
 * @typedef {{items?: Iterable<unknown>, system?: object}} Holder
 */

/**
 * The route Items a character holds.
 * @param {Holder} actor
 * @returns {RouteItem[]}
 */
export const routeItems = (actor) => /** @type {RouteItem[]} */ ([...actor.items ?? []]).filter((item) => item.type === ROUTE_TYPE);

/** @type {(actor: Holder) => object[]} the abilities that establish a route, imported or made by hand under the name */
const powersOf = (actor) => abilitiesNamed(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor)), "Steady Trade Route");

/**
 * Whether the character has the power that establishes a route.
 * @param {Holder} actor
 * @returns {boolean}
 */
export const mayRoute = (actor) => powersOf(actor).length > 0;

/** @type {(actor: Holder) => number} */
const levelOf = (actor) => classLevel(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor)));

/**
 * What a route is worked at for its holder: the book's figures, or those typed on it.
 * @param {Holder} actor
 * @param {{impact?: number | null, priceSteps?: number | null}} typed
 * @returns {{level: number, impact: number | null, overCap: number | null, steps: number | null}} null for a figure not imported and not typed
 */
export function routeWorth(actor, { impact = null, priceSteps = null }) {
  const level = levelOf(actor);
  const printed = steadyRouteWorth();
  return { level, impact: impact ?? (printed && routeImpact(level, printed.levelShare)), overCap: printed?.overCap ?? null, steps: priceSteps ?? routePriceSteps() };
}

/**
 * The route of this character's that deals in a good at a market, with what it is worked at, or null.
 * @param {Holder} actor
 * @param {{marketUuid: string, category: string}} deal
 * @returns {({route: SteadyRoute} & ReturnType<typeof routeWorth>) | null}
 */
export function steadyRouteOf(actor, deal) {
  const held = routeItems(actor).map(({ name, system: { markets, goods, impact, priceSteps } }) => ({ name, markets: [...markets], goods: [...goods], impact, priceSteps }));
  const route = routeFor(held, deal);
  return route && { route, ...routeWorth(actor, route) };
}

/** @typedef {{getFlag: (scope: string, key: string) => Record<string, unknown> | undefined, setFlag: (scope: string, key: string, value: object) => Promise<unknown>}} Flagged */

/**
 * How many steady routes a character may hold: the book's count, and the one their owner's Judge typed over it.
 * @param {Holder & Flagged} actor
 * @returns {{worked: number | null, typed: number | null, limit: number | null}} `limit` null where nothing is known
 */
export function routeLimit(actor) {
  const { awards = [] } = /** @type {{system?: {awards?: {kind?: string, ref?: string}[]}} | null} */ (/** @type {unknown} */ (classForActor(/** @type {never} */ (actor))))?.system ?? {};
  const worked = routesAllowed({
    level: levelOf(actor), levels: steadyRouteLevels(),
    copies: powersOf(actor).length,
    byLevel: awards.some(({ kind, ref }) => kind === "fixed" && ref === ROUTE_POWER),
  });
  const typed = numOrNull(actor.getFlag(MODULE_ID, ITEM_FLAG)?.["routeLimit"]);
  return { worked, typed, limit: typed ?? worked };
}

/**
 * Write how many routes a character may hold over the book's count, or null for the book's again. The Judge's alone.
 * @param {Flagged} actor
 * @param {number | null} limit
 */
export async function setRouteLimit(actor, limit) {
  if (!game.user.isGM) return;
  await actor.setFlag(MODULE_ID, ITEM_FLAG, { ...actor.getFlag(MODULE_ID, ITEM_FLAG), routeLimit: limit });
}
