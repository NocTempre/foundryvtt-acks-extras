/**
 * Table import binding: materialize ruledata tables from the seat's connected
 * PDFs and hand them to the lib `ruledata-import` contract (provider: the
 * location feature) at world priority, where other features read them from the
 * lib's tables registry. No values ship; they are read from the reader's book.
 * Tables MERGE into any doc already imported, so coverage grows one book or
 * one table at a time.
 */
import { pageItems } from "./extract.mjs";
import { extractTable, pdfGuess } from "./table-extract.mjs";
import { caseCarriesNothing, findHeading, holdsKey, titleCaseHeading } from "./printed-name.mjs";
import { TABLE_EXTRACTIONS } from "./table-extractions.mjs";
import { BOOKS } from "./books.mjs";
import { extractionCite } from "./produces.mjs";
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { getLayer, missingRowKeys, PRIORITY } from "../lib/tables.mjs";

/**
 * A page reader that extracts each (document, page) once for as long as it is
 * held. A read that rejects is forgotten, so the next extraction tries the page again.
 *
 * @returns {(doc: object, pageNo: number) => Promise<{items: object[]}>} the
 *   same shape as `pageItems`; the items are shared between callers, which
 *   read them and never write them.
 */
function pageReader() {
  const perDoc = new WeakMap();
  return (doc, pageNo) => {
    let pages = perDoc.get(doc);
    if (!pages) perDoc.set(doc, (pages = new Map()));
    if (!pages.has(pageNo)) {
      const read = pageItems(doc, pageNo);
      pages.set(pageNo, read);
      read.catch(() => pages.delete(pageNo));
    }
    return pages.get(pageNo);
  };
}

/** The smallest run height a heading is set at when an extraction does not say. */
const HEAD_H = 11;

/**
 * The PDF page that holds what `extraction` names, searched outward from
 * `pdfGuess` and then through the whole book; null when no page holds it.
 * A page is named by a phrase (`locate`), by the key of a name one of its runs
 * holds (`locateKey`), or by the key of a heading set at `headH` or taller
 * (`locateHeadingKey`). The two keys are `printKey`s, so the extraction names the
 * page without writing what is printed on it.
 * `read` is the page reader (`pageItems` unless a caller holds a cache).
 */
export async function locatePageNumber(doc, extraction, read = pageItems) {
  const guess = pdfGuess(extraction);
  const order = [];
  for (let d = 0; d <= (extraction.searchRadius ?? 12); d++) {
    // Both sides stay inside 1..numPages: a guess past the end reads no page the book lacks.
    const inBook = (p) => p >= 1 && p <= doc.numPages;
    if (inBook(guess + d)) order.push(guess + d);
    if (d && inBook(guess - d)) order.push(guess - d);
  }
  const seen = new Set(order);
  for (let p = 1; p <= doc.numPages; p++) if (!seen.has(p)) order.push(p);
  const bare = (s) => String(s).replace(/\s+/g, "").toLowerCase();
  for (const p of order) {
    const { items } = await read(doc, p);
    let hit;
    if (extraction.locateHeadingKey) hit = !!findHeading(items, extraction.headH ?? HEAD_H, extraction.locateHeadingKey);
    else if (extraction.locateKey) hit = items.some((i) => holdsKey(i.str, extraction.locateKey));
    else if (extraction.locateBare) hit = bare(items.map((i) => i.str).join("")).includes(bare(extraction.locate));
    else hit = items.map((i) => i.str).join(" ").includes(extraction.locate);
    if (hit) return p;
  }
  return null;
}

/**
 * How many pages an extraction is handed: its `pageSpan` (each read alike and
 * merged, or read together where it has `windows`), or `readPages` where
 * pages beyond the table's own are read for their words and the citation names
 * the table's page alone.
 */
export const extractionPages = (extraction) => extraction.pageSpan ?? extraction.readPages ?? 1;

/** The located page's items; with `pageSpan` or `readPages`, one items array per page of the span. */
async function locatePage(doc, extraction, read) {
  const p = await locatePageNumber(doc, extraction, read);
  if (p == null) return null;
  const { items } = await read(doc, p);
  if (extractionPages(extraction) === 1) return items;
  // Multi-page tables (the JJ occupation packages) merge the span.
  const span = [items];
  for (let k = 1; k < extractionPages(extraction) && p + k <= doc.numPages; k++) span.push((await read(doc, p + k)).items);
  return span;
}

/**
 * Read a plain table extraction from what `locatePage` returned. An extraction with
 * `windows` reads its whole span as one text (`prose-rows.mjs`); a `pageSpan`
 * without them reads each page alike and merges; any other reads one page.
 */
export function extractPlain(items, extraction) {
  if (extractionPages(extraction) === 1) return extractTable(items, extraction);
  if (extraction.windows || extraction.rowsFrom) return extractTable(items[0], { ...extraction, span: items });
  return Object.assign({}, ...items.map((pg) => extractTable(pg, extraction)));
}

// The search each kind of block makes. A culture block's anchor is the key of a
// list's first name, and its list may wrap onto the next page; its heading is
// searched on its own page, which need not be the list's.
const blockLocate = (extraction, block) => ({ book: block.book ?? extraction.book, printedPage: block.printedPage, locateKey: block.anchorKey, pageSpan: 2 });
const headingLocate = (extraction, block) => ({ book: block.heading.book ?? extraction.book, printedPage: block.heading.printedPage, locateHeadingKey: block.heading.key, headH: block.heading.headH });
const subTableLocate = (extraction, st) => ({ book: extraction.book, printedPage: st.printedPage, locate: st.locate ?? st.anchor, locateBare: true });
const valueBlockLocate = (extraction, block) =>
  block.section
    ? { book: extraction.book, printedPage: block.printedPage, locateHeadingKey: block.section.key, headH: block.section.headH }
    : { book: extraction.book, printedPage: block.printedPage, locate: block.locate, locateBare: true };

/**
 * Every page search one extraction makes, as `[{id, args}]`: `args` is what the
 * import hands `locatePage`, `id` names the block (null for the extraction
 * itself). A culture block naming a heading adds `<cultureId>.heading`.
 */
export function extractionLocates(extraction) {
  if (extraction.valueBlocks) return extraction.valueBlocks.map((b) => ({ id: b.id, args: valueBlockLocate(extraction, b) }));
  if (extraction.blocks) {
    return extraction.blocks.flatMap((b) => [
      { id: b.cultureId, args: blockLocate(extraction, b) },
      ...(b.heading ? [{ id: `${b.cultureId}.heading`, args: headingLocate(extraction, b) }] : []),
    ]);
  }
  if (extraction.subTables) return extraction.subTables.map((st) => ({ id: st.id, args: subTableLocate(extraction, st) }));
  return [{ id: null, args: extraction }, ...(extraction.over ? [{ id: "over", args: extraction.over }] : [])];
}

/** Whether a stored citation names a page of `book` (`"TT p.19"`). */
export function citeIsFrom(cite, book) {
  const short = BOOKS[book]?.short ?? String(book).toUpperCase();
  return String(cite ?? "").split(/;\s*/).some((part) => part.trim().startsWith(`${short} p.`));
}

/**
 * Read one plain table extraction. An extraction carrying `over` is read from that
 * book's page where the book is open and the page locates, and from its own
 * book otherwise; `over.empty` stores an empty table, for a segment the
 * overlaying book prints in one piece with its neighbour. A table already
 * stored under that book's citation is never replaced by the extraction's own
 * book's read: a seat without the overlaying book keeps it, and one whose
 * overlaying page does not locate does too.
 *
 * @param {object} extraction one plain `TABLE_EXTRACTIONS` table spec
 * @param {Map} sessionDocs bookId → { doc } for the connected books
 * @param {Function} read the page reader
 * @param {string|null} [storedCite] the citation of the table already stored under this id
 * @returns {Promise<{table?: object, used?: object, kept?: boolean, absent?: string, noBook?: string, missing?: string}>}
 *   `table` and `used` (the extraction that read it) when a table was read; `kept`
 *   when the stored table stands; `absent` the overlaying book that is not
 *   open; `noBook` the extraction's own book when it is not open; `missing` why a
 *   page was not found.
 */
export async function readPlainTable(extraction, sessionDocs, read, storedCite = null) {
  const over = extraction.over;
  let absent = null;
  if (over) {
    const held = citeIsFrom(storedCite, over.book);
    const session = sessionDocs.get(over.book);
    if (session?.doc) {
      const items = await locatePage(session.doc, over, read);
      if (items) return { table: over.empty ? {} : extractTable(items, over), used: over };
      if (held) return { kept: true, missing: "page not found" };
    } else {
      absent = over.book;
      if (held) return { kept: true, absent };
    }
  }
  const session = sessionDocs.get(extraction.book);
  if (!session?.doc) return { noBook: extraction.book, ...(absent ? { absent } : {}) };
  const items = await locatePage(session.doc, extraction, read);
  if (!items) return { missing: "page not found", ...(absent ? { absent } : {}) };
  const table = extractPlain(items, extraction);
  return { table, used: extraction, ...(absent ? { absent } : {}) };
}

/** Every book a table extraction or one of its blocks reads. */
export function tableExtractionBooks() {
  const books = new Set();
  for (const doc of Object.values(TABLE_EXTRACTIONS)) {
    for (const extraction of Object.values(doc.tables)) {
      if (extraction.book) books.add(extraction.book);
      if (extraction.over?.book) books.add(extraction.over.book);
      for (const block of extraction.blocks ?? []) {
        if (block.book ?? extraction.book) books.add(block.book ?? extraction.book);
        if (block.heading?.book) books.add(block.heading.book);
      }
    }
  }
  return books;
}

/**
 * One culture block's name lists, read from the pages `span` (the located
 * page and the one after it). The page is two-column and a list wraps
 * column to column to page, so the columns are stitched into one virtual
 * column starting from the side that holds the block's first name; the list
 * then starts at the row holding that name's key.
 */
export function cultureNames(span, extraction, block) {
  const seg = (pg, side) => (pg ?? []).filter((it) => (side === "L" ? it.x >= 25 && it.x < 295 : it.x >= 295 && it.x < 585));
  const run = span[0].find((it) => holdsKey(it.str, block.anchorKey));
  const startSide = run && run.x >= 295 ? 1 : 0;
  const flow = [[span[0], "L"], [span[0], "R"], [span[1], "L"], [span[1], "R"]].slice(startSide);
  const stitched = flow.flatMap(([pg, side], si) =>
    seg(pg, side).map((it) => ({ ...it, x: side === "R" ? it.x - 268 : it.x, y: it.y + si * 2000, _p2: si > 0 }))
  );
  return extractTable(stitched, { ...extraction, blocks: null, column: { xMin: 25, xMax: 320 }, startAfterKey: block.anchorKey });
}

/**
 * The tables layer `P` holds for `docId`, less any the layers beneath it supply
 * identically. Such a table changes no read, and keeping it would freeze the
 * lower layer's copy.
 */
export function ownTables(docId, P) {
  const beneath = {};
  for (const q of Object.values(PRIORITY).filter((x) => x < P).sort((a, b) => a - b)) {
    Object.assign(beneath, getLayer(docId, q)?.tables ?? {});
  }
  const same = (k, v) => k in beneath && JSON.stringify(beneath[k]) === JSON.stringify(v);
  return Object.fromEntries(Object.entries(getLayer(docId, P)?.tables ?? {}).filter(([k, v]) => !same(k, v)));
}

/**
 * How many table extractions a run works through — the denominator a caller needs
 * to draw a progress bar, without it having to know the extraction shape.
 *
 * @param {string[]|Set<string>} [only] ruledata document ids; omitted, every one.
 */
export const tableExtractionCount = (only = null) => {
  const pick = only ? new Set(only) : null;
  return Object.entries(TABLE_EXTRACTIONS).reduce(
    (n, [docId, doc]) => (pick && !pick.has(docId) ? n : n + Object.keys(doc.tables).length),
    0,
  );
};

/**
 * Read the ruledata tables from the connected books and merge each document
 * into the store's world layer.
 *
 * An extraction or culture block marked `optional` comes from a supplement: a book
 * it needs that is not open is reported apart from the books the core tables
 * need, so a seat without the supplement is told what it is missing rather
 * than warned.
 *
 * A page is extracted once per call however many extractions search it, and read
 * again by the next call.
 * See docs/importer/DECISIONS.md, "A bulk import reads each page once".
 *
 * @param {Map} sessionDocs - bookId → { doc } for connected books
 * @param {object} [options]
 * @param {number} [options.priority] - acksLib table priority (default WORLD)
 * @param {(name: string) => void} [options.onProgress] - called once per extraction,
 *        found or not: locating a table scans pages until it hits, so a full run
 *        is minutes and the caller is the one holding the progress bar.
 * @param {string[]|Set<string>} [options.only] - ruledata document ids to read;
 *        omitted, every one. A subset is what makes re-reading ONE document
 *        affordable — a full run scans pages for every extraction there is.
 * @returns {Promise<{imported, missingBooks, optionalBooks, missingTables, incomplete}>}
 *   `missingBooks` and `optionalBooks` are book labels; a book any required
 *   extraction needs is listed only as missing. `incomplete` is one
 *   `{docId, tableId, rows}` per table this run read whose page held no such
 *   row, `rows` the missing row keys (a table stores a placeholder there, which
 *   no read matches).
 */
export async function importTables(sessionDocs, { priority, onProgress, only = null } = {}) {
  const pick = only ? new Set(only) : null;
  const svc = services.get("ruledata-import");
  if (!svc) {
    throw new Error(`${MODULE_ID}: the ruledata-import service is not registered. The location feature registers it when the world starts; reload the world, and read the console for the error that stopped it if it is still missing.`);
  }
  const P = priority ?? PRIORITY.WORLD;
  const report = { imported: [], missingBooks: new Set(), missingTables: [], incomplete: [] };
  const optionalBooks = new Set();
  const read = pageReader();
  const bookMissing = (book, optional) => (optional ? optionalBooks : report.missingBooks).add(book);

  // A culture's name as its own heading prints it: the heading group whose key
  // the block holds, set as a title when the page's case carries nothing.
  // Null when the book that prints it is not open or the page does not hold it,
  // and the block's neutral label stands.
  const headingLabel = async (extraction, block) => {
    if (!block.heading) return null;
    const session = sessionDocs.get(block.heading.book ?? extraction.book);
    if (!session?.doc) return null;
    const items = await locatePage(session.doc, headingLocate(extraction, block), read);
    const group = items && findHeading(items, block.heading.headH ?? HEAD_H, block.heading.key);
    if (!group) return null;
    return caseCarriesNothing(group.text) ? titleCaseHeading(group.text) : group.text;
  };

  // Self-locating culture blocks: the key of a list's first name finds the
  // page and print column; two-column reading order is stitched into one
  // virtual column so a list can wrap column→column→page.
  const runBlocks = async (extraction) => {
    const list = {};
    for (const block of extraction.blocks) {
      const bk = block.book ?? extraction.book;
      const session = sessionDocs.get(bk);
      if (!session?.doc) { bookMissing(bk, block.optional ?? extraction.optional); continue; }
      const span = await locatePage(session.doc, blockLocate(extraction, block), read);
      if (!span) { report.missingTables.push(`cultures.${block.cultureId} (page not found)`); continue; }
      const names = cultureNames(span, extraction, block);
      const label = await headingLabel(extraction, block);
      list[block.cultureId] = { ...block.meta, ...(label ? { label } : {}), ...names };
    }
    return { list };
  };

  // Occupation sub-tables: window geometry is explicit per table (the JJ
  // mixes half-page pairs, quarter tables, and full-width layouts).
  const runSubTables = async (extraction) => {
    const categories = {};
    const session = sessionDocs.get(extraction.book);
    if (!session?.doc) { bookMissing(extraction.book, extraction.optional); return null; }
    for (const st of extraction.subTables) {
      const items = await locatePage(session.doc, subTableLocate(extraction, st), read);
      if (!items) { report.missingTables.push(`occupationSubTables.${st.id} (page not found)`); continue; }
      const windowed = items.filter((it) => it.x >= st.window[0] && it.x < st.window[1]);
      categories[st.id] = extractTable(windowed, { ...extraction, subTables: null, startAfter: st.anchor, bandWindow: st.bandWindow, occWindow: st.occWindow, specialWindow: st.specialWindow });
    }
    return { categories };
  };

  // Per-entity prose blocks (class restrictions): each block self-locates
  // its own page and contributes one keyed entry.
  const runValueBlocks = async (extraction) => {
    const out = {};
    const session = sessionDocs.get(extraction.book);
    if (!session?.doc) { bookMissing(extraction.book, extraction.optional); return null; }
    for (const block of extraction.valueBlocks) {
      // A value that reads on past its page (`runOn`) is handed the next page too.
      const runsOn = block.values.some((v) => v.runOn);
      const found = await locatePage(session.doc, { ...valueBlockLocate(extraction, block), ...(runsOn ? { pageSpan: 2 } : {}) }, read);
      if (!found) continue; // a printing without that class simply omits it
      const [items, runOn] = runsOn ? found : [found];
      // A block may bound its own page: a column, and a yMax above a table
      // that shares the page with the prose it reads.
      const got = extractTable(items, { ...extraction, valueBlocks: null, emit: null, values: block.values, column: block.column ?? extraction.column, yMin: block.yMin ?? extraction.yMin, yMax: block.yMax ?? extraction.yMax, section: block.section, runOn });
      if (Object.keys(got).length) out[block.id] = got;
    }
    return extraction.emit?.path?.length ? { [extraction.emit.path[0]]: out } : out;
  };

  for (const [docId, docRec] of Object.entries(TABLE_EXTRACTIONS)) {
    if (pick && !pick.has(docId)) continue;
    const fresh = {};
    // The blocks each gathered table actually read, so its citation names the
    // pages that were opened and not a supplement's that was not.
    const readBlocks = {};
    // The extraction each plain table was read with: a table the Treasure Tome
    // replaced cites the Tome's page, not the Journal's.
    const readExtractions = {};
    for (const [tableId, extraction] of Object.entries(docRec.tables)) {
      // Every exit consumes one extraction's worth of the run, so progress reports from `finally`.
      try {
        if (extraction.valueBlocks) {
          const out = await runValueBlocks(extraction);
          const got = out && (extraction.emit?.path?.length ? out[extraction.emit.path[0]] : out);
          if (got && Object.keys(got).length) {
            fresh[tableId] = out;
            readBlocks[tableId] = new Set(Object.keys(got));
          }
          continue;
        }
        if (extraction.blocks) {
          const out = await runBlocks(extraction);
          if (Object.keys(out.list).length) {
            fresh[tableId] = out;
            readBlocks[tableId] = new Set(Object.keys(out.list));
          }
          continue;
        }
        if (extraction.subTables) {
          const out = await runSubTables(extraction);
          if (out && Object.keys(out.categories).length) {
            fresh[tableId] = out;
            readBlocks[tableId] = new Set(Object.keys(out.categories));
          }
          continue;
        }
        try {
          const got = await readPlainTable(extraction, sessionDocs, read, getLayer(docId, P)?.cites?.[tableId]);
          if (got.absent) bookMissing(got.absent, true);
          if (got.noBook) bookMissing(got.noBook, extraction.optional);
          if (got.missing) report.missingTables.push(`${docId}.${tableId} (${got.missing})`);
          if (got.table) {
            fresh[tableId] = got.table;
            readExtractions[tableId] = got.used;
          }
        } catch (err) {
          report.missingTables.push(`${docId}.${tableId} (${err.message})`);
        }
      } finally {
        onProgress?.(`${docId}.${tableId}`);
      }
    }
    if (!Object.keys(fresh).length) continue;

    // Merge over what the import itself holds for this doc (`ownTables`), so
    // coverage accumulates and no other layer is carried into it. A kept table
    // keeps the page it was read from; a fresh one cites its extraction's.
    const existing = ownTables(docId, P);
    const prior = getLayer(docId, P)?.cites ?? {};
    const cites = Object.fromEntries(Object.keys(existing).filter((k) => prior[k]).map((k) => [k, prior[k]]));
    for (const tableId of Object.keys(fresh)) {
      const cite = extractionCite(readExtractions[tableId] ?? docRec.tables[tableId], readBlocks[tableId]);
      if (cite) cites[tableId] = cite;
      else delete cites[tableId];
    }
    const doc = { id: docId, source: docRec.source, cites, tables: { ...existing, ...fresh } };
    await svc.importDoc(doc, { priority: P, source: MODULE_ID });
    report.imported.push({ docId, tables: Object.keys(fresh) });
    for (const [tableId, table] of Object.entries(fresh)) {
      const rows = missingRowKeys(table);
      if (rows.length) report.incomplete.push({ docId, tableId, rows });
    }
  }
  const label = (b) => BOOKS[b]?.label ?? b;
  report.optionalBooks = [...optionalBooks].filter((b) => !report.missingBooks.has(b)).map(label);
  report.missingBooks = [...report.missingBooks].map(label);
  return report;
}
