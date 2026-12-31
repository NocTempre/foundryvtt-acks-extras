/**
 * Where an imported table was read, and what a binding makes of it.
 *
 * Every binding that assembles engine tables out of raw ones exports
 * `PRODUCES = { [docId]: { engineKey: rawKey | rawKey[] } }`. Two readers
 * take that one map: `tools/validate-producers.mjs`, which proves every table
 * a feature declares has something that writes it, and `assembledDoc` below,
 * which gives each assembled table the pages of the raw tables it was read
 * from. Pure — Node tests and the gate import it.
 */
import { BOOKS } from "./books.mjs";
import { joinCites } from "../lib/cites.mjs";

export { joinCites } from "../lib/cites.mjs";

/**
 * The printed page one table extraction reads, in the cookbook's citation form
 * (`"RR p.505"`): the extraction's own page, every page a span covers, or each
 * block's page for a table gathered from several. Null for an extraction that
 * names no printed page.
 *
 * @param {object} extraction one `TABLE_EXTRACTIONS` table spec
 * @param {Set<string>} [read] the block ids a run actually read; omitted,
 *        every block cites. A supplement's block that was never opened cites
 *        nothing.
 * @returns {string|null}
 */
export function extractionCite(extraction, read = null) {
  const cites = [];
  const took = (id) => !read || read.has(id);
  const add = (book, page, span = 1) => {
    const from = page == null || page === "" ? Number.NaN : Number(page);
    if (!book || !(from > 0)) return;
    const short = BOOKS[book]?.short ?? String(book).toUpperCase();
    cites.push(`${short} p.${span > 1 ? `${from}-${from + span - 1}` : from}`);
  };
  if (extraction?.blocks) {
    for (const b of extraction.blocks) if (took(b.cultureId)) add(b.book ?? extraction.book, b.printedPage);
  } else if (extraction?.subTables) {
    for (const st of extraction.subTables) if (took(st.id)) add(extraction.book, st.printedPage);
  } else if (extraction?.valueBlocks) {
    for (const b of extraction.valueBlocks) if (took(b.id)) add(extraction.book, b.printedPage);
  } else {
    add(extraction?.book, extraction?.printedPage, extraction?.pageSpan ?? 1);
  }
  return joinCites(cites);
}

/**
 * The document a binding writes back: its raw tables with the engine tables
 * beside them, and each engine table citing the pages of the raw tables
 * `from` (its entry in the binding's `PRODUCES`) names. An engine table whose
 * raw tables carry no page cites nothing rather than a stale page. A table made
 * of several lists, each read from raw tables of its own, may cite each list:
 * `subFrom` (a binding's `SUB_PRODUCES` entry) maps the table's key to
 * `{list: raw table key(s)}`, and the document's `subCites[table][list]` is
 * those raw pages joined. Each assembled table's `subCites` are replaced whole,
 * as its `cites` are; a list the table does not hold is not cited. `subCites`
 * is carried even when empty: a document without it is one whose writer read
 * no list's pages, and the table writer then keeps the pages its parts carry.
 *
 * @param {{id: string, source?: object, cites?: object, subCites?: object, tables?: object}} doc the import's own layer
 * @param {object} engine the assembled tables, by key
 * @param {Record<string, string|string[]>} [from] engine key → the raw table key(s) it reads
 * @param {Record<string, Record<string, string|string[]>>} [subFrom] engine key → list key → the raw table key(s) the list reads
 */
export function assembledDoc(doc, engine, from = {}, subFrom = {}) {
  const cites = { ...doc.cites };
  const subCites = { ...doc.subCites };
  for (const key of Object.keys(engine)) {
    const cite = joinCites([].concat(from[key] ?? []).map((raw) => doc.cites?.[raw]));
    if (cite) cites[key] = cite;
    else delete cites[key];
    const own = {};
    for (const [list, raws] of Object.entries(subFrom[key] ?? {})) {
      const listCite = list in new Object(engine[key]) ? joinCites([].concat(raws).map((raw) => doc.cites?.[raw])) : null;
      if (listCite) own[list] = listCite;
    }
    if (Object.keys(own).length) subCites[key] = own;
    else delete subCites[key];
  }
  return { id: doc.id, source: doc.source, cites, subCites, tables: { ...doc.tables, ...engine } };
}
