// @ts-check
/* global foundry, fromUuidSync, game */
/**
 * The sockets an override board shows the Judge for the rules tables its press
 * rolls on. Each opens on the table the world reads; another put in its place
 * (`table-swaps.mjs`) is the press's own until the board saves it, and the
 * board's lists are drawn again from it.
 */
import { drawSocket, rulesTableUuid, socketView } from "./document-socket.mjs";
import { parseTableId } from "./table-codecs.mjs";
import { fitsKey, swapForWorld, worldTableOf } from "./table-swaps.mjs";
import { makeLoc } from "./util.mjs";

const LANG_PREFIX = "ACKS-LIB.boardTable";
const loc = makeLoc(LANG_PREFIX);

/** @param {string} uuid */
const shown = (uuid) => /** @type {{name: string, documentName?: string, flags?: unknown} | null} */ (/** @type {unknown} */ (uuid ? fromUuidSync(/** @type {never} */ (uuid)) : null));

/** @typedef {import("./table-swaps.mjs").TableSwap} TableSwap */
/** @typedef {import("./table-swaps.mjs").SwapTable} Table */

/**
 * Draw a board's sockets, and draw its fields again from the table put in one.
 * @param {HTMLElement} root the board's window
 * @param {{swap: TableSwap, fits: (key: string, table: Table) => boolean}} tables
 * @param {() => void} redraw called while this press's tables are the ones read
 */
export async function drawBoardTables(root, { swap, fits }, redraw) {
  const changed = async () => {
    try {
      await swap.begin();
      redraw();
    } finally {
      await swap.end();
    }
  };
  for (const place of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-board-table]"))) await drawOne(place, { swap, fits: (table) => fitsKey(place.dataset["boardTable"] ?? "", table) && fits(place.dataset["boardTable"] ?? "", table) }, changed);
}

/** The line under a table's name: whether it is this press's alone, the world's or the import's. */
const captionOf = (/** @type {TableSwap} */ swap, /** @type {string} */ key) => {
  if (swap.pending(key)) return loc("pending");
  return loc(swap.picked(key) ? "swapped" : "imported");
};

/**
 * One table's socket as a view and what it accepts; null for a table that was never imported, since there is nothing to stand in for.
 * @param {string} key a codec key
 * @param {{legend: string, caption: string, other: string, fits: (table: Table) => boolean, write: (uuid: string) => unknown, editable?: boolean, name?: string}} socket `other` is the table in the imported one's place, "" for none, and `name` the socket's own where a window has several
 */
function tableSocket(key, { legend, caption, other, fits, write, editable = true, name = key }) {
  const { docId = "", tableId = "", subKey = null } = parseTableId(key) ?? {};
  const own = rulesTableUuid(docId, tableId, subKey);
  const imported = shown(own);
  if (!imported) return null;
  const fitting = () => /** @type {{uuid: string, name: string, img?: string}[]} */ (/** @type {unknown} */ (game.tables.filter((table) => fits(/** @type {Table} */ (/** @type {unknown} */ (table))))));
  return {
    view: socketView({ key: name, legend, icon: "fa-table-list", uuid: other || own, caption, removable: Boolean(other), listed: true, editable }),
    socket: {
      takes: (/** @type {import("./document-socket.mjs").Linked} */ doc) => doc.uuid === own || (doc.documentName === "RollTable" && fits(/** @type {Table} */ (/** @type {unknown} */ (doc)))),
      refusal: loc("refused", { name: imported.name }),
      choices: () => [{ uuid: own, name: imported.name, img: "icons/svg/d20-grey.svg", caption: loc("imported") }, ...fitting().map(({ uuid, name: called, img = "" }) => ({ uuid, name: called, img }))],
      write: (/** @type {string} */ uuid) => write(uuid === own ? "" : uuid),
    },
  };
}

/**
 * The socket of a table a window reads all the time, not for one press: another put in it stands for the whole world at once, so only a seat that may change the world's settings can.
 * @param {string} key a codec key
 * @param {{name: string, legend: string, written: () => unknown}} socket
 */
export function worldTableSocket(key, { name, legend, written }) {
  const other = worldTableOf(key);
  const write = async (/** @type {string} */ uuid) => {
    await swapForWorld(key, uuid);
    await written();
  };
  return tableSocket(key, { name, legend, other, caption: loc(other ? "world" : "imported"), fits: (table) => fitsKey(key, table), write, editable: game.user.can("SETTINGS_MODIFY") });
}

/**
 * Draw one table's socket on a board.
 * @param {HTMLElement} place
 * @param {{swap: TableSwap, fits: (table: Table) => boolean}} tables
 * @param {() => Promise<void>} changed
 */
async function drawOne(place, { swap, fits }, changed) {
  const key = place.dataset["boardTable"] ?? "";
  const write = async (/** @type {string} */ uuid) => {
    swap.pick(key, uuid);
    await drawOne(place, { swap, fits }, changed);
    await changed();
  };
  const made = tableSocket(key, { legend: loc(`label.${key.replaceAll(".", "_")}`), other: swap.picked(key), caption: captionOf(swap, key), fits, write });
  if (made) await drawSocket(place, made.view, made.socket);
}

/**
 * Draw a board's fields again, keeping what was typed or picked where it can still be said.
 * @param {HTMLElement} body
 * @param {string} html
 */
export function redrawFields(body, html) {
  const fields = () => /** @type {(HTMLInputElement | HTMLSelectElement)[]} */ ([...body.querySelectorAll("input[name], select[name]")]);
  const said = new Map(fields().map((field) => [field.name, field]));
  const drawn = foundry.utils.parseHTML(`<div>${html}</div>`);
  body.replaceChildren(.../** @type {HTMLElement} */ (drawn).childNodes);
  for (const field of fields()) {
    const before = said.get(field.name);
    if (!before) continue;
    const offered = !field.matches("select") || [...field.querySelectorAll("option")].some(({ value }) => value === before.value);
    if (offered) field.value = before.value;
    if (field.matches('[type="checkbox"], [type="radio"]')) Reflect.set(field, "checked", before.matches(":checked"));
  }
}
