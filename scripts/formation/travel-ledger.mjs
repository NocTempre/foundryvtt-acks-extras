// @ts-check
/**
 * A party's travel log, kept in a journal. A finished day is saved in the
 * formation's own record and moved from there, so the record holds only what waits.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { ledgerLink, ledgerRows, registerLedger, settleLedger } from "../lib/ledger.mjs";
import { dateLabel } from "../lib/world-time.mjs";
import { getFormation, getFormations, patchFormation, SETTING_FORMATIONS } from "./formation-model.mjs";

/**
 * @typedef {import("../lib/ledger.mjs").LedgerRow} LedgerRow
 * @typedef {Record<string, unknown> & {id?: string, worldTime?: number | null}} TravelDay
 * @typedef {{id: string, name: string, travel?: {log?: TravelDay[]}}} Formation
 */

const KIND = "travel";

/** The first save of a world's formations makes their setting; later ones change it. */
const SAVES = Object.freeze(["createSetting", "updateSetting"]);

/** @type {(id: string) => Formation | null} */
const formationOf = (id) => {
  /** @type {unknown} */
  const found = getFormation(id);
  return /** @type {Formation | null} */ (found);
};

/**
 * A record keeps its days newest first and a ledger oldest first.
 * @type {(formation: Formation | null) => LedgerRow[]}
 */
const waitingOf = (formation) => [...(formation?.travel?.log ?? [])].reverse().map((/** @type {TravelDay} */ day) => ({ ...day, id: day.id ?? "", time: Number(day.worldTime) || 0 }));

/** @type {(value: unknown) => string | number} */
const shown = (value) => (typeof value === "number" || typeof value === "string" ? value : "");

/**
 * A party's finished days, newest first, and the way to all of them.
 * @param {Formation} formation
 * @param {number} count
 * @returns {{days: LedgerRow[], link: ReturnType<typeof ledgerLink>}}
 */
export function travelDays(formation, count) {
  return { days: ledgerRows(KIND, formation.id, waitingOf(formation)).slice(-count).reverse(), link: ledgerLink(KIND, formation.id) };
}

registerLedger(KIND, {
  title: (id) => (formationOf(id) ? game.i18n.format("ACKS-FORMATION.travel.ledger.title", { name: formationOf(id)?.name ?? "" }) : ""),
  owners: () => /** @type {Formation[]} */ (/** @type {unknown} */ (Object.values(getFormations()))).map(({ id }) => id),
  waiting: (id) => waitingOf(formationOf(id)),
  rewrite: async (id, change) => {
    await patchFormation(id, (/** @type {Formation} */ record) => {
      if (record.travel) record.travel.log = change(waitingOf(record)).reverse();
    });
  },
  columns: [
    { key: "time", label: "ACKS-MARKETS.history.when", value: ({ time }) => dateLabel(time) },
    { key: "day", label: "ACKS-FORMATION.travel.ledger.day", value: ({ day }) => shown(day) },
    { key: "hex", label: "ACKS-FORMATION.travel.ledger.hex", edit: "text", value: ({ hex }) => shown(hex) },
    { key: "miles", label: "ACKS-FORMATION.travel.ledger.miles", edit: "number", value: ({ miles }) => shown(miles) },
    { key: "hours", label: "ACKS-FORMATION.travel.ledger.hours", edit: "number", value: ({ hours }) => shown(hours) },
    { key: "notes", label: "ACKS-MARKETS.report.field.notes", edit: "text", value: ({ notes }) => shown(notes) },
  ],
});

for (const hook of SAVES) {
  Hooks.on(/** @type {"updateSetting"} */ (hook), ({ key }) => {
    if (key !== `${MODULE_ID}.${SETTING_FORMATIONS}`) return;
    for (const { id, travel } of /** @type {Formation[]} */ (/** @type {unknown} */ (Object.values(getFormations())))) {
      if (!travel?.log?.length) continue;
      settleLedger(KIND, id).catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | a party's travel log could not be moved to its journal`, error);
      });
    }
  });
}
