/**
 * The worth of an item as the user reading it is shown. An item's own
 * `system.cost` holds everything the Judge keeps from a player (a concealed
 * variation, a magic item's true worth), and lib cannot see either, so the
 * feature that keeps them registers the reader, and every lib surface that
 * prices a dropped item (the bucket's rows) asks it here. Until one registers,
 * the figure is the item's own `system.cost`.
 */

/** Reads an item's worth for a seat; null until a feature registers one. */
let readsWorth = null;

/**
 * Lets the feature that owns an item's price say what a seat is shown.
 * @param {((item: Item, seat: {gm: boolean}) => number|null)|null} fn
 */
export function registerItemWorthReader(fn) {
  readsWorth = fn ?? null;
}

/**
 * An item's worth in gp as the current user is shown it, or null where the
 * seat reads none (a magic item it has not identified, with no apparent value
 * printed or derivable). The item's own `system.cost` while no reader is registered.
 * @param {Item|object} item
 * @returns {number|null}
 */
export function itemWorthSeen(item) {
  if (!readsWorth) return item?.system?.cost;
  return readsWorth(item, { gm: !!globalThis.game?.user?.isGM });
}

/**
 * An item's true worth in gp, the Judge's reading whichever seat asks: what an
 * engine settles on, so a result does not vary with the client that runs it.
 * The registered reader asked as a Judge, else the item's own `system.cost`.
 * @param {Item|object} item
 * @returns {number|null}
 */
export function itemWorthTrue(item) {
  if (!readsWorth) return item?.system?.cost;
  return readsWorth(item, { gm: true });
}
