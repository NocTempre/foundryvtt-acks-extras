/**
 * LOCAL-ONLY: every table extraction cites the printed folio its page search lands
 * on, and its document's `source.pages` names that folio under the book's short
 * name. Runs each search the import makes (`extractionLocates` → `locatePageNumber`)
 * against the real books; prints ids and page numbers, never book text. Without
 * the ref lib only the citations are held to each other.
 */
import assert from "node:assert";
import fs from "node:fs";
import { openBook } from "../../scripts/importer/extract.mjs";
import { TABLE_EXTRACTIONS } from "../../scripts/importer/table-extractions.mjs";
import { BOOKS } from "../../scripts/importer/books.mjs";
import { locatePageNumber, extractionLocates } from "../../scripts/importer/table-press.mjs";
import { FILES, booksMissing } from "./reference-lib.mjs";

const bookless = booksMissing("test-extraction-pages");

const docs = {};
/** @type {(book: string) => Promise<{numPages: number}>} */
const open = async (book) => (docs[book] ??= (await openBook(fs.readFileSync(FILES[book]))).doc);

let pass = 0;
const failures = [];
const check = (label, cond) => (cond ? pass++ : failures.push(label));

// The folio a PDF page prints: the PDF's own page label where the file carries
// one, which also checks the book's `printedOffset`; else the offset alone.
const labels = new Map();
async function folioOf(book, doc, page) {
  if (!labels.has(book)) labels.set(book, await doc.getPageLabels());
  const byOffset = page - (BOOKS[book]?.printedOffset ?? 0);
  const label = labels.get(book)?.[page - 1];
  if (!/^\d+$/.test(label ?? "")) return byOffset;
  check(`${book} PDF p${page}: printedOffset agrees with the page label ${label}`, Number(label) === byOffset);
  return Number(label);
}

// "JJ 42-67; RR 281-285" → {JJ: {42…67}, RR: {281…285}}; null when a segment
// names no book.
function citedFolios(pages) {
  const out = {};
  for (const seg of String(pages ?? "").split(";")) {
    const m = /^([A-Z][A-Z0-9]*) (\d.*)$/.exec(seg.trim());
    if (!m) return null;
    const set = (out[m[1]] ??= new Set());
    for (const part of m[2].split(",")) {
      const [a, b = a] = part.trim().split(/[-–]/).map(Number);
      for (let n = a; n <= b; n++) set.add(n);
    }
  }
  return out;
}

for (const [docId, docRec] of Object.entries(TABLE_EXTRACTIONS)) {
  const cited = citedFolios(docRec.source?.pages);
  check(`${docId}: source.pages names a book before its pages`, Boolean(cited));
  for (const [tableId, extraction] of Object.entries(docRec.tables)) {
    for (const { id, args, args: { printedPage } } of extractionLocates(extraction)) {
      const name = `${docId}.${tableId}${id ? `.${id}` : ""}`;
      const locates = Boolean(args.locate || args.locateKey || args.locateHeadingKey);
      check(`${name}: has a locate`, locates);
      const short = BOOKS[args.book]?.short ?? args.book;
      check(`${name}: ${docId} source.pages names ${short} ${printedPage}`, Boolean(cited?.[short]?.has(printedPage)));
      check(`${name}: reads a book with a reference file`, Boolean(FILES[args.book]));
      if (bookless || !locates || !FILES[args.book]) continue;
      const doc = await open(args.book);
      const page = await locatePageNumber(doc, args);
      check(`${name}: located`, page != null);
      if (page == null) continue;
      const folio = await folioOf(args.book, doc, page);
      check(`${name}: cites p${printedPage} and reads folio ${folio}`, folio === printedPage);
    }
  }
}

assert.deepStrictEqual(failures, [], `test-extraction-pages: ${failures.length} failed:\n  ${failures.join("\n  ")}`);
if (!bookless) console.log(`test-extraction-pages: ${pass} checks passed.`);
