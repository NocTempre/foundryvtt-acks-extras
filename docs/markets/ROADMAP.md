# Markets — Roadmap

Re-issued 2026-11-14.

## Not built

The trade layer runs from trade routes through venturer powers. What is not built:

- **Miles along a road or a hex route**: a form fills in the straight line
  between two markets' markers, or the Judge's own trade route.
- **Loot as merchandise**, JJ Ch7 venues, and the setting books'
  market-local business rules, contracts tables and venues.
- **Goods handled by a caravan's own crew** (RR 377): the merchants' warehouse
  handles every load, at its pace. One watcher is taken as enough for any
  number of vehicles.
- **The random encounters of a carrier's days of loading** (RR 382): the days
  are counted and nothing is thrown for them.
- **What shippers claim for cargo lost** (RR 382): the card says how much is
  gone, and the Judge settles it.
- **The smuggling throw**: the gate records what is smuggled in and tells
  the Judge; the Smuggling hijink itself (RR §VIII.5) and confiscation are
  the domains feature's hijinks, not built.
- **A Judge's `gateToll` is overwritten only by repair's force.** The
  merged-repair path has no per-field force for `goods.gateToll`: only
  `repair.force` overwrites a value a Judge set, and a re-import does not.
  A per-field force would let Repair reset the one field.
- **A trader's seen prices.** `pricesSeen` on a market report
  (`markets/data/report-data.mjs`) is reserved and nothing writes it.
- **Source-market ledgers for import hubs** — hubs are abstract markets
  with fresh availability per order.
- **Other setting books' market data.** AX1's demand grid (not yet in the
  register), By This Axe's dwarven families-to-class bracket and its Charter
  of Monopoly duty, AX3's printed trade routes, business page and venues, and
  the Treasure Tome's gem, jewelry and special-treasure tables. Each rides the
  row above that first consumes it.
- **Despoilment's demand shift** (AXIOMS) and dwarven ore tables: not trade
  data under the RR; left unless a Judge asks.
- **Detection results mark `detected`.** The spell work's detection results
  (a detect-magic effect, a creature's sense) write nothing to an item's
  `flags["acks-extras"].markets.detected` today: only a treasure deal writes it
  (`false`), and an identification or the Judge's panel sets it true. Linking a
  detection result to the item it names is unbuilt.
