// @ts-check
/**
 * Demand evened out along trade routes (JJ p. 203). Pure: how far a market
 * moves is the imported page's and is passed in.
 */

/**
 * @typedef {{uuid: string, marketClass: number, base: Record<string, number>, pins: Record<string, number>}} Market
 * @typedef {{ends: [string, string], miles: number}} Link
 * @typedef {{smaller: number, equal: number}} Shift the steps a smaller market moves, and those each of two equals moves
 */

/** @type {(from: number, to: number, steps: number) => number} */
const toward = (from, to, steps) => from + Math.sign(to - from) * Math.min(steps, Math.abs(to - from));

/**
 * One good at the two ends of a route. A smaller market moves toward the larger; two equals move toward each other
 * and never past. A pinned value stays, and still draws the other.
 * @param {[Market, Market]} ends
 * @param {[number, number]} values
 * @param {{good: string, shift: Shift}} o
 * @returns {[number, number]}
 */
function met([one, two], [a, b], { good, shift }) {
  const held = (/** @type {Market} */ market) => good in market.pins;
  const gap = one.marketClass - two.marketClass;
  const step = gap ? shift.smaller : Math.min(shift.equal, Math.floor(Math.abs(a - b) / 2));
  return [gap >= 0 && !held(one) ? toward(a, b, step) : a, gap <= 0 && !held(two) ? toward(b, a, step) : b];
}

/**
 * Every market's demand once its routes have evened it out: from the largest market outward, each to its largest
 * neighbour first and the nearest of equals, every route once.
 * @param {Market[]} markets
 * @param {Link[]} links
 * @param {{goods: string[], shift: Shift}} o
 * @returns {Map<string, Record<string, number>>} each market's value for every good
 */
export function evenedOut(markets, links, { goods, shift }) {
  const at = new Map(markets.map((market) => [market.uuid, market]));
  const values = new Map(markets.map(({ uuid, base, pins }) => [uuid, Object.fromEntries(goods.map((good) => [good, pins[good] ?? base[good] ?? 0]))]));
  const open = new Set(links.filter(({ ends }) => ends.every((uuid) => at.has(uuid))));
  for (const market of [...markets].sort((a, b) => a.marketClass - b.marketClass || a.uuid.localeCompare(b.uuid))) {
    const near = [...open].filter(({ ends }) => ends.includes(market.uuid)).flatMap((link) => {
      const other = at.get(link.ends[0] === market.uuid ? link.ends[1] : link.ends[0]);
      return other ? [{ link, other }] : [];
    }).sort((a, b) => a.other.marketClass - b.other.marketClass || a.link.miles - b.link.miles || a.other.uuid.localeCompare(b.other.uuid));
    for (const { link, other } of near) {
      open.delete(link);
      const mine = values.get(market.uuid) ?? {};
      const theirs = values.get(other.uuid) ?? {};
      for (const good of goods) [mine[good], theirs[good]] = met([market, other], [mine[good] ?? 0, theirs[good] ?? 0], { good, shift });
    }
  }
  return values;
}
