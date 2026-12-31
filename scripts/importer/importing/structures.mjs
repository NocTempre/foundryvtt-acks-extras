// @ts-check
/* global Item, game, ui */
/**
 * Importing runtime: the structures of the rulebook. One `acks-extras.structure`
 * Item per row of the imported grids that print a fighting strength (RR 132),
 * named and figured by the row. One the world holds is passed over, so a
 * Judge's changes stand.
 */
import { pausePoint } from "../import-run.mjs";
import { MODULE_ID } from "../constants.mjs";
import { figureOf } from "../domain-record-binding.mjs";
import { structureData } from "../../domains/structures.mjs";
import { LANG_PREFIX as DOMAINS } from "../../domains/constants.mjs";
import { parseMoneyCp } from "../../markets/rules/commissions.mjs";
import { citeOf, ensure, optTable } from "../../lib/tables.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { lineOfClaim } from "./state.mjs";
import { claimImport, createDoc, ensureFolderPath, importedItem } from "./target.mjs";
import { importNotice, notice, tablesFirst } from "../notice.mjs";

/** @typedef {{label?: string, cost?: string, structuralHp?: number | null, armorClass?: number | null, unitCapacity?: string | number | null}} GridRow */

const BOOK = "rr";
const DOC = "structures";
/** The grids of the page whose rows are buildings, each with its folder. */
const GRIDS = Object.freeze({ strongholds: "Strongholds", civilian: "Civilian", subterranean: "Subterranean" });
/** Copper pieces in a gold piece. */
const CP_PER_GP = 100;

const FIELD_PREFIX = `${DOMAINS}.structure.field`;
const loc = makeLoc(FIELD_PREFIX);

/**
 * A grid's row as the domain keeps a structure. A capacity printed as a range gives its first figure, and a cost printed as an addition its figure: the note keeps such a cell whole.
 * @param {GridRow} row
 */
export function structureOfRow({ label = "", cost, structuralHp, armorClass, unitCapacity }) {
  const cp = parseMoneyCp(cost);
  const cell = String(unitCapacity ?? "").trim();
  const [first = "", ...rest] = cell.split(" ");
  return {
    name: label.trim(), costGp: cp > 0 ? cp / CP_PER_GP : null, shp: structuralHp ?? null, ac: armorClass ?? null, unitCapacity: figureOf(first),
    note: [rest.length > 0 && `${loc("units")}: ${cell}`, cost?.startsWith("+") && `${loc("cost")}: ${cost}`].filter(Boolean).join(" · "),
  };
}

/**
 * GM: make the structures this world does not hold yet.
 * @param {{quiet?: boolean}} [options] `quiet` inside the import chain
 * @returns {Promise<unknown[]>} the Items made
 */
export async function importStructures({ quiet = false } = {}) {
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmItems"));
    return [];
  }
  await ensure(DOC);
  const made = /** @type {unknown[]} */ ([]);
  let present = 0;
  for (const [grid, folder] of Object.entries(GRIDS)) {
    const rows = Object.values(/** @type {Record<string, GridRow> | null} */ (optTable(DOC, grid)) ?? {});
    const cite = citeOf(DOC, grid) ?? "";
    for (const [i, row] of rows.entries()) {
      await pausePoint();
      const structure = structureOfRow(row);
      if (!structure.name) continue;
      const id = `structure.${grid}.${i + 1}`;
      if (await importedItem(id)) {
        present++;
        continue;
      }
      /** @type {unknown} */
      const doc = await claimImport(id, async () => {
        const place = await ensureFolderPath("Item", ["Structures", folder], lineOfClaim(id, /** @type {never} */ (BOOK)));
        /** @type {unknown} */
        const item = await createDoc(Item, { ...structureData(structure), folder: place?.id ?? null, flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, book: BOOK, kind: "kind.structure", cite }, { run: false }) } } });
        return item;
      });
      if (doc) made.push(doc);
    }
  }
  if (!quiet) ui.notifications.info(importNotice("structures", made.length, present, [tablesFirst(made.length + present, BOOK)]));
  return made;
}
