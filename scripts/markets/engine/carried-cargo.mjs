// @ts-check
/**
 * Cargo carried for others as a gate sees it (RR 372, 380, 382): which items in the packs and holds that enter are a
 * shipper's, and what losing one does to the fee still owed for it. The loads themselves are `carriage.mjs`'s.
 */
import { ITEM_FLAG, LANG, MODULE_ID } from "../constants.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { defineActs, performAside } from "../../lib/market-acts.mjs";
import { actorAt, makeLoc } from "../../lib/util.mjs";
import { asMarket, err } from "./caster-market.mjs";
import { tripsOf } from "./carriage.mjs";
import { mountsOf } from "./caravan-company.mjs";

/**
 * @typedef {import("./caravan-party.mjs").Being} Being
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./carriage.mjs").Trip} Trip
 * @typedef {import("./carriage.mjs").Offer} Offer
 * @typedef {{id: string, name: string, system: {weight6?: number}, flags: Record<string, Record<string, {tripId?: string} | undefined> | undefined>}} Load
 * @typedef {{market: Market, trip: Trip, offer: Offer}} Carried
 */

/** The kind of a gate's row that is carried for others. */
export const CARGO = "cargo";
const STONE_PARTS = 6;
const LANG_PREFIX = `${LANG}.carriage`;
const loc = makeLoc(LANG_PREFIX);

const stonesOf = (/** @type {Load} */ { system: { weight6 = 0 } }) => weight6 / STONE_PARTS;
const tripIdOf = (/** @type {Load} */ { flags }) => flags[MODULE_ID]?.[ITEM_FLAG]?.tripId ?? "";

/** @type {() => Market[]} every market of the world */
const markets = () => /** @type {Market[]} */ (/** @type {unknown} */ (game.actors.filter((actor) => Boolean(/** @type {{system: {market?: {goods?: {trips?: unknown[]}}}}} */ (/** @type {unknown} */ (actor)).system.market?.goods?.trips?.length))));

/**
 * The shipper's offer an item is the load of. Passengers' food and baggage carry the same trip and are nobody's cargo:
 * the load is told by its stones, or by being the trip's only one.
 * @param {Load} item
 * @returns {Carried | null}
 */
function offerOf(item) {
  const id = tripIdOf(item);
  if (!id) return null;
  for (const market of markets()) {
    const trip = tripsOf(market).find((one) => one.id === id && one.status === "open");
    const taken = trip?.offers.filter(({ state }) => state === "taken") ?? [];
    const cargo = taken.filter(({ kind }) => kind !== "travellers");
    const offer = cargo.find((one) => one.taken === stonesOf(item)) ?? (taken.length === 1 ? cargo[0] : undefined);
    if (trip && offer) return { market, trip, offer };
  }
  return null;
}

/**
 * The cargo carried for others in the packs of `members`, on what they ride and in the holds of `vehicles`.
 * @param {Being[]} members
 * @param {Being[]} vehicles
 */
export function cargoAboard(members, vehicles) {
  const holders = new Map([...members, ...mountsOf(members).filter(({ type }) => type !== VEHICLE_TYPE), ...vehicles].map((one) => [one.uuid, one]));
  return [...holders.values()].flatMap(({ uuid, name, items }) => /** @type {Load[]} */ (/** @type {unknown} */ ([...items])).filter((item) => offerOf(item) !== null).map((item) => ({ holderUuid: uuid, holderName: name, itemId: item.id, label: item.name, stones: stonesOf(item) })));
}

/**
 * Lower a seized load's fee to the part already paid, on the market it was taken on at. The seizure names it: a relayed press, which cannot, is refused.
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @returns {Promise<import("../../lib/market-acts.mjs").Answer>}
 */
async function forfeit({ location, given: { tripId, offerId }, save }) {
  if (!tripId) return err("notYours");
  const trips = tripsOf(asMarket(location));
  const row = trips.find(({ id }) => id === tripId)?.offers.find(({ id }) => id === offerId);
  if (row) Object.assign(row, { feeCp: row.paidCp, taken: 0 });
  await save({ "system.market.goods.trips": trips });
  return { ok: true };
}

const FORFEIT = "marketsCargo.forfeit";
defineActs({ [FORFEIT]: { run: forfeit } });

/**
 * Take a seized load out of its hold. What was still owed for it on delivery is not earned; the part paid stays paid.
 * The fee's market writes that in a turn of its own, never waited on here: two seizures crossing between the same
 * markets would wait on each other.
 * @param {{holdUuid: string, itemId: string, count: number}} good
 * @returns {Promise<number>} the stones taken
 */
export async function seizeCargo({ holdUuid, itemId, count }) {
  const hold = /** @type {Actor.Stored | null} */ (await actorAt(holdUuid));
  const item = /** @type {Load | undefined} */ (/** @type {unknown} */ (hold?.items.get(itemId)));
  const carried = item ? offerOf(item) : null;
  if (!hold || !item) return 0;
  await inGoodsTurn(() => hold.deleteEmbeddedDocuments("Item", [itemId]));
  if (!carried) return count;
  const { market, trip, offer } = carried;
  performAside(FORFEIT, market, { tripId: trip.id, offerId: offer.id }, loc("feeLeft", { label: item.name }));
  return count;
}
