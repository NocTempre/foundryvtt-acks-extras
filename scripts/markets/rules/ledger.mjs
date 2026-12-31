/**
 * A trader's own trade history, read out of the markets' ledgers (each
 * location's `marketLog`). Foundry-free. A row is the market's record of one
 * thing that happened there; the rows about a given actor, across the markets
 * that hold them, are that actor's history. Nothing is written here: the
 * ledger is append-only and the engine stamps `actorUuid` (and the actor's
 * signed coin movement, `gp`) as it writes.
 */
import { toCopper, toGp } from "./pricing.mjs";
import { numOrNull } from "../../lib/util.mjs";
import { DASH, gpText } from "../../lib/figure-text.mjs";

/** The row types a trader's history shows; every other ledger row is the market's own business. */
export const HISTORY_TYPES = Object.freeze([
  "purchase",
  "sale",
  "importOrder",
  "importArrived",
  "importLost",
  "commission",
  "commissionDone",
  "job",
  "search",
  "searchFound",
  "extraSearch",
  "ventureAction",
  "ventureCancelled",
  "ventureEntered",
  "ventureLeft",
  "ventureStay",
  "ventureStayedOn",
  "goodsLost",
  "ventureAssessed",
  "ventureSolicited",
  "ventureHaggled",
  "ventureTrade",
  "ventureFailed",
  "rumors",
  "guildhouse",
  "warehouse",
  "loan",
  "investment",
  "carriagePlanned",
  "carriageAsked",
  "carriageAnswer",
  "carriageTaken",
  "carriageDelivered",
]);

/**
 * The rows about the given actors, newest first, capped.
 * @param {Array<{marketUuid:string, marketName:string, rows:object[]}>} ledgers - one per market
 * @param {object} o
 * @param {string[]} o.actorUuids - whose rows
 * @param {number} [o.limit]
 * @returns {Array<{time:number, type:string, note:string, gp:number, costGp:number|null, actorUuid:string, marketUuid:string, marketName:string}>}
 */
export function historyRows(ledgers, { actorUuids = [], limit = 60 } = {}) {
  const who = new Set(actorUuids.filter(Boolean));
  if (!who.size) return [];
  const found = [];
  for (const { marketUuid, marketName, rows } of ledgers ?? []) {
    (rows ?? []).forEach((row, index) => {
      if (!row?.actorUuid || !who.has(row.actorUuid) || !HISTORY_TYPES.includes(row.type)) return;
      found.push({
        index,
        row: {
          time: Number(row.time) || 0,
          type: row.type,
          note: String(row.note ?? ""),
          gp: Number(row.gp) || 0,
          costGp: numOrNull(row.costGp),
          actorUuid: row.actorUuid,
          marketUuid,
          marketName,
        },
      });
    });
  }
  // The ledger is append-only, so rows stamped in one instant sit in the order
  // they happened: the later index is the newer row.
  found.sort((a, b) => b.row.time - a.row.time || b.index - a.index);
  return found.slice(0, Math.max(0, limit)).map((f) => f.row);
}

/** The net coin movement of a history, as the trader saw it (paid negative), summed in copper so it is exact to the copper. */
export const historyNetGp = (rows) => toGp((rows ?? []).reduce((sum, r) => sum + toCopper(r.gp), 0));

/** A gp figure as the history prints it: to the copper, signed, and a dash for nothing. */
export const signedGp = (gp) => {
  const n = toGp(toCopper(gp));
  return n === 0 ? DASH : n > 0 ? `+${gpText(n)}` : gpText(n);
};
