// @ts-check
/**
 * Stage 2 transform: one ruledata document from the staging records the table
 * press puts for it (`table-press.mjs` `tablePress`). It reads records only: it
 * opens no book and matches no word. `tables-binding.mjs` writes the document.
 */

/** The books whose tables this transform serves; a record of any other is left out and said once on the console. */
export const BOOKS = Object.freeze({ rr: true, jj: true, mm: true, tt: true, ax3: true, bta: true, hfh: true, pc: true, axc: true, axc2: true, jsi: true, vop: true, sks: true, cat: true });

/** @typedef {{source: string, entry: string, field: string, value: object, in: {cite: string|null}}} TableRecord */
/** @typedef {{id: string, source: object|undefined, cites: Record<string, string>, tables: Record<string, object>}} TableDoc */

/**
 * The document its records make over what the import already holds of it: a table
 * kept from an earlier read keeps the page it cites, and a fresh one cites its record's.
 *
 * @param {TableRecord[]} records
 * @param {{docId: string, source: object|undefined}} of the document's id and what it names as its source
 * @param {{tables: Record<string, object>, cites: Record<string, string>}} held the tables an earlier import read, and the cites stored for the document
 * @returns {{doc: TableDoc, fresh: Record<string, object>}|null} null where no record is one of this transform's books
 */
export function tableDocument(records, { docId, source }, held) {
  const mine = records.filter((r) => Object.hasOwn(BOOKS, r.source));
  if (mine.length < records.length) console.warn(`acks-extras | ${docId}: tables of a book no transform serves were left out`, records.filter((r) => !mine.includes(r)).map((r) => `${r.source}: ${r.field}`));
  if (!mine.length) return null;
  const fresh = Object.fromEntries(mine.map((r) => [r.field, r.value]));
  const cites = Object.fromEntries(Object.entries(held.cites).filter(([id, cite]) => cite && id in held.tables && !(id in fresh)));
  for (const { field, in: { cite } } of mine) if (cite) cites[field] = cite;
  return { doc: { id: docId, source, cites, tables: { ...held.tables, ...fresh } }, fresh };
}
