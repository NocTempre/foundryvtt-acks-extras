/**
 * What a vehicle's berths and complement mean for its hold: the berth rate,
 * what the printed Crew column means on this vehicle, the freight of a
 * non-motive complement's gear, and the stone a vessel gains for each hand
 * short of her complement.
 *
 *  - A **land vehicle** has no berths: a passenger and the cargo share one
 *    pool, priced at the vehicle's own `cargo.passengerStone` (RR ch. 4),
 *    never a number assumed here.
 *  - A **vessel** has berths, and her crew is not cargo: the two TRADE, at
 *    the book's printed rate per hand (RR ch. 7).
 *
 * WHAT "CREW" MEANS IS PER VEHICLE (RR ch. 4): the same field is a driver on
 * a wagon, a fighting complement on a chariot, the passenger list on a
 * howdah. `hold.mjs` totals the load these feed.
 */

import { servesAsEngine } from "./engine.mjs";
import { VOYAGES_DOC } from "./vehicle-speed.mjs";
import { optTable } from "../lib/tables.mjs";

/**
 * The book's berth: what one unnamed person costs when nobody has weighed
 * them, and the rate a vessel trades hands for hold at. The figure is
 * printed and reads from the imported `voyages` document; a vessel's own
 * typed `passengerStone` (imported with the roster) answers first, so this
 * is only the general rate behind it. Null until imported.
 */
export function berthStone() {
  const v = Number(optTable(VOYAGES_DOC, "berth")?.stone);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * What the printed Crew column MEANS on this vehicle — the three readings
 * ch. 4 gives it, plus a vessel's ordinary crew. Stored on `crew.means`;
 * blank follows the vehicle's kind (see `complementMeans`). Labels reuse the
 * bucket keys: the select and the bucket header are naming the same thing.
 */
export const COMPLEMENT_MEANS = Object.freeze({
  driver: { label: "ACKS-VEHICLES.bucket.driver" },
  warriors: { label: "ACKS-VEHICLES.bucket.warriors" },
  passengers: { label: "ACKS-VEHICLES.bucket.passengers" },
  crew: { label: "ACKS-VEHICLES.bucket.crew" },
});

/**
 * What this vehicle's complement actually IS, which decides what to call it.
 *
 * RR ch. 4 gives one column three meanings, so the vehicle says which it
 * carries. Absent a statement, a vessel is crewed and a land vehicle is driven
 * — the common cases, and both wrong loudly rather than quietly if a howdah
 * arrives unlabelled.
 */
export function complementMeans(vehicle) {
  const stated = vehicle?.crew?.means;
  if (stated === "driver" || stated === "warriors" || stated === "passengers" || stated === "crew") return stated;
  return servesAsEngine(vehicle) || vehicle?.kind === "sea" ? "crew" : "driver";
}

/**
 * The unnamed non-motive complement's freight: each role's typed per-head
 * gear rate times the hands aboard. Named occupants weigh their real gear
 * instead; this prices only the abstraction.
 */
export function unnamedCrewGearStone(vehicle) {
  return (vehicle?.crew?.roles ?? [])
    .filter((r) => !r.motive && Number(r.gearStone) > 0)
    .reduce((sum, r) => sum + Math.max(0, Number(r.aboard) || 0) * Number(r.gearStone), 0);
}

/**
 * The crew-for-cargo trade, running on its own: hands short of the
 * complement leave their berths, and a vessel's hold grows by the imported
 * berth apiece — no switch to flip, because the room physically exists
 * whenever the hands do not. Named crew stand in for typed hands and buy
 * the shortfall back. Null when nothing is short (or not a vessel);
 * `missing` when hands are short but no berth is imported to price them.
 */
export function crewTradeCredit(vehicle, namedCrewCount = 0) {
  if (vehicle?.kind !== "sea") return null;
  const shortfall = Math.max(
    0,
    (vehicle?.crew?.roles ?? []).reduce(
      (sum, r) => sum + Math.max(0, (Number(r.required) || 0) - (Number(r.aboard) || 0)),
      0,
    ) - Math.max(0, Number(namedCrewCount) || 0),
  );
  if (!shortfall) return null;
  const rate = berthStone();
  return { hands: shortfall, stone: rate != null ? shortfall * rate : null, missing: rate == null };
}
