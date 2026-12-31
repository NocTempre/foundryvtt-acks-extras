// @ts-check
/**
 * Place sheet actions that settle or switch a whole place. Each runs with the
 * sheet as `this`, the way ApplicationV2 calls an action.
 */
import { refused } from "../../henchmen/apps/refused.mjs";
import { processLocation } from "../../henchmen/engine/recruitment.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { processImports } from "../../markets/engine/imports.mjs";
import { refusalText } from "../../markets/engine/refusal.mjs";
import { LANG_PREFIX } from "../constants.mjs";
import { stopHoldingGoods } from "./storage-manager.mjs";

/** @typedef {{actor: {name: string, system: {hasMarket?: boolean}}, render: () => unknown}} PlaceSheet */

/**
 * Settle everything that has come due at this market, its hiring and its trade alike. The clock does not move.
 * @this {PlaceSheet}
 * @returns {Promise<void>}
 */
export async function onCatchUp() {
  /** @type {unknown} */
  const hiring = await processLocation(this.actor, undefined, { byHand: true });
  const isStopped = refused(/** @type {{error?: string}} */ (hiring));
  /** @type {unknown} */
  const trade = await processImports(this.actor);
  const { arrived } = isStopped ? { arrived: 0 } : /** @type {{arrived: number}} */ (hiring);
  const { resolved, error } = /** @type {{resolved: number, error?: string}} */ (trade);
  if (error && !isStopped) notifyGuidance("warn", refusalText(error));
  if (!error) ui.notifications.info(game.i18n.format(`${LANG_PREFIX}.place.caughtUp`, { arrived: String(arrived), resolved: String(resolved) }));
  this.render();
}

/**
 * Turn storage off here, once the place holds nobody's goods.
 * @this {PlaceSheet}
 * @returns {Promise<void>}
 */
export async function onStopHoldingGoods() {
  if (await stopHoldingGoods(this.actor)) this.render();
}
