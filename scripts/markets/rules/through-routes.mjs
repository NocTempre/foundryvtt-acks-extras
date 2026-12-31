// @ts-check
/**
 * What the routes between neighbouring markets join beyond them: from A to C
 * by the route A to B and the route B to C. Pure: how far a market trades is
 * for the caller to hold the miles against (JJ p. 203).
 */

/**
 * @typedef {{id: string, ends: [string, string], miles: number, water: boolean}} Leg
 * @typedef {{to: string, miles: number, via: string[], legs: string[]}} Reached a market further on, those passed on the way there and the routes taken
 */

/** @type {(a: Reached, b: Reached) => number} the shorter way first; of two as long the one that passes more markets, since it is made of the nearer routes */
const byWay = (a, b) => a.miles - b.miles || b.legs.length - a.legs.length || a.legs.join(" ").localeCompare(b.legs.join(" "));

/**
 * The shortest way from one market to every other its routes lead to, by road or by water and never by both.
 * @param {string} from
 * @param {Leg[]} legs
 * @param {boolean} water
 * @returns {Reached[]}
 */
export function reachedFrom(from, legs, water) {
  /** @type {Map<string, {leg: Leg, to: string}[]>} */
  const at = new Map();
  for (const leg of legs) {
    if (leg.water !== water || leg.miles <= 0) continue;
    const [one, two] = leg.ends;
    at.set(one, [...at.get(one) ?? [], { leg, to: two }]);
    at.set(two, [...at.get(two) ?? [], { leg, to: one }]);
  }
  /** @type {Map<string, Reached>} */
  const done = new Map();
  /** @type {Reached[]} */
  let open = [{ to: from, miles: 0, via: [], legs: [] }];
  while (open.length > 0) {
    const [next, ...rest] = open.toSorted(byWay);
    open = rest;
    if (!next || done.has(next.to)) continue;
    done.set(next.to, next);
    const via = next.to === from ? [] : [...next.via, next.to];
    for (const { leg, to } of at.get(next.to) ?? []) if (!done.has(to)) open.push({ to, miles: next.miles + leg.miles, via, legs: [...next.legs, leg.id] });
  }
  done.delete(from);
  return [...done.values()];
}
