// @ts-check
/**
 * The trade routes between markets (JJ p. 203), kept as rows of one of the two
 * markets they join, and the SOLE writer of the demand they even out
 * (`goods.demandDerived`), worked out afresh over every market from its base.
 * The Judge's alone.
 */
import { now } from "../../henchmen/time.mjs";
import { evenedOut } from "../rules/trade-network.mjs";
import { marketSets } from "../rules.mjs";
import { printedError, rangeOfTradeFor, routeShift } from "./printed.mjs";

/**
 * @typedef {{category: string, modifier: number}} DemandRow
 * @typedef {{id: string, marketUuid: string, miles: number, water: boolean}} RouteRow
 * @typedef {{demand?: DemandRow[], demandOverrides?: DemandRow[], demandDerived?: DemandRow[], tradeRoutes?: RouteRow[]}} Goods
 * @typedef {{uuid: string, name: string, system: {marketClass?: number | null, market?: {goods?: Goods} | null}, update: (changes: object) => Promise<unknown>}} Place
 * @typedef {{ok?: true, error?: string}} Answer
 * @typedef {{id: string, owner: Place, other: Place | null, miles: number, water: boolean, state: "open" | "far" | "unread" | "noDemand" | "gone"}} Route
 */

/** @returns {Place[]} every market of the world */
const markets = () => /** @type {Place[]} */ (/** @type {unknown} */ ([...game.actors].filter((actor) => "market" in actor.system)));

/** @type {(place: Place) => Goods} */
const goodsAt = (place) => place.system.market?.goods ?? {};

/** The page's figures, once its documents are loaded. */
const loadShift = async () => {
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["generator"]).load();
  return /** @type {import("../rules/trade-network.mjs").Shift | null} */ (routeShift());
};

/**
 * Whether a route moves demand: both markets reach the other by its way, and each has demand of its own to move.
 * @param {Place} owner
 * @param {Place | null} other
 * @param {{miles: number, water: boolean}} way
 * @returns {Route["state"]}
 */
function stateOf(owner, other, { miles, water }) {
  if (!other) return "gone";
  const ranges = [owner, other].map(({ system }) => rangeOfTradeFor(system.marketClass ?? 0)?.[water ? "water" : "road"]);
  if (ranges.some((range) => range === undefined)) return "unread";
  if (ranges.some((range) => miles > (range ?? 0))) return "far";
  return [owner, other].every((place) => goodsAt(place).demand?.length) ? "open" : "noDemand";
}

/**
 * Every route of the world, or those that end at one market.
 * @param {{uuid: string} | null} [place]
 * @returns {Route[]}
 */
export function tradeRoutes(place = null) {
  const all = markets();
  return all.flatMap((owner) => (goodsAt(owner).tradeRoutes ?? []).map(({ id, marketUuid, miles, water }) => {
    const other = all.find(({ uuid }) => uuid === marketUuid) ?? null;
    return { id, owner, other, miles, water, state: stateOf(owner, other, { miles, water }) };
  })).filter(({ owner, other }) => !place || owner.uuid === place.uuid || other?.uuid === place.uuid);
}

/** @type {(rows: DemandRow[] | undefined) => Record<string, number>} */
const byGood = (rows) => Object.fromEntries((rows ?? []).map(({ category, modifier }) => [category, modifier]));

/**
 * Work out every market's evened demand and write what changed. With no page imported nothing is touched.
 * @returns {Promise<Answer>}
 */
export async function evenDemand() {
  if (!game.user.isGM) return { error: "gmOnly" };
  const shift = await loadShift();
  if (!shift) return /** @type {Answer} */ (printedError("tradeRouteProse"));
  const places = markets();
  const goods = [...new Set(places.flatMap((place) => [...goodsAt(place).demand ?? [], ...goodsAt(place).demandOverrides ?? []]).map(({ category }) => category))];
  const links = tradeRoutes().flatMap(({ owner, other, miles, state }) => (state === "open" && other ? [{ ends: /** @type {[string, string]} */ ([owner.uuid, other.uuid]), miles }] : []));
  const values = evenedOut(places.map((place) => ({ uuid: place.uuid, marketClass: place.system.marketClass ?? 0, base: byGood(goodsAt(place).demand), pins: byGood(goodsAt(place).demandOverrides) })), links, { goods, shift });
  for (const place of places) {
    const { demand, demandDerived = [], demandOverrides } = goodsAt(place);
    const base = byGood(demand);
    const pins = byGood(demandOverrides);
    const rows = Object.entries(values.get(place.uuid) ?? {}).filter(([good, value]) => !(good in pins) && value !== (base[good] ?? 0)).map(([category, modifier]) => ({ category, modifier }));
    const held = byGood(demandDerived);
    if (rows.length === demandDerived.length && rows.every(({ category, modifier }) => held[category] === modifier)) continue;
    await place.update({ "system.market.goods.demandDerived": rows, "system.market.goods.demandDerivedTime": now() });
  }
  return { ok: true };
}

/**
 * Even demand out again after a market's base or pins changed, where the world has a route.
 * @returns {Promise<unknown>}
 */
export const afterDemandWrite = async () => (tradeRoutes().length && await loadShift() ? evenDemand() : null);

/**
 * Add a route from one market to another.
 * @param {Place} place
 * @param {{marketUuid: string, miles: number, water: boolean}} route
 * @returns {Promise<Answer>}
 */
export async function addTradeRoute(place, { marketUuid, miles, water }) {
  if (!game.user.isGM) return { error: "gmOnly" };
  if (!marketUuid || marketUuid === place.uuid || Number.isNaN(miles) || miles <= 0) return { error: "routeIncomplete" };
  if (tradeRoutes(place).some(({ owner, other }) => owner.uuid === marketUuid || other?.uuid === marketUuid)) return { error: "routeHeld" };
  await place.update({ "system.market.goods.tradeRoutes": [...goodsAt(place).tradeRoutes ?? [], { id: foundry.utils.randomID(), marketUuid, miles, water }] });
  return evenDemand();
}

/**
 * Take a route away, from whichever end holds it.
 * @param {string} id
 * @returns {Promise<Answer>}
 */
export async function removeTradeRoute(id) {
  if (!game.user.isGM) return { error: "gmOnly" };
  const route = tradeRoutes().find((held) => held.id === id);
  if (!route) return { ok: true };
  await route.owner.update({ "system.market.goods.tradeRoutes": (goodsAt(route.owner).tradeRoutes ?? []).filter((row) => row.id !== id) });
  return evenDemand();
}
