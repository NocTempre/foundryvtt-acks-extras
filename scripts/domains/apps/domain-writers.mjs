// @ts-check
/* global ui */
/**
 * What a domain's window writes when somebody, a place or another domain is
 * put in it, each with its answer in words. The writers that check every other
 * domain are `domains.mjs`'s; the two here that take a line's place, `placeRow`
 * and `joinVassal`, turn a name on the record into the document it stands for.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { foundPlace, hold, setLiege, SETTLEMENT_IMG } from "../domains.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { rowListUpdate } from "../../lib/sheet-rows.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { emptyMarket } from "../../location/data/location-data.mjs";

/** @typedef {{id: string, uuid: string, name: string}} Named a stored row that names one document */
/** @typedef {Named & {role: string, families: number | null, marketClass: number | null}} Holding */
/** @typedef {{id: string, name: string, rulerUuid: string, rulerName: string}} VassalRow */
/** @typedef {{rulerUuid: string, rulerName: string, parentUuid: string, liegeName: string, holdings: Holding[], encounters: Named[], vassalRows: VassalRow[], toObject: () => Record<string, unknown>}} DomainSystem */
/** @typedef {Actor.Stored & {system: DomainSystem}} Domain */
/** @typedef {{actor: Domain, isEditable: boolean, element: HTMLElement, submit: () => Promise<unknown>}} Sheet */
/** @typedef {{uuid: string, name: string}} Linked */
/** @typedef {{ok: boolean, reason?: string, other?: {name: string | null} | undefined}} Result */

const loc = makeLoc(LANG_PREFIX);

/**
 * Say in words why a writer refused. Only the Judge's seat is told which
 * domain holds a place already held (`other`), since a seat that is not the
 * Judge's may not be shown that domain's row.
 * @param {Sheet} sheet
 * @param {Result} result
 * @param {string} name
 */
export function sayRefused({ actor }, { reason, other }, name) {
  if (reason === "notOwner") notifyGuidance("warn", loc("sheet.notOwner", { name: actor.name }));
  else if (reason === "noCreate") notifyGuidance("warn", loc("sheet.noCreate"));
  else if (reason === "held") notifyGuidance("warn", loc("sheet.heldHere", { name }));
  else if (reason === "heldElsewhere") notifyGuidance("warn", other ? loc("sheet.heldElsewhere", { name, other: other.name ?? "" }) : loc("sheet.heldElsewhereUnnamed", { name }));
}

/**
 * Make somebody the ruler, or leave the domain with none.
 * @param {Sheet} sheet
 * @param {Partial<Linked> | null} ruler
 */
export async function putRuler({ actor }, ruler) {
  await actor.update(/** @type {never} */ ({ "system.rulerUuid": ruler?.uuid ?? "", "system.rulerName": ruler?.name ?? "" }));
  if (ruler) ui.notifications.info(loc("sheet.rulerSet", { name: ruler.name ?? "" }));
}

/**
 * Make `liege` the liege of `vassal`, or leave it with none; a loop is refused in words.
 * @param {Linked} vassal
 * @param {Partial<Linked> | null} liege
 * @returns {Promise<boolean>} whether it was done
 */
export async function putLiege(vassal, liege) {
  const { ok, reason } = await setLiege(vassal, liege);
  const said = { vassal: vassal.name, liege: liege?.name ?? "" };
  if (ok) ui.notifications.info(liege ? loc("sheet.liegeSet", said) : loc("frame.liegeCleared", said));
  else if (reason === "cycle") notifyGuidance("warn", loc("sheet.cycle", said));
  else if (reason === "notOwner") notifyGuidance("warn", loc("sheet.notOwner", { name: vassal.name }));
  return ok;
}

/**
 * Hold a place, in the row that only named it where `rowId` says which.
 * @param {Sheet} sheet
 * @param {Partial<Linked> | null} place
 * @param {string} [rowId]
 */
export async function putPlace(sheet, place, rowId = "") {
  const name = place?.name ?? "";
  if (rowId) await sheet.submit();
  const result = /** @type {Result} */ (await hold(sheet.actor, place, rowId ? { id: rowId } : {}));
  if (result.ok) ui.notifications.info(loc("sheet.held", { name }));
  else sayRefused(sheet, result, name);
}

/**
 * Make the place a holding only names, with the families and the market class its row records, and put it in the row.
 * @param {Sheet} sheet
 * @param {string} rowId
 */
export async function placeRow(sheet, rowId) {
  await sheet.submit();
  const row = sheet.actor.system.holdings.find(({ id, uuid }) => id === rowId && uuid === "");
  if (!row) return;
  const settled = row.role === "settlement";
  const market = { ...emptyMarket(), urbanFamilies: row.families, marketClassOverride: row.marketClass };
  const name = [row.name, loc(settled ? "sheet.newSettlement" : "sheet.unnamed")].find(Boolean) ?? "";
  const result = /** @type {Result} */ (await foundPlace(/** @type {never} */ (sheet.actor), { name, role: row.role, rowId, ...(settled ? { img: SETTLEMENT_IMG, system: { market } } : {}) }));
  if (result.ok) ui.notifications.info(loc("frame.founded", { name }));
  else sayRefused(sheet, result, name);
}

/**
 * Put a domain where a vassal's line stood. The line's figures go with it, so the seat is asked.
 * @param {Sheet} sheet
 * @param {string} rowId
 * @param {Partial<Linked> | null} vassal
 */
export async function joinVassal(sheet, rowId, vassal) {
  const { actor } = sheet;
  const row = actor.system.vassalRows.find(({ id }) => id === rowId);
  if (!row || !vassal) return;
  const text = loc("frame.joinConfirm", { name: vassal.name ?? "", line: [row.name, loc("sheet.unnamed")].find(Boolean) ?? "" });
  if (!(await confirmDelete({ title: loc("frame.joinTitle"), text, always: true }))) return;
  await sheet.submit();
  if (!actor.isOwner) sayRefused(sheet, { ok: false, reason: "notOwner" }, "");
  else if (await putLiege(/** @type {Linked} */ (vassal), actor)) await changeRows(sheet, "vassalRows", (rows) => rows.filter(({ id }) => id !== rowId));
}

/**
 * Write one of the domain's lists as `change` leaves it.
 * @param {Sheet} sheet
 * @param {"encounters" | "vassalRows"} list
 * @param {(rows: {id: string}[]) => {id: string}[]} change
 */
async function changeRows({ actor }, list, change) {
  const update = rowListUpdate(actor.system.toObject(), list, (rows) => {
    rows.splice(0, rows.length, ...change([.../** @type {{id: string}[]} */ (rows)]));
  });
  if (update) await actor.update(/** @type {never} */ (update));
}

/**
 * Write one row of a list, once what is typed on the sheet is stored.
 * @param {Sheet} sheet
 * @param {"encounters" | "vassalRows"} list
 * @param {string} rowId
 * @param {object} change
 */
export async function writeRow(sheet, list, rowId, change) {
  await sheet.submit();
  await changeRows(sheet, list, (rows) => rows.map((row) => (row.id === rowId ? { ...row, ...change } : row)));
}
