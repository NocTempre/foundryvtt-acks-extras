// @ts-check
/** The Followers dialog's socket for the troop table its platoons are rolled on. */
import { drawSocket, rulesTableUuid, socketView } from "../../lib/document-socket.mjs";
import { makeLoc } from "../../lib/util.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.followers";
const loc = makeLoc(LANG_PREFIX);

/**
 * Draw the socket on the table the form's field names. It takes, and lists,
 * only what the seat may roll on; each table carries its name, since a
 * Player's seat may be shut out of the rules compendium.
 * @param {HTMLElement} place
 * @param {HTMLInputElement} field the form's field, which keeps the table's key
 * @param {{id: string, label: string}[]} options every imported troop table
 * @param {Set<string>} open the keys the seat may take, "" for none
 * @returns {Promise<void>}
 */
export function drawTroopSocket(place, field, options, open) {
  const tables = options.map(({ id, label }) => ({ id, uuid: rulesTableUuid("followers", "troopTypeTables", id), name: label, img: "icons/svg/d20-grey.svg" }));
  const offered = tables.filter(({ id }) => open.has(id));
  const { uuid = "", name = "", img = "" } = tables.find(({ id }) => id === field.value) ?? {};
  const view = socketView({ key: "troopTable", legend: loc("troopTableLabel"), icon: "fa-table-list", uuid, name, img, hint: loc("troopTableDrop"), editable: offered.length > 0, removable: open.has(""), listed: true });
  return drawSocket(place, view, {
    takes: (doc) => offered.some((table) => table.uuid === doc.uuid),
    refusal: loc("troopTableRefused"),
    choices: () => offered,
    write: (taken) => {
      field.value = offered.find((table) => table.uuid === taken)?.id ?? "";
      return drawTroopSocket(place, field, options, open);
    },
  });
}
