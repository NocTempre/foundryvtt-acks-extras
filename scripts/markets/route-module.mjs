// @ts-check
/* global Hooks, CONFIG, foundry */
/**
 * Registers the steady trade route and trading venture Item sub-types and their sheets. Imported once
 * from the markets entry point.
 */
import { MODULE_ID, ROUTE_TYPE, VENTURE_TYPE } from "./constants.mjs";
import TradeRouteData from "./data/route-data.mjs";
import VentureData from "./data/venture-data.mjs";
import { LOCATION_TYPE } from "../location/constants.mjs";
import { registerRouteSheet } from "./apps/route-sheet.mjs";
import { registerVentureSheet } from "./apps/venture-sheet.mjs";

Hooks.once("init", () => {
  // Wrapped because a throw in `init` leaves the rest of the hook dead, and
  // the markets' own registrations must survive a sub-type failing.
  try {
    Object.assign(CONFIG.Item.dataModels, { [ROUTE_TYPE]: TradeRouteData, [VENTURE_TYPE]: VentureData });
    registerRouteSheet();
    registerVentureSheet();
  } catch (error) {
    console.error(`${MODULE_ID} | trade route item sub-type failed to register`, error);
  }
});

/**
 * Draw the open place sheets again once a trader's route is made, changed or removed: a sheet follows its own place alone.
 * @param {{type: string}} item
 */
function onRouteChange({ type }) {
  if (type !== ROUTE_TYPE) return;
  for (const app of foundry.applications.instances.values()) {
    const { actor } = /** @type {{actor?: {type: string}}} */ (/** @type {unknown} */ (app));
    if (app.rendered && actor?.type === LOCATION_TYPE) void app.render();
  }
}

Hooks.once("ready", () => {
  for (const hook of /** @type {const} */ (["createItem", "updateItem", "deleteItem"])) Hooks.on(hook, onRouteChange);
});
