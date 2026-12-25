// @ts-check
/**
 * How far a vassal who is no henchman lies from its lord's trade, and the
 * loyalty that gives (RR 347, JJ 203). Pure module: the ways, the ranges and
 * the loyalty figures are handed in.
 */

/** @typedef {"route" | "way" | "map" | "hand"} Source  A listed trade route, a road or river drawn, the straight line, or typed. */
/** @typedef {{miles: number, water: boolean, source: Source}} Way */
/** @typedef {{miles: number | null, water: boolean, range: string, loyalty: number | null}} Typed  What a hand set; "" and null where it set nothing. */
/** @typedef {{near?: number | null, far?: number | null}} Printed  The page's two loyalties. */
/** @typedef {{way: Way | null, reach: number | null, range: "" | "near" | "far", loyalty: number | null, byHand: {range: boolean, loyalty: boolean}}} Fealty */

/**
 * The way that counts: the shortest within its own range, else the shortest of all.
 * @param {Way[]} ways
 * @param {(water: boolean) => number | null} reachBy how far the lord's settlement trades by land or water
 * @returns {Way | null}
 */
export function bestWay(ways, reachBy) {
  const sorted = ways.toSorted((a, b) => a.miles - b.miles);
  return sorted.find(({ miles, water }) => miles <= (reachBy(water) ?? -1)) ?? sorted[0] ?? null;
}

/**
 * Where a vassal stands: within range or not, and the base loyalty of that. What a hand typed wins over the
 * worked figure, and a senate's one loyalty over the page's two.
 * @param {{ways: Way[], reachBy: (water: boolean) => number | null, typed: Typed, printed: Printed, senate: number | null}} o
 * @returns {Fealty}
 */
export function fealtyFrom({ ways, reachBy, typed, printed, senate }) {
  const way = typed.miles === null ? bestWay(ways, reachBy) : { miles: typed.miles, water: typed.water, source: /** @type {const} */ ("hand") };
  const reach = way && reachBy(way.water);
  const worked = way && reach !== null ? inRange(way.miles <= reach) : "";
  const range = typed.range === "near" || typed.range === "far" ? typed.range : worked;
  return {
    way, reach, range,
    loyalty: typed.loyalty ?? senate ?? (range ? printed[range] ?? null : null),
    byHand: { range: typed.miles !== null || typed.range !== "", loyalty: typed.loyalty !== null },
  };
}

/** @type {(within: boolean) => "near" | "far"} */
const inRange = (within) => (within ? "near" : "far");
