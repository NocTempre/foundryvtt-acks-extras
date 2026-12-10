/**
 * Stage 2 transform: a domain record's figures, from the staging records the
 * entry press puts for it (`entry-press.mjs` `pressEntry`). It reads records
 * only: it opens no book and matches no word. `domain-record-binding.mjs`
 * `readDomain` holds the reading of the grids; `importing/domains.mjs` writes
 * the actors.
 */
import { readDomain } from "../domain-record-binding.mjs";
import { nodeOfRecords } from "./records.mjs";

/** The cookbook ids this transform stands for: the domain records of the two books that print them. */
export const ENTRIES = new Set([
  "ax1.dom1",
  "ax3.dom1",
  "ax3.dom2",
  "ax3.dom3",
  "ax3.dom4",
  "ax3.dom5",
  "ax3.dom6",
  "ax3.dom7",
]);

/**
 * One domain row's records, read as `readDomain` reads an executed node.
 * @param {{entry: string, field: string, value: *, in: object}[]} records the press's records for `id`
 * @param {string} id the row's cookbook id
 * @param {{label?: function(string): string}} [options] `label` names a column by its key, as `readDomain`'s
 * @returns {{read: object, node: {book: string|null, page: number|null, fields: object}}}
 */
export function domainRead(records, id, { label } = {}) {
  const node = nodeOfRecords(records, id);
  return { read: readDomain(node, { label }), node };
}
