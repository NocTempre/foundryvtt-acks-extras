// @ts-check
/**
 * Goods handed over with nobody watching (RR p. 377): which lots were, and
 * what a share lost comes to. Pure; the share is rolled by the caller.
 */

/**
 * One lot being loaded or unloaded while nobody watches it. `kind` is `buy`, `sell` or `cargo`.
 * @typedef {{id: string, kind: string, actorUuid: string, category: string, label: string, stones: number, valueCp: number, holdUuid: string, doneDay: number}} Batch
 */

/**
 * What a lot loses.
 * @param {{kind: string, stones: number, valueCp: number}} lot
 * @param {number} pct
 * @returns {{stones: number, cp: number}} the stones out of a load, and the coppers out of a sale's price
 */
export function shareLost({ kind, stones, valueCp }, pct) {
  const share = Math.min(100, Math.max(0, pct)) / 100;
  return { stones: kind === "sell" ? 0 : Math.round(stones * share), cp: kind === "cargo" ? 0 : Math.round(valueCp * share) };
}
