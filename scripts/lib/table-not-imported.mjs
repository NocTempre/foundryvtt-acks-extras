// @ts-check
/**
 * The error `getTable` throws for a table that is not held: its document was
 * never imported, holds no such table, or its load ended without it. A window
 * part that meets it draws as the not-imported line (`rules/rules-mixin.mjs`);
 * `tables.mjs` re-exports it with `isNotImported`, which also answers for a copy
 * made by another module's loaded `tables.mjs`.
 */
import { isRecord } from "./sheet-rows.mjs";

export class TableNotImported extends Error {
  /**
   * @param {string} docId
   * @param {string} tableId
   */
  constructor(docId, tableId) {
    super(`getTable: no table "${tableId}" in ruledata "${docId}"`);
    this.name = "TableNotImported";
    this.docId = docId;
    this.tableId = tableId;
  }
}

/**
 * Whether a thrown value is a `TableNotImported`, whichever copy of this module made it.
 * @param {unknown} err
 * @returns {err is TableNotImported}
 */
export const isNotImported = (err) => err instanceof TableNotImported || (isRecord(err) && err["name"] === "TableNotImported");
