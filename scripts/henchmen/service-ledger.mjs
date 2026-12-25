// @ts-check
/**
 * A hireling's older service events, kept in a journal. The newest stay on the
 * hireling's record, where the rules that look back a month read them.
 */
import { actorOfUuid } from "../lib/util.mjs";
import { ledgerLink, registerLedger, settleLedger } from "../lib/ledger.mjs";
import { dateLabel } from "../lib/world-time.mjs";
import { FLAG_RECORD, MODULE_ID } from "./constants.mjs";

/**
 * @typedef {import("../lib/ledger.mjs").LedgerRow} LedgerRow
 * @typedef {{uuid: string, name: string, getFlag: (scope: string, key: string) => {events?: LedgerRow[]} | undefined, update: (change: object) => Promise<unknown>}} Hireling
 */

const KIND = "service";
const KEPT = 200;

/** @type {(uuid: string) => Hireling | null} */
const hirelingOf = (uuid) => /** @type {Hireling | null} */ (/** @type {unknown} */ (actorOfUuid(uuid)));

/** @type {(hireling: Hireling | null) => LedgerRow[]} */
const eventsOf = (hireling) => [...(hireling?.getFlag(MODULE_ID, FLAG_RECORD)?.events ?? [])];

/** @type {(value: unknown) => string} */
const text = (value) => (typeof value === "string" ? value : "");

/** @type {(kind: string, value: unknown) => string} */
const word = (kind, value) => (game.i18n.has(`ACKS-HENCHMEN.${kind}.${text(value)}`) ? game.i18n.localize(`ACKS-HENCHMEN.${kind}.${text(value)}`) : text(value));

/**
 * The way to a hireling's older events.
 * @param {{uuid: string}} hireling
 * @returns {ReturnType<typeof ledgerLink>}
 */
export const olderEvents = ({ uuid }) => ledgerLink(KIND, uuid);

registerLedger(KIND, {
  title: (uuid) => (hirelingOf(uuid) ? game.i18n.format("ACKS-HENCHMEN.service.ledgerTitle", { name: hirelingOf(uuid)?.name ?? "" }) : ""),
  owners: () => [...game.actors].map(({ uuid }) => uuid),
  waiting: (uuid) => eventsOf(hirelingOf(uuid)),
  rewrite: async (uuid, change) => {
    const hireling = hirelingOf(uuid);
    await hireling?.update({ [`flags.${MODULE_ID}.${FLAG_RECORD}.events`]: change(eventsOf(hireling)) });
  },
  keep: KEPT,
  columns: [
    { key: "time", label: "ACKS-MARKETS.history.when", value: ({ time }) => dateLabel(time) },
    { key: "type", label: "ACKS-MARKETS.history.what", value: ({ type }) => word("event", type) },
    { key: "outcome", label: "ACKS-HENCHMEN.service.ledgerOutcome", value: ({ outcome }) => word("outcome", outcome) },
    { key: "note", label: "ACKS-MARKETS.report.field.notes", edit: "text", value: ({ note }) => text(note) },
  ],
});

Hooks.on("updateActor", ({ uuid }, changed) => {
  const { flags } = /** @type {{flags?: Record<string, Record<string, {events?: unknown[]}> | undefined>}} */ (/** @type {unknown} */ (changed));
  if ((flags?.[MODULE_ID]?.[FLAG_RECORD]?.events?.length ?? 0) <= KEPT) return;
  settleLedger(KIND, uuid ?? "").catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | a hireling's older events could not be moved to their journal`, error);
  });
});
