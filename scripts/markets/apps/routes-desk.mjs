// @ts-check
/**
 * The trade routes under the Ventures tab's Demand view: the Judge's list of
 * the markets this one trades with, and the way into the trade routes window.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { DASH } from "../../lib/figure-text.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { evenDemand, tradeRoutes } from "../engine/trade-routes.mjs";
import { report } from "./carriage-desk.mjs";
import { standing } from "./routes-view.mjs";
import { openTradeRoutes } from "./routes-window.mjs";

const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);

/** @typedef {import("./carriage-desk.mjs").CarriageSheet} Sheet */

/**
 * What the list draws.
 * @param {import("../engine/trade-routes.mjs").Place} place
 * @returns {object}
 */
export function routesContext(place) {
  return {
    cite: citeOf("demand", "tradeRouteProse"),
    rows: tradeRoutes(place).map(({ id, owner, other, miles, water, over, kept, state }) => ({
      id, kept,
      name: (owner.uuid === place.uuid ? other : owner)?.name ?? loc("state.gone"),
      way: loc(water ? "milesByWater" : "milesByRoad", { miles: miles || DASH }),
      state: standing({ kept, over, state }),
    })),
  };
}

/**
 * Wire the list after a render.
 * @param {Sheet} sheet
 */
export function bindRoutes(sheet) {
  const panel = sheet.element.querySelector("[data-routes-desk]");
  if (!panel) return;
  /** @type {Record<string, (id: string) => Promise<unknown> | null>} */
  const acts = {
    open: (id) => openTradeRoutes({ page: "demand", route: id }),
    add: () => openTradeRoutes({ page: "new", from: sheet.actor.uuid }),
    even: () => report(sheet, evenDemand()),
  };
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll("[data-route]"))) {
    button.addEventListener("click", () => {
      acts[button.dataset["route"] ?? ""]?.(button.dataset["id"] ?? "")?.catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | the trade routes could not be opened or worked`, error);
      });
    });
  }
}
