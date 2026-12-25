// @ts-check
/**
 * The table press: the source adapter that reads the rules tables off the seat's
 * open books through their extractions (`table-extractions.mjs`) and returns
 * staging records in memory, `{source, entry, field, value, in}`: `entry` is the
 * ruledata document, `field` the table, `value` the table as read, and `in` the
 * citation of the pages it was read off. `tables-binding.mjs` writes the records
 * into the tables registry. No values ship; they are read from the reader's book.
 */
import { pageItems } from "./extract.mjs";
import { extractTable, pdfGuess } from "./table-extract.mjs";
import { caseCarriesNothing, findHeading, holdsKey, titleCaseHeading } from "./printed-name.mjs";
import { TABLE_EXTRACTIONS } from "./table-extractions.mjs";
import { BOOKS } from "./books.mjs";
import { extractionCite } from "./produces.mjs";
import { ctx } from "./importing/state.mjs";

/** @typedef {Pick<import("./extract.mjs").Item, "str"|"x"|"y"|"w"|"h">} Item what a table is read off a run by */
/** @typedef {{numPages: number}} Doc an open book, or its handle */
/** @typedef {(doc: Doc, pageNo: number) => Promise<{items: Item[]}>} PageReader */
/** @typedef {Map<string, {doc?: Doc}>} Sessions the connected books by id */
/** @typedef {import("./table-extractions.mjs").Extraction} Extraction */
/** @typedef {import("./table-extractions.mjs").Locate} Locate */
/** @typedef {import("./table-extractions.mjs").Heading} Heading */
/** @typedef {import("./table-extractions.mjs").CultureBlock} CultureBlock */
/** @typedef {import("./table-extractions.mjs").SubTable} SubTable */
/** @typedef {import("./table-extractions.mjs").ValueBlock} ValueBlock */
/** @typedef {Record<string, unknown>} Table a table as its extraction reads it */
/** @typedef {{value: Table, blocks?: Set<string>, used: Extraction}} Pressed */

const LABELS = /** @type {Record<string, {short?: string}|undefined>} */ (BOOKS);
const readTable = /** @type {(items: Item[], extraction: object) => Table} */ (extractTable);
const headingIn = /** @type {(items: Item[], minH: number, key: string) => {text: string}|null|undefined} */ (findHeading);
/** @type {PageReader} */
const readItems = pageItems;

/**
 * A page reader that extracts each (document, page) once for as long as it is
 * held. A read that rejects is forgotten, so the next extraction tries the page again.
 *
 * @returns {PageReader} the same shape as `pageItems`; the items are shared
 *   between callers, which read them and never write them.
 */
function pageReader() {
  /** @type {WeakMap<Doc, Map<number, ReturnType<PageReader>>>} */
  const perDoc = new WeakMap();
  return (doc, pageNo) => {
    /** @type {Map<number, ReturnType<PageReader>>} */
    const pages = perDoc.get(doc) ?? new Map();
    perDoc.set(doc, pages);
    const held = pages.get(pageNo);
    if (held) return held;
    const read = readItems(doc, pageNo);
    pages.set(pageNo, read);
    read.catch(() => pages.delete(pageNo));
    return read;
  };
}

/** The smallest run height a heading is set at when an extraction does not say. */
const HEAD_H = 11;

/** How many pages either side of its guess a search looks first, when an extraction does not say. */
const SEARCH_RADIUS = 12;

/** The x a page's two print columns part at, where each one's runs lie, and how far the right one is set from the left. */
const GUTTER = 295;
const LEFT_EDGE = 25;
const RIGHT_EDGE = 585;
const COLUMN_SHIFT = 268;
/** The column a stitched list is read in, and the drop between two stitched segments: more than a page is tall. */
const STITCHED = Object.freeze({ xMin: LEFT_EDGE, xMax: 320 });
const SEGMENT_DROP = 2000;
/** The page a run-on list or value is read over: its own and the next. */
const TWO_PAGES = 2;

/** @param {string} s */
const bare = (s) => s.replaceAll(/\s+/gu, "").toLowerCase();

/**
 * Whether a page's items hold what a search names.
 * @param {Item[]} items
 * @param {Locate} search
 * @returns {boolean}
 */
function holds(items, { locateHeadingKey, locateKey, locateBare, locate, headH = HEAD_H }) {
  if (locateHeadingKey) return Boolean(headingIn(items, headH, locateHeadingKey));
  if (locateKey) return items.some((i) => holdsKey(i.str, locateKey));
  if (locate === undefined) return false;
  if (locateBare) return bare(items.map((i) => i.str).join("")).includes(bare(locate));
  return items.map((i) => i.str).join(" ").includes(locate);
}

/**
 * The PDF page that holds what `extraction` names, searched outward from
 * `pdfGuess` and then through the whole book; null when no page holds it.
 * A page is named by a phrase (`locate`), by the key of a name one of its runs
 * holds (`locateKey`), or by the key of a heading set at `headH` or taller
 * (`locateHeadingKey`). The two keys are `printKey`s, so the extraction names the
 * page without writing what is printed on it.
 * @param {Doc} doc
 * @param {Locate} extraction
 * @param {PageReader} [read] the page reader (`pageItems` unless a caller holds a cache)
 * @returns {Promise<number|null>}
 */
export async function locatePageNumber(doc, extraction, read = readItems) {
  const guess = Number(pdfGuess(extraction));
  /** @type {number[]} */
  const order = [];
  for (let d = 0; d <= (extraction.searchRadius ?? SEARCH_RADIUS); d++) {
    // Both sides stay inside 1..numPages: a guess past the end reads no page the book lacks.
    const inBook = (/** @type {number} */ p) => p >= 1 && p <= doc.numPages;
    if (inBook(guess + d)) order.push(guess + d);
    if (d && inBook(guess - d)) order.push(guess - d);
  }
  const seen = new Set(order);
  for (let p = 1; p <= doc.numPages; p++) if (!seen.has(p)) order.push(p);
  for (const p of order) {
    const { items } = await read(doc, p);
    if (holds(items, extraction)) return p;
  }
  return null;
}

/**
 * How many pages an extraction is handed: its `pageSpan`, each read alike and
 * merged, or read together where it states its rows.
 * @param {Locate} extraction
 */
export const extractionPages = (extraction) => extraction.pageSpan ?? 1;

/**
 * The items of the located page and of those after it that the extraction is
 * handed, one array a page; null when no page holds it.
 * @param {Doc} doc
 * @param {Locate} extraction
 * @param {PageReader} read
 * @returns {Promise<[Item[], ...Item[][]]|null>}
 */
async function locatePage(doc, extraction, read) {
  const p = await locatePageNumber(doc, extraction, read);
  if (p === null) return null;
  const { items } = await read(doc, p);
  /** @type {[Item[], ...Item[][]]} */
  const span = [items];
  for (let k = 1; k < extractionPages(extraction) && p + k <= doc.numPages; k++) span.push((await read(doc, p + k)).items);
  return span;
}

/**
 * Read a plain table extraction from what `locatePage` returned. An extraction with
 * stated rows, or one of paragraphs, reads its span as one (`prose-rows.mjs`, `prose-paragraphs.mjs`); any
 * other `pageSpan` reads each page alike and merges; any other reads one page.
 * @param {[Item[], ...Item[][]]} span the located page and those after it
 * @param {Extraction} extraction
 * @returns {Table}
 */
export function extractPlain(span, extraction) {
  if (extractionPages(extraction) === 1) return readTable(span[0], extraction);
  if (extraction.shape === "statedRows" || extraction.shape === "paragraphs") return readTable(span[0], { ...extraction, span });
  return Object.fromEntries(span.flatMap((page) => Object.entries(readTable(page, extraction))));
}

// The search each kind of block makes. A culture block's anchor is the key of a
// list's first name, and its list may wrap onto the next page; its heading is
// searched on its own page, which need not be the list's.
/** @type {(extraction: Extraction, block: CultureBlock) => Locate} */
const blockLocate = (extraction, block) => ({ book: block.book ?? extraction.book, printedPage: block.printedPage, locateKey: block.anchorKey, pageSpan: TWO_PAGES });
/** @type {(extraction: Extraction, heading: Heading) => Locate} */
const headingLocate = (extraction, heading) => ({ book: heading.book ?? extraction.book, printedPage: heading.printedPage, locateHeadingKey: heading.key, headH: heading.headH });
/** @type {(extraction: Extraction, st: SubTable) => Locate} */
const subTableLocate = (extraction, st) => ({ book: extraction.book, printedPage: st.printedPage, locate: st.locate ?? st.anchor, locateBare: true });
/** @type {(extraction: Extraction, block: ValueBlock) => Locate} */
const valueBlockLocate = (extraction, block) =>
  block.section
    ? { book: extraction.book, printedPage: block.printedPage, locateHeadingKey: block.section.key, headH: block.section.headH }
    : { book: extraction.book, printedPage: block.printedPage, locate: block.locate, locateBare: true };

/**
 * Every page search one extraction makes, as `[{id, args}]`: `args` is what the
 * import hands `locatePage`, `id` names the block (null for the extraction
 * itself). A culture block naming a heading adds `<cultureId>.heading`.
 * @param {Extraction} extraction
 * @returns {{id: string|null, args: Locate}[]}
 */
export function extractionLocates(extraction) {
  if (extraction.valueBlocks) return extraction.valueBlocks.map((b) => ({ id: b.id, args: valueBlockLocate(extraction, b) }));
  if (extraction.blocks) {
    return extraction.blocks.flatMap((b) => [
      { id: b.cultureId, args: blockLocate(extraction, b) },
      ...(b.heading ? [{ id: `${b.cultureId}.heading`, args: headingLocate(extraction, b.heading) }] : []),
    ]);
  }
  if (extraction.subTables) return extraction.subTables.map((st) => ({ id: st.id, args: subTableLocate(extraction, st) }));
  return [{ id: null, args: extraction }, ...(extraction.over ? [{ id: "over", args: extraction.over }] : [])];
}

/**
 * Whether a stored citation names a page of `book` (`"TT p.19"`).
 * @param {string|null|undefined} cite
 * @param {string} book
 */
export function citeIsFrom(cite, book) {
  const short = LABELS[book]?.short ?? book.toUpperCase();
  return (cite ?? "").split(/;\s*/u).some((part) => part.trim().startsWith(`${short} p.`));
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
 * @param {Extraction} extraction one plain `TABLE_EXTRACTIONS` table spec
 * @param {Sessions} sessionDocs
 * @param {PageReader} read
 * @param {string|null} [storedCite] the citation of the table already stored under this id
 * @returns {Promise<{table?: Table, used?: Extraction, kept?: boolean, absent?: string, noBook?: string, missing?: string}>}
 *   `table` and `used` (the extraction that read it) when a table was read; `kept`
 *   when the stored table stands; `absent` the overlaying book that is not
 *   open; `noBook` the extraction's own book when it is not open; `missing` why a
 *   page was not found.
 */
export async function readPlainTable(extraction, sessionDocs, read, storedCite = null) {
  const { over } = extraction;
  /** @type {{absent?: string}} */
  let absent = {};
  if (over) {
    const held = citeIsFrom(storedCite, over.book);
    const session = sessionDocs.get(over.book);
    if (session?.doc) {
      const span = await locatePage(session.doc, over, read);
      if (span) return { table: over.empty ? {} : extractPlain(span, over), used: over };
      if (held) return { kept: true, missing: "page not found" };
    } else {
      absent = { absent: over.book };
      if (held) return { kept: true, ...absent };
    }
  }
  const session = sessionDocs.get(extraction.book);
  if (!session?.doc) return { noBook: extraction.book, ...absent };
  const span = await locatePage(session.doc, extraction, read);
  if (!span) return { missing: "page not found", ...absent };
  return { table: extractPlain(span, extraction), used: extraction, ...absent };
}

/** Every book a table extraction or one of its blocks reads. */
export function tableExtractionBooks() {
  const reads = Object.values(TABLE_EXTRACTIONS).flatMap(({ tables }) => Object.values(tables)).flatMap(({ book, over, blocks = [] }) =>
    [book, over?.book, ...blocks.flatMap((block) => [block.book, block.heading?.book])]);
  return new Set(reads.filter((book) => book !== undefined));
}

/**
 * One culture block's name lists, read from the pages `span` (the located
 * page and the one after it). The page is two-column and a list wraps
 * column to column to page, so the columns are stitched into one virtual
 * column starting from the side that holds the block's first name; the list
 * then starts at the row holding that name's key.
 * @param {Item[][]} span
 * @param {Extraction} extraction
 * @param {CultureBlock} block
 * @returns {Table}
 */
export function cultureNames([first = [], second = []], extraction, block) {
  /** @type {(page: Item[]) => Item[][]} */
  const columns = (page) => [
    page.filter((it) => it.x >= LEFT_EDGE && it.x < GUTTER),
    page.filter((it) => it.x >= GUTTER && it.x < RIGHT_EDGE).map((it) => ({ ...it, x: it.x - COLUMN_SHIFT })),
  ];
  const run = first.find((it) => holdsKey(it.str, block.anchorKey));
  const flow = [...columns(first), ...columns(second)].slice(run && run.x >= GUTTER ? 1 : 0);
  const stitched = flow.flatMap((column, i) => column.map((it) => ({ ...it, y: it.y + i * SEGMENT_DROP, _p2: i > 0 })));
  return readTable(stitched, { ...extraction, blocks: null, column: STITCHED, startAfterKey: block.anchorKey });
}

/**
 * The ruledata documents the extractions make, in their own order: each one's id, the
 * book its first table is read from, and the pages it names.
 *
 * @returns {{docId: string, book: string|null, pages: string, source: {pages?: string}|undefined}[]}
 */
export const tableDocs = () =>
  Object.entries(TABLE_EXTRACTIONS).map(([docId, { source, tables }]) => ({
    docId,
    book: Object.values(tables).find((t) => t.book)?.book ?? null,
    pages: source?.pages ?? "",
    source,
  }));

/**
 * How many table extractions a run works through — the denominator a caller needs
 * to draw a progress bar, without it having to know the extraction shape.
 *
 * @param {string[]|Set<string>|null} [only] ruledata document ids; omitted, every one.
 */
export const tableExtractionCount = (only = null) => {
  const pick = only ? new Set(only) : null;
  return Object.entries(TABLE_EXTRACTIONS).reduce(
    (n, [docId, doc]) => (pick && !pick.has(docId) ? n : n + Object.keys(doc.tables).length),
    0,
  );
};

/**
 * Whether a read failed because this seat has no file of the book.
 * @param {unknown} error
 */
const hasNoFile = (error) => /** @type {{kind?: string} | null} */ (error)?.kind === "nopdf";

/**
 * A page reader that takes a book with no file on this seat out of `docs` at its first failed read.
 * @param {Sessions} docs
 * @returns {PageReader}
 */
function heldReader(docs) {
  const pages = pageReader();
  return (doc, pageNo) => pages(doc, pageNo).catch((/** @type {unknown} */ error) => {
    if (hasNoFile(error)) for (const [book, session] of docs) if (session.doc === doc) docs.delete(book);
    throw error;
  });
}

/**
 * What `press` answers, begun again without a book whose file turned out to be missing (`heldReader`).
 * @template T
 * @param {Sessions} docs
 * @param {() => Promise<T>} press
 * @returns {Promise<T>}
 */
async function withoutLost(docs, press) {
  const books = docs.size;
  try {
    return await press();
  } catch (error) {
    if (!hasNoFile(error) || docs.size === books) throw error;
    return withoutLost(docs, press);
  }
}

/** @typedef {{source: string, entry: string, field: string, value: Table, in: {cite: string|null}}} TableRecord */

/**
 * A press over the open books that extracts each page once for as long as it is
 * held, however many extractions search it.
 *
 * An extraction or culture block marked `optional` comes from a supplement: a book
 * it needs that is not open is told apart from the books the core tables need.
 *
 * @param {object} [options]
 * @param {(docId: string, tableId: string) => string|undefined} [options.citeOf] the
 *        citation of the table already stored, which `readPlainTable` weighs
 * @param {(name: string) => void} [options.onProgress] called once per extraction, found or not
 * @returns {(docId: string) => Promise<{records: TableRecord[], gaps: string[], closed: {book: string, optional: boolean}[]}>}
 *   presses one document. `gaps` names each table or block whose page was not
 *   found or failed to read, `closed` each book an extraction needed that is not open.
 */
export function tablePress({ citeOf = () => undefined, onProgress } = {}) {
  const docs = new Map(/** @type {{sessionDocs: Sessions} | null} */ (/** @type {unknown} */ (ctx))?.sessionDocs);
  const read = heldReader(docs);
  /** @type {string[]} */
  let gaps = [];
  /** @type {{book: string, optional: boolean}[]} */
  let closed = [];

  /**
   * An open book; one that is not is noted as closed.
   * @param {string} book
   * @param {boolean} [optional]
   */
  const openDoc = (book, optional = false) => {
    const doc = docs.get(book)?.doc;
    if (!doc) closed.push({ book, optional });
    return doc;
  };

  /**
   * A culture's name as its own heading prints it: the heading group whose key
   * the block holds, set as a title when the page's case carries nothing.
   * Null when the book that prints it is not open or the page does not hold it,
   * and the block's neutral label stands.
   * @param {Extraction} extraction
   * @param {Heading} heading
   */
  const headingLabel = async (extraction, heading) => {
    const doc = docs.get(heading.book ?? extraction.book)?.doc;
    const span = doc && await locatePage(doc, headingLocate(extraction, heading), read);
    const group = span && headingIn(span[0], heading.headH ?? HEAD_H, heading.key);
    if (!group) return null;
    return caseCarriesNothing(group.text) ? titleCaseHeading(group.text) : group.text;
  };

  /**
   * Self-locating culture blocks: the key of a list's first name finds the
   * page and print column.
   * @param {Extraction} extraction
   * @param {CultureBlock[]} blocks
   * @returns {Promise<Pressed>}
   */
  const pressCultures = async (extraction, blocks) => {
    /** @type {Table} */
    const list = {};
    for (const block of blocks) {
      const doc = openDoc(block.book ?? extraction.book, block.optional ?? extraction.optional);
      if (!doc) continue;
      const span = await locatePage(doc, blockLocate(extraction, block), read);
      if (!span) {
        gaps.push(`cultures.${block.cultureId} (page not found)`);
        continue;
      }
      const label = block.heading ? await headingLabel(extraction, block.heading) : null;
      list[block.cultureId] = { ...block.meta, ...(label ? { label } : {}), ...cultureNames(span, extraction, block) };
    }
    return { value: { list }, blocks: new Set(Object.keys(list)), used: extraction };
  };

  /**
   * Occupation sub-tables: window geometry is explicit per table (the JJ
   * mixes half-page pairs, quarter tables, and full-width layouts).
   * @param {Extraction} extraction
   * @param {SubTable[]} subTables
   * @returns {Promise<Pressed>}
   */
  const pressSubTables = async (extraction, subTables) => {
    /** @type {Table} */
    const categories = {};
    const doc = openDoc(extraction.book, extraction.optional);
    for (const st of doc ? subTables : []) {
      const span = doc && await locatePage(doc, subTableLocate(extraction, st), read);
      if (!span) {
        gaps.push(`occupationSubTables.${st.id} (page not found)`);
        continue;
      }
      const windowed = span[0].filter((it) => it.x >= st.window[0] && it.x < st.window[1]);
      categories[st.id] = readTable(windowed, { ...extraction, subTables: null, startAfter: st.anchor, bandWindow: st.bandWindow, occWindow: st.occWindow, specialWindow: st.specialWindow });
    }
    return { value: { categories }, blocks: new Set(Object.keys(categories)), used: extraction };
  };

  /**
   * One prose block's values, null where no page prints it. A value that reads on
   * past its page (`runOn`) is handed the next page too, and a block may bound its
   * own page: a column, and a yMax above a table that shares the page with its prose.
   * @param {Doc} doc
   * @param {Extraction} extraction
   * @param {ValueBlock} block
   */
  const pressValueBlock = async (doc, extraction, block) => {
    const pageSpan = block.values?.some((v) => v.runOn) ? TWO_PAGES : 1;
    const span = await locatePage(doc, { ...valueBlockLocate(extraction, block), pageSpan }, read);
    if (!span) return null;
    const { column = extraction.column, yMin = extraction.yMin, yMax = extraction.yMax, section, values, row } = block;
    return readTable(span[0], { ...extraction, valueBlocks: null, emit: null, values, row, locate: block.locate, column, yMin, yMax, section, runOn: span[1] });
  };

  /**
   * Per-entity prose blocks (class restrictions): each block self-locates its own
   * page and contributes one keyed entry. A printing without that entity omits it.
   * @param {Extraction} extraction
   * @param {ValueBlock[]} valueBlocks
   * @returns {Promise<Pressed>}
   */
  const pressValueBlocks = async (extraction, valueBlocks) => {
    /** @type {Table} */
    const out = {};
    const doc = openDoc(extraction.book, extraction.optional);
    for (const block of doc ? valueBlocks : []) {
      const got = doc && await pressValueBlock(doc, extraction, block);
      if (got && Object.keys(got).length > 0) out[block.id] = got;
    }
    const under = extraction.emit?.path?.[0];
    return { value: under ? { [under]: out } : out, blocks: new Set(Object.keys(out)), used: extraction };
  };

  /**
   * @param {string} name `<docId>.<tableId>`
   * @param {Extraction} extraction
   * @param {string|undefined} storedCite
   * @returns {Promise<Pressed|null>}
   */
  const pressPlain = async (name, extraction, storedCite) => {
    try {
      const { table, used = extraction, absent, noBook, missing } = await readPlainTable(extraction, docs, read, storedCite);
      if (absent) closed.push({ book: absent, optional: true });
      if (noBook) closed.push({ book: noBook, optional: extraction.optional ?? false });
      if (missing) gaps.push(`${name} (${missing})`);
      return table ? { value: table, used } : null;
    } catch (error) {
      if (hasNoFile(error)) throw error;
      gaps.push(`${name} (${error instanceof Error ? error.message : String(error)})`);
      return null;
    }
  };

  /**
   * One extraction's table, the blocks it read (its citation names no page that was
   * not opened) and the extraction it was read with; null when it read none.
   * @param {string} docId
   * @param {string} tableId
   * @param {Extraction} extraction
   */
  const pressOne = async (docId, tableId, extraction) => {
    const { valueBlocks, blocks, subTables } = extraction;
    /** @type {Pressed|undefined} */
    let got;
    if (valueBlocks) got = await pressValueBlocks(extraction, valueBlocks);
    else if (blocks) got = await pressCultures(extraction, blocks);
    else if (subTables) got = await pressSubTables(extraction, subTables);
    else return pressPlain(`${docId}.${tableId}`, extraction, citeOf(docId, tableId));
    return got.blocks?.size ? got : null;
  };

  return async (docId) => {
    /** @type {TableRecord[]} */
    const records = [];
    gaps = [];
    closed = [];
    for (const [tableId, extraction] of Object.entries(TABLE_EXTRACTIONS[docId]?.tables ?? {})) {
      // Every exit consumes one extraction's worth of the run, so progress reports from `finally`.
      try {
        const got = await withoutLost(docs, () => pressOne(docId, tableId, extraction));
        if (got) records.push({ source: got.used.book, entry: docId, field: tableId, value: got.value, in: { cite: extractionCite(got.used, got.blocks) } });
      } finally {
        onProgress?.(`${docId}.${tableId}`);
      }
    }
    return { records, gaps: [...new Set(gaps)], closed };
  };
}
