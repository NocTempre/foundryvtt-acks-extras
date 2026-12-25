// @ts-check
/**
 * The trade routes under the Ventures tab's Demand view: the Judge's list of
 * the markets this one trades with, each with what keeps it from moving demand.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { mapMiles } from "../engine/market-miles.mjs";
import { addTradeRoute, evenDemand, removeTradeRoute, tradeRoutes } from "../engine/trade-routes.mjs";
import { report } from "./carriage-desk.mjs";

const ROUTES_PREFIX = `${LANG}.tradeRoutes`;
const loc = makeLoc(ROUTES_PREFIX);

/** @typedef {import("./carriage-desk.mjs").CarriageSheet} Sheet */

/**
 * What the list draws.
 * @param {import("../engine/trade-routes.mjs").Place} place
 * @returns {object}
 */
export function routesContext(place) {
  const routes = tradeRoutes(place);
  const joined = new Set(routes.flatMap(({ owner, other }) => [owner.uuid, other?.uuid]));
  return {
    cite: citeOf("demand", "tradeRouteProse"),
    rows: routes.map(({ id, owner, other, miles, water, state }) => ({
      id,
      name: (owner.uuid === place.uuid ? other : owner)?.name ?? loc("state.gone"),
      way: loc(water ? "byWater" : "byRoad", { miles }),
      state: state === "open" ? "" : loc(`state.${state}`),
    })),
    markets: [...game.actors].filter((actor) => "market" in actor.system && actor.uuid !== place.uuid && !joined.has(actor.uuid))
      .map((actor) => ({ uuid: actor.uuid, name: actor.name, miles: mapMiles(place, actor) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Wire the list after a render.
 * @param {Sheet} sheet
 */
export function bindRoutes(sheet) {
  const panel = sheet.element.querySelector("[data-routes-desk]");
  if (!panel) return;
  const field = (/** @type {string} */ name) => /** @type {HTMLInputElement | null} */ (panel.querySelector(`[data-route-field="${name}"]`));
  const place = /** @type {import("../engine/trade-routes.mjs").Place} */ (/** @type {unknown} */ (sheet.actor));
  /** @type {Record<string, (id: string) => Promise<import("../engine/trade-routes.mjs").Answer>>} */
  const acts = {
    add: () => addTradeRoute(place, { marketUuid: field("market")?.value ?? "", miles: Number(field("miles")?.value), water: field("way")?.value === "water" }),
    remove: removeTradeRoute,
    even: evenDemand,
  };
  const [market, miles] = [field("market"), field("miles")];
  market?.addEventListener("change", (event) => {
    event.stopPropagation();
    if (miles) miles.value = /** @type {HTMLOptionElement | null} */ (market.querySelector("option:checked"))?.dataset["miles"] ?? "";
  });
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll("[data-route]"))) {
    button.addEventListener("click", () => {
      report(sheet, acts[button.dataset["route"] ?? ""]?.(button.dataset["id"] ?? "") ?? Promise.resolve({})).catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | a trade route could not be written`, error);
      });
    });
  }
}
