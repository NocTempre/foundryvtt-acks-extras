/**
 * Stage 2 transform: a region's places, from the staging records the region
 * press puts for each row (`region-press.mjs` `pressRegionRow`). It reads
 * records only: it opens no book and matches no word.
 *
 * `REGION_PLACES` names the cookbook rows that stand on this path: the region
 * rows of the books that print a region (its overview and its sites) and the
 * keyed place a book's region pairs with. A row's build is the same whether or
 * not it is listed (`placeBuild`), so a book that prints a region and is not
 * listed yet is built the same way; the list is what a ratchet row's `sources`
 * leaves out.
 */
import { printedNameOf } from "../printed-name.mjs";
import { entryText } from "../prose.mjs";

/** The keyed places that stand on this path: a book's own place that a region site pairs with. */
export const REGION_KEYED = Object.freeze(["ax1.l1"]);

/**
 * The cookbook ids of the places this transform stands for: the region rows of
 * the books that print a region (an overview and sites), then the keyed places.
 */
export const REGION_PLACES = Object.freeze([
  "ax1.site1", "ax1.site2", "ax1.site3", "ax1.site4", "ax1.site5", "ax1.site6",
  "ax3.region",
  "ax3.site1", "ax3.site2", "ax3.site3", "ax3.site4", "ax3.site5", "ax3.site6", "ax3.site7", "ax3.site8", "ax3.site9",
  "ax3.site10", "ax3.site11", "ax3.site12", "ax3.site13", "ax3.site14", "ax3.site15", "ax3.site16", "ax3.site17",
  "ax3.site18", "ax3.site19", "ax3.site20", "ax3.site21", "ax3.site22", "ax3.site23", "ax3.site24", "ax3.site25",
  "ax3.site26", "ax3.site27", "ax3.site28", "ax3.site29", "ax3.site30", "ax3.site31", "ax3.site32", "ax3.site33",
  "ax3.site34", "ax3.site35", "ax3.site36", "ax3.site37", "ax3.site38", "ax3.site39", "ax3.site40", "ax3.site41",
  "ax3.site42", "ax3.site43", "ax3.site44", "ax3.site45", "ax3.site46", "ax3.site47", "ax3.site48", "ax3.site49",
  "ax3.site50", "ax3.site51", "ax3.site52", "ax3.site53",
  ...REGION_KEYED,
]);

/**
 * Whether a keyed place stands on this path. The router sends a region row here
 * by its group, and a keyed place only by this list.
 * @param {string} id
 * @returns {boolean}
 */
export const isRegionKeyed = (id) => REGION_KEYED.includes(id);

/**
 * The executed node a row's records stand for, in the shape the binders read
 * (`{book, page, fields}`), or null where the press put none for `id`.
 * @param {{entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[]} records
 * @param {string} id
 * @returns {{book: string|null, page: number|null, fields: object}|null}
 */
export function placeNode(records, id) {
  const mine = (records ?? []).filter((r) => r.entry === id);
  if (!mine.length) return null;
  return { book: mine[0].in?.book ?? null, page: mine[0].in?.page ?? null, fields: Object.fromEntries(mine.map((r) => [r.field, r.value])) };
}

/**
 * A place's name and notes from its row's records: the heading the page prints,
 * set as a title where it is in capitals (else the row's neutral label), and the
 * page's paragraphs in the stamped block with the citation closing it.
 * @param {{entry: string, field: string, value: *, in: object}[]} records the press's records
 * @param {{id: string, entry: {name?: string, cite?: string}}} row the row's cookbook id and entry
 * @returns {{name: string, notes: string}|null} null where the press put no record for the row
 */
export function placeBuild(records, { id, entry }) {
  const node = placeNode(records, id);
  if (!node) return null;
  return { name: printedNameOf(node, entry.name), notes: entryText(node, id, entry.cite) };
}
