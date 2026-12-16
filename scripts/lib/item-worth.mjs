// @ts-check
/**
 * The worth of an item as the user reading it is shown. An item's own
 * `system.cost` holds everything the Judge keeps from a player (a concealed
 * variation, a magic item's true worth), and lib cannot see either, so the
 * feature that keeps them registers the reader, and every lib surface that
 * prices a dropped item (the bucket's rows) asks it here. Until one registers,
 * the figure is the item's own `system.cost`.
 */

/** @typedef {(item: Item.Implementation, seat: { gm: boolean }) => number | null} WorthReader */

/**
 * Reads an item's worth for a seat; null until a feature registers one.
 *
 * @type {WorthReader | null}
 */
let readsWorth = null;

/**
 * The item's own `system.cost`, which only some item types carry.
 *
 * @param {Item.Implementation} item
 * @returns {number | null | undefined}
 */
function ownCost(item) {
  return /** @type {{ cost?: number | null }} */ (item.system).cost;
}

/**
 * The seat's user, or null before the world is ready, which the platform's types do not allow for.
 *
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * Lets the feature that owns an item's price say what a seat is shown.
 * @param {WorthReader | null} fn
 */
export function registerItemWorthReader(fn) {
  readsWorth = fn ?? null;
}

/**
 * An item's worth in gp as the current user is shown it, or null where the
 * seat reads none (a magic item it has not identified, with no apparent value
 * printed or derivable). The item's own `system.cost` while no reader is registered.
 * @param {Item.Implementation} item
 * @returns {number | null | undefined}
 */
export function itemWorthSeen(item) {
  if (!readsWorth) return ownCost(item);
  return readsWorth(item, { gm: seatUser()?.isGM === true });
}

/**
 * An item's true worth in gp, the Judge's reading whichever seat asks: what an
 * engine settles on, so a result does not vary with the client that runs it.
 * The registered reader asked as a Judge, else the item's own `system.cost`.
 * @param {Item.Implementation} item
 * @returns {number | null | undefined}
 */
export function itemWorthTrue(item) {
  if (!readsWorth) return ownCost(item);
  return readsWorth(item, { gm: true });
}
