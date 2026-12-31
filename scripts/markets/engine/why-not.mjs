// @ts-check
/**
 * The rule that would refuse a market's act, asked by its window before the press. Each reads the rules the writer
 * itself asks and answers the refusal or null; what only the writer can know, as a throw is, it still refuses there.
 */
import { actorOfUuid } from "../../lib/util.mjs";
import { err, outOfReach } from "./market-writes.mjs";
import { magicBasisOf } from "../rules/goods.mjs";
import { salesRule } from "./magic-sales.mjs";
import { availabilityFor, capRule } from "./trade.mjs";

/** @typedef {import("../../lib/market-queue.mjs").Refusal} Refusal */

/**
 * The rule against somebody who does not stand at the market.
 * @param {unknown} location
 * @param {unknown} uuid
 * @returns {Refusal | null}
 */
export function awayRule(location, uuid) {
  const person = actorOfUuid(/** @type {string} */ (uuid ?? ""));
  return person ? outOfReach(person, location) : null;
}

/**
 * The rule against so many of a good at the month's stock: none to be had, or fewer left than asked.
 * @param {unknown} location
 * @param {object} stock what `availabilityFor` asks of the good
 * @param {number} qty
 * @returns {Refusal | null}
 */
function stockRule(location, stock, qty) {
  /** @type {unknown} */
  const shelf = availabilityFor(/** @type {never} */ (location), /** @type {never} */ (stock));
  const { status, remaining } = /** @type {{status: string, remaining?: number}} */ (shelf);
  if (status === "unavailable" || status === "untradeable") return err(status);
  return remaining === undefined ? null : capRule(qty, remaining);
}

/**
 * The rule against a purchase as its form stands. A hub's own stock is known only once it is asked.
 * @param {unknown} location
 * @param {{name: string, costGp: number, held?: boolean}} item
 * @returns {(asked: {buyerUuid?: unknown, qty?: unknown, hub?: unknown, dedicated?: unknown}) => Refusal | null}
 */
export const buyRule = (location, item) => ({ buyerUuid, qty, hub, dedicated }) => {
  const away = awayRule(location, buyerUuid);
  if (away || item.held || hub || dedicated) return away;
  const { magic, baseGp } = magicBasisOf(item);
  return stockRule(location, { itemName: item.name, costGp: item.costGp, trader: actorOfUuid(/** @type {string} */ (buyerUuid ?? "")), magic, magicBaseGp: baseGp }, Number(qty) || 1);
};

/** @typedef {{name: string, plan: {bandValueGp: number, magic: boolean}, found: boolean}} Good a good somebody sells, by its sale plan (`salePlan`), and whether they know its magic */

/** @type {(trader: unknown, good: Good) => object} what `availabilityFor` asks of a good somebody sells */
export const stockSold = (trader, { name, plan: { bandValueGp, magic }, found }) => ({ itemName: name, costGp: bandValueGp, trader, direction: "sold", magic, magicBaseGp: bandValueGp, found });

/**
 * The rule against a sale of so many of a good.
 * @param {unknown} location
 * @param {unknown} seller
 * @param {Good} good
 * @returns {(asked: {qty?: unknown}) => Refusal | null}
 */
export const sellRule = (location, seller, good) => ({ qty }) => {
  const asked = Number(qty) || 1;
  const limited = good.plan.magic && good.found ? salesRule(location, seller, { valueGp: good.plan.bandValueGp, qty: asked }) : undefined;
  const short = () => (limited === undefined ? stockRule(location, stockSold(seller, good), asked) : limited);
  return awayRule(location, /** @type {{uuid: string}} */ (seller).uuid) ?? short();
};
