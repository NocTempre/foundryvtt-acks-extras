// @ts-check
/** What a day's asking for a good would bring a trader. */
import { marketKnownTo } from "../markets/engine/known-market.mjs";
import { merchandiseFor } from "../markets/engine/merchandise.mjs";
import { solicitDay } from "../markets/engine/trade-terms.mjs";

/**
 * The class a trader deals in a good at, and the stones one day opens, in the venture they are in.
 * @param {any} location
 * @param {any} actor
 * @param {string} category
 * @param {any} venture
 * @returns {{cls: number, stones: number} | null}
 */
export function standingFor(location, actor, category, venture) {
  /** @type {any} */
  const good = merchandiseFor(category);
  if (!good || !venture?.entered || location.system.marketClass == null) return null;
  const row = venture.toObject?.() ?? venture;
  const known = marketKnownTo(location, actor, { at: Math.floor(game.time.worldTime) }) && row.networkMode !== "none";
  const day = solicitDay(location, actor, { good, venture: row, known });
  return { cls: day.at.cls, stones: day.gained };
}
