/**
 * The rules documents the markets' updates read, as data, one set per family of
 * updates whose documents differ. `trade` is a purchase, a sale, an import
 * order, the month's availability and a due day of a venture or a search;
 * `venture` adds the city's tables (`cityTravel`), whose gate tolls a venture
 * entry's quote reads; `gate` is the gate's quote alone; `catalogue` is the
 * merchandise catalogue's rows (a good's label, its price and step, its demand
 * source); `commission` is the worker rates a commission is planned from;
 * `rangeOfTrade` is the trade-route table. The hiring market reads the
 * `availability` document too and has its own entries. `rules.mjs` builds the sets.
 */
export default {
  trade: { docs: ["availability", "mercantile"] },
  venture: { docs: ["availability", "mercantile", "cityTravel"] },
  gate: { docs: ["mercantile", "cityTravel"] },
  catalogue: { docs: ["mercantile"] },
  commission: { docs: ["construction"] },
  rangeOfTrade: { docs: ["demand"] },
};
