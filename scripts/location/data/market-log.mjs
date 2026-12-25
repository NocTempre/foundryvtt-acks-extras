// @ts-check
/**
 * The market's ledgers as the place holds them: the rows not yet in their
 * journal (`markets/engine/market-ledger.mjs`), which every writer adds to, and the whole.
 */
import { ledgerRows } from "../../lib/ledger.mjs";

/** The kinds of ledger a market keeps. */
export const MARKET_LEDGER = "market";
export const SEARCH_LEDGER = "search";

/**
 * The waiting rows with more added.
 * @param {unknown} rows
 * @param {object[]} entries
 * @returns {object[]}
 */
export const appendMarketLog = (rows, ...entries) => [...(/** @type {object[] | null | undefined} */ (rows) ?? []), ...entries];

/**
 * One of a place's ledgers whole, oldest first: its journal's rows, then those still on the place.
 * @param {unknown} place
 * @param {typeof MARKET_LEDGER | typeof SEARCH_LEDGER} [kind]
 * @returns {import("../../lib/ledger.mjs").LedgerRow[]}
 */
export function marketLedger(place, kind = MARKET_LEDGER) {
  const { uuid = "", system } = /** @type {{uuid?: string, system?: {market?: Record<string, import("../../lib/ledger.mjs").LedgerRow[]> | null}} | null} */ (place) ?? {};
  return ledgerRows(kind, uuid, system?.market?.[kind === MARKET_LEDGER ? "marketLog" : "searchLedger"] ?? []);
}
