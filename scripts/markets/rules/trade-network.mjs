// @ts-check
/**
 * Demand evened out along trade routes (JJ p. 203), each route's part kept
 * apart. Pure: how far a market moves is the imported page's and is passed in.
 */

/**
 * @typedef {{uuid: string, marketClass: number, base: Record<string, number>, pins: Record<string, number>}} Market
 * @typedef {{id: string, ends: [string, string], miles: number}} Link
 * @typedef {Record<string, number>} Figures a figure for each good
 * @typedef {{smaller: number, equal: number}} Shift the steps a smaller market moves, and those each of two equals moves
 * @typedef {{routeId: string, category: string, modifier: number, byHand: number | null}} ShiftRow what one route moves one good by at one market, and the Judge's figure over it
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
 * What each route moves each market's demand by: from the largest market outward, of equals the closest first, each to its largest
 * neighbour first and the nearest of equals, every route once and two markets by one route only.
 * A figure typed over a shift moves the market in its place, and what comes after builds on it.
 * @param {Market[]} markets
 * @param {Link[]} links
 * @param {{goods: string[], shift: Shift, hand?: (routeId: string, uuid: string, good: string) => number | null}} o
 * @returns {{shifts: Map<string, ShiftRow[]>, twice: Set<string>}} each market's rows, and the routes whose two markets a nearer one joins already
 */
export function evenedOut(markets, links, { goods, shift, hand = () => null }) {
  const at = new Map(markets.map((market) => [market.uuid, market]));
  const values = new Map(markets.map(({ uuid, base, pins }) => [uuid, Object.fromEntries(goods.map((good) => [good, pins[good] ?? base[good] ?? 0]))]));
  const shifts = new Map(markets.map(({ uuid }) => [uuid, /** @type {ShiftRow[]} */ ([])]));
  /** @type {Set<string>} */
  const joined = new Set();
  /** @type {Set<string>} */
  const twice = new Set();
  const open = new Set([...links].sort((a, b) => a.miles - b.miles || a.id.localeCompare(b.id)).filter(({ id, ends }) => {
    const pair = ends.toSorted((a, b) => a.localeCompare(b)).join(" ");
    if (joined.has(pair)) twice.add(id);
    return ends.every((uuid) => at.has(uuid)) && !joined.has(pair) && Boolean(joined.add(pair));
  }));
  /** @type {(link: Link, market: Market, good: string, worked: number) => void} */
  const move = ({ id }, { uuid, pins }, category, worked) => {
    if (category in pins) return;
    const byHand = hand(id, uuid, category);
    const held = values.get(uuid) ?? {};
    const was = held[category] ?? 0;
    if (worked !== was || byHand !== null) shifts.get(uuid)?.push({ routeId: id, category, modifier: worked - was, byHand });
    held[category] = byHand === null ? worked : was + byHand;
  };
  /** @type {Set<string>} */
  const done = new Set();
  // Of two markets of one class, the one closest to a market already worked goes first.
  const reach = (/** @type {Market} */ { uuid }) => Math.min(Infinity, ...links.filter(({ ends }) => ends.includes(uuid) && ends.some((end) => done.has(end))).map(({ miles }) => miles));
  while (done.size < markets.length) {
    const largest = Math.min(...markets.filter(({ uuid }) => !done.has(uuid)).map(({ marketClass }) => marketClass));
    const [next] = markets.filter(({ uuid, marketClass }) => !done.has(uuid) && marketClass === largest).map((one) => ({ one, miles: reach(one) })).sort((a, b) => (a.miles === b.miles ? a.one.uuid.localeCompare(b.one.uuid) : a.miles - b.miles));
    if (!next) break;
    const market = next.one;
    done.add(market.uuid);
    const near = [...open].filter(({ ends }) => ends.includes(market.uuid)).flatMap((link) => {
      const other = at.get(link.ends[0] === market.uuid ? link.ends[1] : link.ends[0]);
      return other ? [{ link, other }] : [];
    }).sort((a, b) => a.other.marketClass - b.other.marketClass || a.link.miles - b.link.miles || a.other.uuid.localeCompare(b.other.uuid));
    for (const { link, other } of near) {
      open.delete(link);
      for (const good of goods) {
        // A good with no figure at one end has nothing to move, or to move toward.
        if ([market, other].some(({ base, pins }) => !(good in base || good in pins))) continue;
        const [mine, theirs] = met([market, other], [values.get(market.uuid)?.[good] ?? 0, values.get(other.uuid)?.[good] ?? 0], { good, shift });
        move(link, market, good, mine);
        move(link, other, good, theirs);
      }
    }
  }
  return { shifts, twice };
}
