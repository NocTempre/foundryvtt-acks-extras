// @ts-check
/* global foundry, game */
/**
 * The "Edited Rules Tables" list: every table of the rules compendium that no longer holds only what an import
 * wrote, each a link to its sheet.
 */
import { rulesPack } from "../../lib/library.mjs";
import { tableDocId, tableStampId } from "../../lib/table-codecs.mjs";
import { ensure, getLayer, PRIORITY } from "../../lib/tables.mjs";
import { presentDocIds } from "../table-source.mjs";
import { tableLabel } from "../table-list.mjs";

/**
 * The links' enricher text, one per edited table, in name order. Loads every document the compendium holds.
 * @returns {Promise<string[]>}
 */
async function editedLinks() {
  const pack = /** @type {{getUuid: (id: string) => string} | null} */ (/** @type {unknown} */ (rulesPack()));
  if (!pack) return [];
  const docIds = presentDocIds();
  await Promise.all(docIds.map((docId) => ensure(docId)));
  return docIds
    .flatMap((docId) => Object.keys(getLayer(docId, PRIORITY.WORLD)?.edited ?? {}).map((tableId) => ({ uuid: pack.getUuid(tableDocId(tableStampId(docId, tableId))), label: `${tableLabel(docId)} — ${tableLabel(tableId)}` })))
    .toSorted((a, b) => a.label.localeCompare(b.label))
    .map(({ uuid, label }) => `@UUID[${uuid}]{${label}}`);
}

/** Opens the list. */
export async function openEditedTables() {
  const links = await editedLinks();
  const rows = await foundry.applications.ux.TextEditor.implementation.enrichHTML(links.map((link) => `<li>${link}</li>`).join(""));
  await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll"],
    window: { title: "ACKS-LOCATION.edited.title", icon: "fa-solid fa-pen", resizable: true },
    content: `<p class="hint">${game.i18n.localize(links.length ? "ACKS-LOCATION.edited.intro" : "ACKS-LOCATION.edited.none")}</p>${links.length ? `<ul>${rows}</ul>` : ""}`,
    modal: false,
    rejectClose: false,
    ok: { label: "ACKS-LIB.documentRecord.close" },
  });
}
