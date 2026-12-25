// @ts-check
/**
 * The steady trade routes a character holds, read from their own Items, and
 * what one is worth to them in a market (RR p. 41, p. 375).
 */
import { ROUTE_TYPE } from "../constants.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { hasCapability } from "../../lib/capabilities.mjs";
import { routeFor } from "../rules/steady-route.mjs";

/** The cookbook id of the class power that establishes a route. */
const ROUTE_POWER = "def.power.steadyTradeRoute";

/**
 * @typedef {import("../rules/steady-route.mjs").SteadyRoute} SteadyRoute
 * @typedef {{id: string, type: string, name: string, system: {markets: string[], goods: string[]}}} RouteItem
 * @typedef {{items?: Iterable<unknown>, system?: object}} Holder
 */

/**
 * The route Items a character holds.
 * @param {Holder} actor
 * @returns {RouteItem[]}
 */
export const routeItems = (actor) => /** @type {RouteItem[]} */ ([...actor.items ?? []]).filter((item) => item.type === ROUTE_TYPE);

/**
 * Whether the character has the power that establishes a route.
 * @param {Holder} actor
 * @returns {boolean}
 */
export const mayRoute = (actor) => hasCapability(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor)), ROUTE_POWER);

/**
 * The route of this character's that carries a good in a market, with the level it is worked at, or null.
 * @param {Holder} actor
 * @param {{marketUuid: string, category: string}} deal
 * @returns {{route: SteadyRoute, level: number} | null}
 */
export function steadyRouteOf(actor, deal) {
  const held = routeItems(actor).map(({ name, system }) => ({ name, markets: [...system.markets], goods: [...system.goods] }));
  const route = routeFor(held, deal);
  return route && { route, level: classLevel(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor))) };
}
