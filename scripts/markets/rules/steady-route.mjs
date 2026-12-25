// @ts-check
/**
 * A venturer's steady trade routes (RR p. 41, p. 375): which of them reaches a
 * good in a market, and what it does to the impact a day of soliciting trades
 * at. Pure module; every printed figure is passed in.
 */

/**
 * @typedef {{name: string, markets: string[], goods: string[], impact?: number | null, priceSteps?: number | null}} SteadyRoute `goods` stand in the order of `markets`: each is dealt in at that market alone
 * @typedef {{cls: number, imp: number}} Standing the class and the impact a solicitation trades at
 */

/**
 * The route that ends at a market and deals in the good there, or null. A
 * route with one end is not established and reaches nothing.
 * @param {SteadyRoute[]} routes
 * @param {{marketUuid: string, category: string}} deal
 * @returns {SteadyRoute | null}
 */
export const routeFor = (routes, { marketUuid, category }) =>
  routes.find(({ markets, goods }) => new Set(markets.filter(Boolean)).size > 1 && markets.some((uuid, at) => uuid === marketUuid && goods[at] === category)) ?? null;

/**
 * What a route adds to impact: a share of the class level, rounded up.
 * @param {number} level
 * @param {number} share
 * @returns {number}
 */
export const routeImpact = (level, share) => Math.ceil(level * share);

/**
 * How many steady routes a character may hold: one for each level passed, where
 * their class wins them by level, else one for each time they hold the power.
 * @param {{level: number, levels: number[] | null, copies: number, byLevel: boolean}} o
 * @returns {number | null} null while the levels are unread
 */
export function routesAllowed({ level, levels, copies, byLevel }) {
  if (!byLevel) return copies;
  return levels?.filter((from) => from <= level).length ?? null;
}

/**
 * The standing a route lifts a solicitation to. An impact past the maximum
 * trades one class larger at `overCap` less; the largest class has none above
 * it and stops at the maximum, as does any while `overCap` is unread.
 * @param {Standing} standing
 * @param {{add: number, overCap: number | null, cap: number}} route
 * @returns {Standing}
 */
export function routeStanding({ cls, imp }, { add, overCap, cap }) {
  const raised = imp + add;
  if (raised <= cap) return { cls, imp: raised };
  return cls > 1 && overCap !== null ? { cls: cls - 1, imp: Math.min(cap, Math.max(1, raised - overCap)) } : { cls, imp: cap };
}

/**
 * Which ways a good trades where the market offers it only at an extreme of
 * demand (RR p. 374, the merchandise table's footnote).
 * @param {number} dm
 * @param {{sellFrom: number, buyTo: number}} edge the printed demand modifiers
 * @returns {{buy: boolean, sell: boolean}}
 */
export const scarceWays = (dm, { sellFrom, buyTo }) => ({ buy: dm <= buyTo, sell: dm >= sellFrom });
