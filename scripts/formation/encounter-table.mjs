// @ts-check
/* global foundry, game */
/** The party's own encounter table: the uuid its record names, and the dialog whose socket holds it. */
import { drawSocket, isRollTable, socketView } from "../lib/document-socket.mjs";
import { escape, makeLoc } from "../lib/util.mjs";

const loc = makeLoc("ACKS-FORMATION");

/**
 * The table's uuid, "" where the party has none; a record may hold a world table's bare id.
 * @param {string | null | undefined} tableId as the party's record holds it
 */
export function encounterTableUuid(tableId) {
  if (!tableId) return "";
  return tableId.includes(".") ? tableId : `RollTable.${tableId}`;
}

/** The world's roll tables, as the socket's list offers them; a compendium's is dropped in. */
const worldTables = () => /** @type {{tables: {contents: {uuid: string, name: string, img: string | null}[]}}} */ (/** @type {unknown} */ (game)).tables.contents.map(({ uuid, name, img }) => ({ uuid, name, img }));

/**
 * Ask the Judge for the party's encounter table.
 * @param {string} held what the party's record holds
 * @returns {Promise<string | null>} its uuid, "" for none, or null when dismissed
 */
export async function askEncounterTable(held) {
  let tableId = encounterTableUuid(held);
  /**
   * @param {HTMLElement} place
   * @returns {Promise<void>}
   */
  const draw = (place) => drawSocket(place, socketView({ key: "encounterTable", legend: loc("app.table"), icon: "fa-dice", uuid: tableId, hint: loc("app.tableDrop"), listed: true }), {
    takes: isRollTable,
    refusal: loc("app.tableRefused"),
    choices: worldTables,
    write: (uuid) => {
      tableId = uuid;
      return draw(place);
    },
  });
  const answer = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("frame.tweaks.title"), icon: "fa-solid fa-sliders" },
    content: `<div data-socket></div><p class="hint">${escape(loc("app.tableHint"))}</p>`,
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ dialog) => {
      const place = /** @type {HTMLElement | null} */ (dialog.element.querySelector("[data-socket]"));
      if (place) draw(place).catch(console.error);
    },
    ok: { label: loc("frame.tweaks.save"), callback: () => ({ tableId }) },
  });
  return answer ? tableId : null;
}
