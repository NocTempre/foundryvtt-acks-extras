// @ts-check
/**
 * The routes an import wrote on the library's markets, once their markets stand
 * in the world. A page says which markets a route joins and never how far it
 * is, so such a route comes with no miles: it takes the map's here, as a route
 * a Judge draws does, and points at the world's market instead of the library's.
 * One that passes other markets on the map becomes the routes between them.
 */
import { cookbookId } from "../../lib/library.mjs";
import { layLegs } from "./new-route.mjs";
import { mapsOf } from "./route-ways.mjs";
import { afterDemandWrite, goodsAt, heldRoutes, markets, overRange, routesTurn, writeMarket } from "./trade-routes.mjs";
import { marketSets } from "../rules.mjs";

/** @typedef {import("./trade-routes.mjs").Place} Place */
/** @typedef {import("./trade-routes.mjs").RouteRow} RouteRow */
/** @typedef {import("./route-ways.mjs").Leg} Leg */
/** @typedef {{uuid: string, _stats?: {compendiumSource?: string | null}}} Copy */

/** @type {(row: RouteRow) => boolean} whether a route still waits for its market or its miles */
const waits = ({ miles, marketUuid }) => miles === 0 || marketUuid.startsWith("Compendium.");

/** @type {(uuid: string) => Place | null} the world's market for one a route names, itself or the copy of the library's */
function worldMarket(uuid) {
  const all = markets();
  const held = all.find((place) => place.uuid === uuid);
  if (held || !uuid.startsWith("Compendium.")) return held ?? null;
  const id = cookbookId(/** @type {Parameters<typeof cookbookId>[0]} */ (/** @type {unknown} */ (fromUuidSync(uuid))));
  return all.find((place) => /** @type {Copy} */ (place)._stats?.compendiumSource === uuid || (id && cookbookId(/** @type {Parameters<typeof cookbookId>[0]} */ (/** @type {unknown} */ (place))) === id)) ?? null;
}

/** @type {(owner: Place, row: RouteRow) => {row: RouteRow, legs: Leg[]}} a waiting route with what the world now says of it, and the legs of a way that passes other markets */
function settled(owner, row) {
  const other = worldMarket(row.marketUuid);
  if (!other) return { row, legs: [] };
  const found = { ...row, marketUuid: other.uuid };
  if (row.miles > 0) return { row: found, legs: [] };
  const way = mapsOf(owner, other).flatMap(({ ways }) => ways).find(({ water }) => water === row.water);
  if (!way) return { row: found, legs: [] };
  const through = way.legs.length > 1;
  // A route the book names stands though it is out of range; one that is only drawn on its map leaves that to the range.
  return { row: { ...found, through, miles: way.miles, kept: row.kept && overRange([owner, other], way) !== null }, legs: through ? way.legs : [] };
}

/** @type {(owner: {uuid: string}, row: RouteRow) => string} */
const pairOf = ({ uuid }, { marketUuid, water }) => [water, ...[uuid, marketUuid].toSorted((a, b) => a.localeCompare(b))].join(" ");

/**
 * Give every waiting route of the world's markets its market and its map's miles, where the world has them by now, and work out what they move.
 * @returns {Promise<void>}
 */
export async function settlePrintedRoutes() {
  if (await routesTurn(settle)) await afterDemandWrite();
}

/** @returns {Promise<boolean>} whether a route was settled. Runs inside a turn. */
async function settle() {
  const waiting = markets().filter((place) => (goodsAt(place).tradeRoutes ?? []).some(waits));
  if (waiting.length === 0) return false;
  await marketSets["rangeOfTrade"]?.load();
  const joined = new Set(heldRoutes().filter(({ row }) => !waits(row)).map(({ owner, row }) => pairOf(owner, row)));
  /** @type {{legs: Leg[], water: boolean}[]} */
  const ways = [];
  let wrote = false;
  for (const place of waiting) {
    const rows = (goodsAt(place).tradeRoutes ?? []).map((row) => /** @type {RouteRow & {toObject?: () => RouteRow}} */ (row).toObject?.() ?? { ...row });
    const next = rows.flatMap((held) => {
      if (!waits(held)) return [held];
      const { row, legs } = settled(place, held);
      if (waits(row)) return [row];
      // Two markets joined that way already keep the route they have.
      const pair = pairOf(place, row);
      if (joined.has(pair)) return [];
      joined.add(pair);
      if (legs.length > 0) ways.push({ legs, water: row.water });
      return [row];
    });
    if (JSON.stringify(next) === JSON.stringify(rows)) continue;
    await writeMarket(place, { "system.market.goods.tradeRoutes": next });
    wrote = true;
  }
  for (const { legs, water } of ways) await layLegs(legs, water);
  return wrote;
}

/**
 * A market brought in from the library and now deleted: the routes to it name the library's again, so they find it when it is brought back.
 * @param {Copy} gone
 * @returns {Promise<void>}
 */
export async function waitForReturn({ uuid, _stats }) {
  const source = _stats?.compendiumSource;
  if (source) await routesTurn(renameTo, uuid, source);
}

/** @type {(uuid: string, source: string) => Promise<void>} name the library's market in place of a world's in every route. Runs inside a turn. */
async function renameTo(uuid, source) {
  for (const place of markets()) {
    const rows = goodsAt(place).tradeRoutes ?? [];
    if (rows.every(({ marketUuid }) => marketUuid !== uuid)) continue;
    const next = rows.map((row) => ({ .../** @type {RouteRow & {toObject?: () => RouteRow}} */ (row).toObject?.() ?? row, ...(row.marketUuid === uuid ? { marketUuid: source } : {}) }));
    await writeMarket(place, { "system.market.goods.tradeRoutes": next });
  }
}
