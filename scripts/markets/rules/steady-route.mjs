// @ts-check
/**
 * A venturer's steady trade routes (RR p. 41, p. 375): which of them reaches a
 * good in a market, and what it does to the impact a day of soliciting trades
 * at. Pure module; every printed figure is passed in.
 */

/**
 * @typedef {{name: string, markets: string[], goods: string[]}} SteadyRoute
 * @typedef {{cls: number, imp: number}} Standing the class and the impact a solicitation trades at
 */

/**
 * The route that joins a market to another and carries the good, or null. A
 * route with one end is not established and reaches nothing.
 * @param {SteadyRoute[]} routes
 * @param {{marketUuid: string, category: string}} deal
 * @returns {SteadyRoute | null}
 */
export const routeFor = (routes, { marketUuid, category }) =>
  routes.find(({ markets, goods }) => new Set(markets.filter(Boolean)).size > 1 && markets.includes(marketUuid) && goods.includes(category)) ?? null;

/**
 * The standing a route lifts a solicitation to: a share of the class level,
 * rounded up, on the impact. An impact past the maximum trades one class
 * larger at `overCap` less; the largest class has none above it and stops at
 * the maximum.
 * @param {Standing} standing
 * @param {{level: number, share: number, overCap: number, cap: number}} route
 * @returns {Standing}
 */
export function routeStanding({ cls, imp }, { level, share, overCap, cap }) {
  const raised = imp + Math.ceil(level * share);
  if (raised <= cap) return { cls, imp: raised };
  return cls > 1 ? { cls: cls - 1, imp: Math.min(cap, Math.max(1, raised - overCap)) } : { cls, imp: cap };
}

/**
 * Which ways a good trades where the market offers it only at an extreme of
 * demand (RR p. 374, the merchandise table's footnote).
 * @param {number} dm
 * @param {{sellFrom: number, buyTo: number}} edge the printed demand modifiers
 * @returns {{buy: boolean, sell: boolean}}
 */
export const scarceWays = (dm, { sellFrom, buyTo }) => ({ buy: dm <= buyTo, sell: dm >= sellFrom });
