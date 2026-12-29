// @ts-check
/** The markets of the world, and readying one to be read. */
import { ensureMarketClass } from "../henchmen/rules/availability.mjs";
import { marketSets } from "../markets/rules.mjs";
import { LOCATION_TYPE } from "./constants.mjs";

/** @type {(actor: any) => boolean} */
export const isMarket = (actor) => actor?.type === LOCATION_TYPE && actor.system?.market != null;

/**
 * Load the trade rule tables and work out the market's class, without which its availability answers nothing.
 * @param {any} location
 */
export async function marketReady(location) {
  await Promise.all([marketSets["trade"]?.load(), ensureMarketClass(location)]);
}
