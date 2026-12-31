/**
 * The rules documents the markets' updates read, as data, one set per family of
 * updates whose documents differ. `trade` is a purchase, a sale, an import
 * order and the month's availability; `sweep` is all that comes due at a market, whose parts read what `trade` and `commission` name;
 * `venture` is a venture day's own entries (a quote, an assessment, a trade);
 * `gate` is the gate's quote alone, whose toll and duty are a stored figure
 * (`gate-toll-figures.mjs`) read with no table, and `availability` for the Bargaining swing; `trade`, `venture` and `gate`
 * name `voyages` for the berth a vehicle's hold is weighed by (`holdOf`); `catalogue` is the
 * merchandise catalogue's rows (a good's label, its price and step, its demand
 * source); `commission` is the worker rates and the research figures a commission is planned from,
 * which `trade` names too, since a magic item is ordered through it;
 * `rangeOfTrade` is the trade-route table; `way` is a route's own way: a ship's draft, a river's current, a road's price and the grounds' paces; `trade` and `venture` also name `magicItems` (a magic item's price and transaction grid) and `identify` is an identification attempt's prose; both name `domain` for what a charter of monopoly does to a trade, and `travel` for a dedicated activity's hours; `fortunes` is what a month brings an investment; `generator` is the demand
 * generator's console, which lists goods from the catalogue and reads the
 * land-revenue counts. The hiring market reads the
 * `availability` document too and has its own entries. `rules.mjs` builds the sets.
 */
export default {
  trade: { docs: ["availability", "mercantile", "magicItems", "voyages", "magicResearch", "domain", "travel"] },
  sweep: { docs: ["availability", "mercantile", "magicItems", "voyages", "magicResearch", "domain", "travel", "construction"] },
  venture: { docs: ["availability", "mercantile", "magicItems", "voyages", "domain", "travel"] },
  gate: { docs: ["mercantile", "voyages", "availability"] },
  catalogue: { docs: ["mercantile"] },
  commission: { docs: ["construction", "magicItems", "magicResearch"] },
  rangeOfTrade: { docs: ["demand"] },
  way: { docs: ["demand", "seaTables", "voyages", "structures", "travel"] },
  identify: { docs: ["magicItems"] },
  fortunes: { docs: ["fortunes"] },
  generator: { docs: ["mercantile", "demand"] },
};
