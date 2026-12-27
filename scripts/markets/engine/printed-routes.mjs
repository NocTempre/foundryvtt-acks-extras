// @ts-check
/**
 * The routes an import wrote on the library's markets, once their markets stand
 * in the world. A page says which markets a route joins and never how far it
 * is, so such a route comes with no miles: it takes the map's here, as a route
 * a Judge draws does, and points at the world's market instead of the library's.
 */
import { cookbookId } from "../../lib/library.mjs";
import { mapsOf } from "./route-ways.mjs";
import { afterDemandWrite, goodsAt, markets, overRange, writeMarket } from "./trade-routes.mjs";
import { marketSets } from "../rules.mjs";

/** @typedef {import("./trade-routes.mjs").Place} Place */
/** @typedef {import("./trade-routes.mjs").RouteRow} RouteRow */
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

/** @type {(owner: Place, row: RouteRow) => RouteRow} a waiting route with what the world now says of it */
function settled(owner, row) {
  const other = worldMarket(row.marketUuid);
  if (!other) return row;
  const found = { ...row, marketUuid: other.uuid };
  if (row.miles > 0) return found;
  const way = mapsOf(owner, other, { legs: false }).flatMap(({ ways }) => ways).find(({ water }) => water === row.water);
  return way ? { ...found, miles: way.miles, kept: overRange([owner, other], way) !== null } : found;
}

/**
 * Give every waiting route of the world's markets its market and its map's miles, where the world has them by now, and work out what they move.
 * @returns {Promise<void>}
 */
export async function settlePrintedRoutes() {
  const waiting = markets().filter((place) => (goodsAt(place).tradeRoutes ?? []).some(waits));
  if (waiting.length === 0) return;
  await marketSets["rangeOfTrade"]?.load();
  let wrote = false;
  for (const place of waiting) {
    const rows = (goodsAt(place).tradeRoutes ?? []).map((row) => /** @type {RouteRow & {toObject?: () => RouteRow}} */ (row).toObject?.() ?? { ...row });
    const next = rows.map((row) => (waits(row) ? settled(place, row) : row));
    if (JSON.stringify(next) === JSON.stringify(rows)) continue;
    await writeMarket(place, { "system.market.goods.tradeRoutes": next });
    wrote = true;
  }
  if (wrote) await afterDemandWrite();
}

/**
 * A market brought in from the library and now deleted: the routes to it name the library's again, so they find it when it is brought back.
 * @param {Copy} gone
 * @returns {Promise<void>}
 */
export async function waitForReturn({ uuid, _stats }) {
  const source = _stats?.compendiumSource;
  if (!source) return;
  for (const place of markets()) {
    const rows = goodsAt(place).tradeRoutes ?? [];
    if (rows.every(({ marketUuid }) => marketUuid !== uuid)) continue;
    const next = rows.map((row) => ({ .../** @type {RouteRow & {toObject?: () => RouteRow}} */ (row).toObject?.() ?? row, ...(row.marketUuid === uuid ? { marketUuid: source } : {}) }));
    await writeMarket(place, { "system.market.goods.tradeRoutes": next });
  }
}
