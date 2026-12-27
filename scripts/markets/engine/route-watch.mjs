// @ts-check
/* global foundry, Hooks */
/**
 * Works the trade routes out again when a market changes by another hand than
 * the routes' own: its class, by a typed one, its families or an event; its
 * demand, by an import; or the market itself, made, taken off its place or
 * deleted. A copy of a market starts with none of the routes it was copied with.
 */
import { MODULE_ID } from "../constants.mjs";
import { FLAG_MARKET_CLASS } from "../../location/constants.mjs";
import { automated, unswitched } from "../../lib/automations.mjs";
import { isActiveGMSeat } from "../../lib/util.mjs";
import { settlePrintedRoutes, waitForReturn } from "./printed-routes.mjs";
import { afterDemandWrite, markets } from "./trade-routes.mjs";

/** @typedef {import("./trade-routes.mjs").Goods} Goods */
/** @typedef {{system?: {market?: {goods?: Goods} | null}, updateSource?: (changes: object) => unknown}} Doc */

/** What a route is worked out from. What working it out writes is not here, so a write of it starts nothing. */
const FEEDS = Object.freeze(["system.market.classShifts", "system.market.marketClassOverride", "system.market.urbanFamilies", "system.market.goods.demand", "system.market.goods.demandOverrides", `flags.${MODULE_ID}.${FLAG_MARKET_CLASS}`]);

/** How long a run of writes is waited out, in milliseconds. */
const SETTLE = 100;

/**
 * Whether an actor's changes reach what a route is worked out from.
 * @param {object} changes
 * @returns {boolean}
 */
const feedsRoutes = (changes) => foundry.utils.getProperty(changes, "system.market") === null || FEEDS.some((path) => foundry.utils.hasProperty(changes, path));

/** @type {(place: Doc) => void} drop the rows a copied market was made with, whose routes another market holds */
function dropCopied(place) {
  const goods = place.system?.market?.goods;
  if (!goods) return;
  const held = new Set(markets().flatMap(({ system }) => (system.market?.goods?.tradeRoutes ?? []).map(({ id }) => id)));
  const { tradeRoutes: routes = [], demandShifts: shifts = [] } = goods;
  if ([...routes.map(({ id }) => id), ...shifts.map(({ routeId }) => routeId)].every((id) => !held.has(id))) return;
  place.updateSource?.({ "system.market.goods.tradeRoutes": routes.filter(({ id }) => !held.has(id)), "system.market.goods.demandShifts": shifts.filter(({ routeId }) => !held.has(routeId)) });
}

/** Listen for the changes, one Judge's seat answering for all. Called once, at init. */
export function installRouteWatch() {
  const again = foundry.utils.debounce(() => {
    afterDemandWrite().catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | trade routes could not be worked out again`, error);
    });
  }, SETTLE);
  const market = (/** @type {Doc} */ place) => Boolean(place.system?.market);
  Hooks.on("updateActor", automated("marketsRouteDemand", (/** @type {unknown} */ _place, /** @type {object} */ changes) => {
    if (isActiveGMSeat() && feedsRoutes(changes)) again();
  }));
  // Markets and maps brought into the world, by an import or one by one: a route from the library finds both here.
  const found = foundry.utils.debounce(() => {
    settlePrintedRoutes().catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | imported trade routes could not be measured`, error);
    });
  }, SETTLE);
  for (const hook of /** @type {const} */ (["ready", "createScene", "importAdventure"])) {
    Hooks.on(/** @type {Hooks.HookName} */ (hook), () => {
      if (isActiveGMSeat()) found();
    });
  }
  // Demand has its switch where it is worked out (`afterDemandWrite`); which market a route names is upkeep.
  Hooks.on("createActor", unswitched((/** @type {unknown} */ place) => {
    if (!isActiveGMSeat() || !market(/** @type {Doc} */ (place))) return;
    again();
    found();
  }));
  Hooks.on("createToken", unswitched((/** @type {{actor?: unknown}} */ { actor }) => {
    if (isActiveGMSeat() && actor && market(/** @type {Doc} */ (actor))) found();
  }));
  Hooks.on("deleteActor", unswitched((/** @type {unknown} */ place) => {
    if (!isActiveGMSeat() || !market(/** @type {Doc} */ (place))) return;
    waitForReturn(/** @type {import("./printed-routes.mjs").Copy} */ (place)).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | the routes to a deleted market could not be kept for its return`, error);
    });
    again();
  }));
  Hooks.on("preCreateActor", (/** @type {unknown} */ place) => {
    dropCopied(/** @type {Doc} */ (place));
  });
}
