// @ts-check
/**
 * How many magic items a market buys in a month, by rarity, all sellers
 * together (TT p. 27). Pure module: the grid is the imported table's, passed
 * in by the engine, which rolls the dice.
 */
import { priceBandOf } from "./availability.mjs";
import { monthlyCount } from "./magic-stock.mjs";

/**
 * @typedef {{rarity: string, byMarketClass: string[], minCost: number, maxCost: number | null}} RarityRow a row of the imported grid
 * @typedef {{rarity: string, partyId: string, monthStartTime: number, sold: number}} SoldRow what one covenant sold in a month
 * @typedef {{rarity: string, typed: number | null, monthStartTime: number, roll: number | null}} LimitRow a limit typed over the grid's, until it is cleared, and the month's roll for a chance
 * @typedef {{marketClass: number, divisor: number | null, month: number, sold: SoldRow[], limits: LimitRow[]}} MarketMonth
 */

/**
 * One rarity's month at a market: `limit` is the typed one, or what the grid
 * is certain of and the roll added; `pending` says the chance of one more is
 * not rolled yet, and `room` is what is left for every seller.
 * @typedef {{rarity: string, worked: number, chance: number, roll: number | null, typed: number | null, limit: number, pending: boolean, sold: number, room: number}} Standing
 */

/**
 * @param {RarityRow} row
 * @param {MarketMonth} market
 * @returns {Standing}
 */
export function standingOf(row, { marketClass, divisor, month, sold, limits }) {
  const { rarity } = row;
  const { whole, chance } = monthlyCount(/** @type {never} */ (row), marketClass, divisor);
  const held = limits.find((limit) => limit.rarity === rarity);
  const typed = held?.typed ?? null;
  const roll = held?.monthStartTime === month ? held.roll : null;
  const worked = whole + (roll !== null && roll <= chance ? 1 : 0);
  const limit = typed ?? worked;
  const all = soldIn(sold, { rarity, month });
  return { rarity, worked, chance, roll, typed, limit, pending: typed === null && chance > 0 && roll === null, sold: all, room: Math.max(0, limit - all) };
}

/**
 * The rarity a magic item of a value sells as, null for one worth nothing.
 * @param {number} valueGp
 * @param {RarityRow[]} rows
 * @returns {RarityRow | null}
 */
export const rarityOf = (valueGp, rows) => /** @type {RarityRow | null} */ (priceBandOf(valueGp, rows));

/**
 * What a month sold of a rarity, by every covenant or by one.
 * @param {SoldRow[]} rows
 * @param {{rarity: string, month: number, partyId?: string | null}} of
 * @returns {number}
 */
export const soldIn = (rows, { rarity, month, partyId = null }) => rows
  .filter((row) => row.rarity === rarity && row.monthStartTime === month && (partyId === null || row.partyId === partyId))
  .reduce((sum, row) => sum + row.sold, 0);

/**
 * The month's rows with one covenant's count of a rarity set; other months' rows go.
 * @param {SoldRow[]} rows
 * @param {SoldRow} set
 * @returns {SoldRow[]}
 */
export const withSold = (rows, set) => [
  ...rows.filter((row) => row.monthStartTime === set.monthStartTime && !(row.rarity === set.rarity && row.partyId === set.partyId)),
  ...(set.sold > 0 ? [set] : []),
];

/**
 * The limits with one rarity's typed figure or roll changed; a row that says nothing for this month goes.
 * @param {LimitRow[]} rows
 * @param {{rarity: string, month: number, typed?: number | null, roll?: number | null}} change
 * @returns {LimitRow[]}
 */
export function withLimit(rows, { rarity, month, ...change }) {
  const held = rows.find((row) => row.rarity === rarity);
  const now = { rarity, typed: held?.typed ?? null, monthStartTime: month, roll: held?.monthStartTime === month ? held.roll : null, ...change };
  return [...rows.filter((row) => row.rarity !== rarity), now].filter((row) => row.typed !== null || (row.roll !== null && row.monthStartTime === month));
}
