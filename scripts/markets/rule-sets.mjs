/**
 * The rules documents the markets' updates read, as data, one set per family of
 * updates whose documents differ. `trade` is a purchase, a sale, an import
 * order, the month's availability and a due day of a venture or a search;
 * `venture` is a venture day's own entries (a quote, an assessment, a trade);
 * `gate` is the gate's quote alone, whose toll and duty are a stored figure
 * (`gate-toll-figures.mjs`) read with no table; `trade`, `venture` and `gate`
 * name `voyages` for the berth a vehicle's hold is weighed by (`holdOf`); `catalogue` is the
 * merchandise catalogue's rows (a good's label, its price and step, its demand
 * source); `commission` is the worker rates a commission is planned from;
 * `rangeOfTrade` is the trade-route table; `trade` and `venture` also name `magicItems` (a magic item's price and transaction grid) and `identify` is an identification attempt's prose; `generator` is the demand
 * generator's console, which lists goods from the catalogue and reads the
 * land-revenue counts. The hiring market reads the
 * `availability` document too and has its own entries. `rules.mjs` builds the sets.
 */
export default {
  trade: { docs: ["availability", "mercantile", "magicItems", "voyages"] },
  venture: { docs: ["availability", "mercantile", "magicItems", "voyages"] },
  gate: { docs: ["mercantile", "voyages"] },
  catalogue: { docs: ["mercantile"] },
  commission: { docs: ["construction"] },
  rangeOfTrade: { docs: ["demand"] },
  identify: { docs: ["magicItems"] },
  generator: { docs: ["mercantile", "demand"] },
};
