// @ts-check
/**
 * The market's ledgers as the place holds them: the rows not yet in their
 * journal (`markets/engine/market-ledger.mjs`), and the whole.
 */
import { ledgerRows } from "../../lib/ledger.mjs";
import { MARKET_LEDGER } from "../../lib/market-queue.mjs";

/** The kinds of ledger a market keeps. */
export { MARKET_LEDGER };
export const SEARCH_LEDGER = "search";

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
