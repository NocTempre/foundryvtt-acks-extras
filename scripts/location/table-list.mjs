// @ts-check
/**
 * The names of rules tables, shared by every surface that lists them.
 */
import { humanize } from "../lib/table-shapes.mjs";

/**
 * The reader-facing name of a table id, derived from the id at render
 * ("typeClassic" → "Type Classic"); no printed name is stored.
 * @param {string} tableId
 */
export const tableLabel = (tableId) => humanize(tableId);
