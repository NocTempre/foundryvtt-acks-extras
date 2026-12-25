// @ts-check
/* global Hooks */
/**
 * A market's two ledgers, each kept in a journal of its own (`lib/ledger.mjs`):
 * what the market did and for whom, and the fees paid for searches in it.
 */
import { MODULE_ID } from "../constants.mjs";
import { LOCATION_TYPE } from "../../location/constants.mjs";
import { marketLedger, MARKET_LEDGER, SEARCH_LEDGER } from "../../location/data/market-log.mjs";
import { registerLedger, settleLedger } from "../../lib/ledger.mjs";
import { actorOfUuid } from "../../lib/util.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";

/**
 * @typedef {import("../../lib/ledger.mjs").LedgerRow} LedgerRow
 * @typedef {import("../../lib/ledger.mjs").LedgerColumn} LedgerColumn
 * @typedef {{marketLog: LedgerRow[], searchLedger: LedgerRow[]}} Market
 * @typedef {{system?: {market?: Partial<Market>}}} MarketChange
 * @typedef {{uuid: string, name: string, type: string, system: {market: Market | null}, update: (data: object) => Promise<unknown>}} Place
 */

/** @type {Readonly<Record<string, "marketLog" | "searchLedger">>} where each kind's rows wait on the place */
const FIELD = Object.freeze({ [MARKET_LEDGER]: "marketLog", [SEARCH_LEDGER]: "searchLedger" });

/** @type {(uuid: unknown) => Place | null} */
const placeOf = (uuid) => /** @type {Place | null} */ (/** @type {unknown} */ (actorOfUuid(String(uuid))));

/** @type {(uuid: unknown) => string} */
const nameOf = (uuid) => placeOf(uuid)?.name ?? "";

/** @type {(row: LedgerRow & {toObject?: () => LedgerRow}) => LedgerRow} */
const plain = (row) => row.toObject?.() ?? { ...row };

/** @type {(place: Place | null, kind: string) => LedgerRow[]} */
const waitingOf = (place, kind) => (place?.system.market?.[/** @type {"marketLog"} */ (FIELD[kind])] ?? []).map(plain);

/**
 * What a row of the market's ledger is called: the trade history's word, or the hiring set's.
 * @param {string} type
 * @returns {string}
 */
export const rowLabel = (type) => game.i18n.localize(game.i18n.has(`ACKS-MARKETS.history.type.${type}`) ? `ACKS-MARKETS.history.type.${type}` : `ACKS-HENCHMEN.marketLog.${type}`);

/**
 * Whether a request has already been written to the market's ledger, so a repeat of it is refused.
 * @param {unknown} location
 * @param {unknown} resolutionId
 * @returns {boolean}
 */
export const alreadyWritten = (location, resolutionId) => Boolean(resolutionId) && marketLedger(location).some(({ ref }) => ref === resolutionId);

/** @type {LedgerColumn} */
const DAY = { key: "time", label: "ACKS-MARKETS.history.when", value: ({ time }) => dateLabel(time) };
/** @type {LedgerColumn} */
const COIN = { key: "gp", label: "ACKS-MARKETS.history.net", edit: "number", value: ({ gp }) => Number(gp) || 0 };

/** @type {Readonly<Record<string, LedgerColumn[]>>} */
const COLUMNS = Object.freeze({
  [MARKET_LEDGER]: [
    DAY,
    { key: "type", label: "ACKS-MARKETS.history.what", value: ({ type }) => rowLabel(String(type)) },
    { key: "actorUuid", label: "ACKS-MARKETS.history.trader", value: ({ actorUuid }) => nameOf(actorUuid) },
    { key: "note", label: "ACKS-MARKETS.report.field.notes", edit: "text", value: ({ note }) => (typeof note === "string" ? note : "") },
    COIN,
  ],
  [SEARCH_LEDGER]: [DAY, { key: "paidByUuid", label: "ACKS-MARKETS.history.trader", value: ({ paidByUuid }) => nameOf(paidByUuid) }, COIN],
});

for (const kind of [MARKET_LEDGER, SEARCH_LEDGER]) {
  registerLedger(kind, {
    title: (uuid) => (nameOf(uuid) ? game.i18n.format(`ACKS-MARKETS.ledger.title.${kind}`, { name: nameOf(uuid) }) : ""),
    owners: () => [...game.actors].filter(({ type }) => String(type) === LOCATION_TYPE).map(({ uuid }) => uuid),
    waiting: (uuid) => waitingOf(placeOf(uuid), kind),
    rewrite: async (uuid, change) => {
      const place = placeOf(uuid);
      if (place) await serializeMarketWrite(place, () => place.update({ [`system.market.${FIELD[kind]}`]: change(waitingOf(place, kind)) }));
    },
    columns: COLUMNS[kind] ?? [],
  });
}

/** Name each new row as it is saved, so a move to the journal can tell it from the rest. */
Hooks.on("preUpdateActor", (_actor, changed) => {
  const change = /** @type {MarketChange} */ (/** @type {unknown} */ (changed));
  for (const rows of [change.system?.market?.marketLog, change.system?.market?.searchLedger]) {
    if (Array.isArray(rows)) for (const row of rows) row.id ||= foundry.utils.randomID();
  }
});

Hooks.on("updateActor", ({ uuid }, changed) => {
  const change = /** @type {MarketChange} */ (/** @type {unknown} */ (changed));
  for (const kind of [MARKET_LEDGER, SEARCH_LEDGER]) {
    if (!change.system?.market?.[/** @type {"marketLog"} */ (FIELD[kind])]?.length) continue;
    settleLedger(kind, uuid ?? "").catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a market's ledger could not be moved to its journal`, error);
    });
  }
});
